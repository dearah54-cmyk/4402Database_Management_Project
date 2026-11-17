// Lead lists: a seller's private lists of businesses to contact, with a stage and notes for each.
//
//   GET  /lead-lists                      the seller's lists, with their leads counted by stage, and a form to make a list
//   POST /lead-lists                      make a list
//   GET  /lead-lists/:listId              the leads in one list
//   POST /lead-lists/leads                save a business as a lead (the business page's button posts here)
//   GET  /lead-lists/leads/:leadId        one lead with its business and its notes
//   POST /lead-lists/leads/:leadId/stage  move a lead to another stage
//   POST /lead-lists/leads/:leadId/delete delete a lead and its notes
//   POST /lead-lists/leads/:leadId/notes  add a note
//   POST /lead-lists/notes/:noteId        change a note
//   POST /lead-lists/notes/:noteId/delete delete a note
//
// Every row here is private. Each one is read and changed through asUser, so PostgreSQL hides
// other sellers' rows. Someone else's id in an address finds nothing, so the answer is 404:
// it never admits that the row exists.

import { Hono, type Context } from 'hono';
import type { Role } from '../account.tsx';
import { only } from '../account.tsx';
import { asUser, brokenConstraint, type AppEnv, type Queryable } from '../db.ts';
import { Page } from '../page.tsx';

export const title = 'Lead lists';
export const roles: Role[] = ['seller'];

const stages = ['new', 'contacted', 'qualified', 'proposal', 'won', 'lost'];

const leadLists = new Hono<AppEnv>();
export default leadLists;

// What to tell the seller when the database refuses a row, by constraint name.
const reasons: Record<string, string> = {
  lead_list_name_check: 'A list name must be 1 to 100 characters.',
  lead_list_name_once: 'You already have a list with that name.',
  lead_stage_check: `The stage must be one of: ${stages.join(', ')}.`,
  note_body_check: 'A note must be 1 to 2000 characters.',
};

const reasonFor = (err: unknown): string | undefined => {
  const constraint = brokenConstraint(err);
  return constraint ? reasons[constraint] : undefined;
};

/** The seller's id. Every route below starts with only('seller'), so someone is signed in. */
const me = (c: Context<AppEnv>) => c.var.user!.id;

/** Text from a form field, tidied: no NUL characters (PostgreSQL refuses them) and no spaces at the ends. */
const field = (form: Record<string, unknown>, name: string) =>
  String(form[name] ?? '')
    .replaceAll('\0', '')
    .trim();

/** A whole number address part, or undefined. {1,9}: every id fits in a PostgreSQL integer. */
const idOf = (text: unknown) => (/^[0-9]{1,9}$/.test(String(text)) ? Number(text) : undefined);

/** The seller's workspace id. The first visit makes "My workspace". */
async function workspaceId(tx: Queryable, seller: number): Promise<number> {
  // on conflict do nothing: two first visits at the same moment make only one.
  await tx.query(
    `insert into workspace (account_id, name)
     select $1, 'My workspace' where not exists (select 1 from workspace where account_id = $1)
     on conflict do nothing`,
    [seller],
  );
  const [row] = await tx.query<{ id: number }>(
    'select id from workspace where account_id = $1 order by id limit 1',
    [seller],
  );
  return row.id;
}

type ListCounts = { id: number; name: string; stage: string | null; n: number };

async function listsPage(c: Context<AppEnv>, draft = '', error?: string) {
  const rows = await asUser(c.var.db, me(c), async (tx) => {
    await workspaceId(tx, me(c));
    return tx.query<ListCounts>(
      `select l.id, l.name, d.stage, count(d.id) as n
       from lead_list l left join lead d on d.lead_list_id = l.id
       group by l.id, l.name, d.stage
       order by l.name, l.id`,
    );
  });
  // One row per list and stage: gather them into one row per list.
  const lists = new Map<number, { name: string; counts: Record<string, number> }>();
  for (const row of rows) {
    const list = lists.get(row.id) ?? { name: row.name, counts: {} };
    if (row.stage) list.counts[row.stage] = row.n;
    lists.set(row.id, list);
  }
  return (
    <Page title="Lead lists">
      {lists.size === 0 ? (
        <p>You have no lists yet. Make one below, or press "Save as a lead" on a business.</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>List</th>
              {stages.map((stage) => (
                <th>{stage}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {[...lists].map(([id, list]) => (
              <tr>
                <td>
                  <a href={`/lead-lists/${id}`}>{list.name}</a>
                </td>
                {stages.map((stage) => (
                  <td>{list.counts[stage] ?? 0}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <h2>Make a list</h2>
      <form method="post" action="/lead-lists">
        {error && <p class="error">{error}</p>}
        <label>
          Name
          <input name="name" value={draft} maxlength={100} required />
        </label>
        <p>
          <button>Make list</button>
        </p>
      </form>
    </Page>
  );
}

leadLists.get('/', only('seller'), async (c) => c.html(await listsPage(c)));

leadLists.post('/', only('seller'), async (c) => {
  const name = field(await c.req.parseBody(), 'name');
  try {
    await asUser(c.var.db, me(c), async (tx) => {
      const workspace = await workspaceId(tx, me(c));
      await tx.query('insert into lead_list (account_id, workspace_id, name) values ($1, $2, $3)', [
        me(c),
        workspace,
        name,
      ]);
    });
  } catch (err) {
    const reason = reasonFor(err);
    if (!reason) throw err;
    return c.html(await listsPage(c, name, reason), 422);
  }
  return c.redirect('/lead-lists', 303);
});

type LeadRow = {
  id: number;
  stage: string;
  business_id: number;
  business: string;
  last_note: string | null;
};

async function listPage(
  c: Context<AppEnv>,
  listId: number,
  message?: { text: string; error?: boolean },
) {
  const found = await asUser(c.var.db, me(c), async (tx) => {
    const [list] = await tx.query<{ id: number; name: string }>(
      'select id, name from lead_list where id = $1',
      [listId],
    );
    if (!list) return undefined;
    const leads = await tx.query<LeadRow>(
      `select d.id, d.stage, b.id as business_id, b.name as business,
              (select n.body from note n where n.lead_id = d.id
               order by n.created_at desc, n.id desc limit 1) as last_note
       from lead d join business b on b.id = d.business_id
       where d.lead_list_id = $1
       order by d.created_at desc, d.id desc`,
      [listId],
    );
    return { list, leads };
  });
  if (!found) return undefined;
  const { list, leads } = found;
  return (
    <Page title={list.name}>
      {message && <p class={message.error ? 'error' : undefined}>{message.text}</p>}
      {leads.length === 0 ? (
        <p>No leads in this list yet. Open a business and press "Save as a lead".</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>Business</th>
              <th>Stage</th>
              <th>Last note</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {leads.map((lead) => (
              <tr>
                <td>
                  <a href={`/businesses/${lead.business_id}`}>{lead.business}</a>
                  <br />
                  <small>
                    <a href={`/lead-lists/leads/${lead.id}`}>Notes</a>
                  </small>
                </td>
                <td>
                  <form method="post" action={`/lead-lists/leads/${lead.id}/stage`}>
                    <select name="stage" aria-label={`Stage of ${lead.business}`}>
                      {stages.map((stage) => (
                        <option value={stage} selected={stage === lead.stage}>
                          {stage}
                        </option>
                      ))}
                    </select>
                    <p>
                      <button>Save</button>
                    </p>
                  </form>
                </td>
                <td>{lead.last_note}</td>
                <td>
                  <form method="post" action={`/lead-lists/leads/${lead.id}/delete`}>
                    <p>
                      <button>Delete</button>
                    </p>
                  </form>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p>
        <a href="/lead-lists">Back to my lists</a>
      </p>
    </Page>
  );
}

leadLists.get('/:listId{[0-9]{1,9}}', only('seller'), async (c) => {
  const page = await listPage(c, Number(c.req.param('listId')));
  return page ? c.html(page) : c.notFound();
});

leadLists.post('/leads', only('seller'), async (c) => {
  const form = await c.req.parseBody();
  const businessId = idOf(form.business_id);
  // A list is optional. A list that is given but is not a number is no list at all.
  const wanted = idOf(form.lead_list_id);
  if (businessId === undefined || (form.lead_list_id && wanted === undefined)) return c.notFound();
  const [business] = await c.var.db.query(
    'select id from business where id = $1 and merged_into_id is null',
    [businessId],
  );
  if (!business) return c.notFound();

  const result = await asUser(c.var.db, me(c), async (tx) => {
    let listId = wanted;
    if (listId === undefined) {
      // No list asked for: the newest one, or a new "My leads" if there is none.
      const workspace = await workspaceId(tx, me(c));
      await tx.query(
        `insert into lead_list (account_id, workspace_id, name)
         select $1, $2, 'My leads' where not exists (select 1 from lead_list where account_id = $1)
         on conflict do nothing`,
        [me(c), workspace],
      );
      const [newest] = await tx.query<{ id: number }>(
        'select id from lead_list order by created_at desc, id desc limit 1',
      );
      listId = newest.id;
    } else {
      const [list] = await tx.query('select id from lead_list where id = $1', [listId]);
      if (!list) return undefined;
    }
    const added = await tx.query(
      `insert into lead (account_id, lead_list_id, business_id) values ($1, $2, $3)
       on conflict (lead_list_id, business_id) do nothing returning id`,
      [me(c), listId, businessId],
    );
    return { listId, already: added.length === 0 };
  });
  if (!result) return c.notFound();
  if (result.already) {
    const page = await listPage(c, result.listId, {
      text: 'That business is already in this list.',
    });
    return c.html(page!);
  }
  return c.redirect(`/lead-lists/${result.listId}`, 303);
});

leadLists.post('/leads/:leadId{[0-9]{1,9}}/stage', only('seller'), async (c) => {
  const leadId = Number(c.req.param('leadId'));
  const stage = field(await c.req.parseBody(), 'stage');
  let listId: number | undefined;
  try {
    const [lead] = await asUser(c.var.db, me(c), (tx) =>
      tx.query<{ lead_list_id: number }>(
        'update lead set stage = $1, updated_at = now() where id = $2 returning lead_list_id',
        [stage, leadId],
      ),
    );
    listId = lead?.lead_list_id;
  } catch (err) {
    const reason = reasonFor(err);
    if (!reason) throw err;
    // The database refused the stage: show the lead's list again, with the reason.
    const [lead] = await asUser(c.var.db, me(c), (tx) =>
      tx.query<{ lead_list_id: number }>('select lead_list_id from lead where id = $1', [leadId]),
    );
    if (!lead) return c.notFound();
    return c.html((await listPage(c, lead.lead_list_id, { text: reason, error: true }))!, 422);
  }
  return listId === undefined ? c.notFound() : c.redirect(`/lead-lists/${listId}`, 303);
});

leadLists.post('/leads/:leadId{[0-9]{1,9}}/delete', only('seller'), async (c) => {
  const [lead] = await asUser(c.var.db, me(c), (tx) =>
    tx.query<{ lead_list_id: number }>('delete from lead where id = $1 returning lead_list_id', [
      Number(c.req.param('leadId')),
    ]),
  );
  return lead ? c.redirect(`/lead-lists/${lead.lead_list_id}`, 303) : c.notFound();
});

type Note = { id: number; body: string; created_at: string };

async function leadPage(
  c: Context<AppEnv>,
  leadId: number,
  error?: { text: string; draft?: string; noteId?: number },
) {
  const found = await asUser(c.var.db, me(c), async (tx) => {
    const [lead] = await tx.query<{
      id: number;
      stage: string;
      lead_list_id: number;
      list: string;
      business_id: number;
      business: string;
    }>(
      `select d.id, d.stage, d.lead_list_id, l.name as list, b.id as business_id, b.name as business
       from lead d join lead_list l on l.id = d.lead_list_id join business b on b.id = d.business_id
       where d.id = $1`,
      [leadId],
    );
    if (!lead) return undefined;
    const notes = await tx.query<Note>(
      `select id, body, to_char(created_at, 'YYYY-MM-DD HH24:MI') as created_at
       from note where lead_id = $1 order by created_at desc, id desc`,
      [leadId],
    );
    return { lead, notes };
  });
  if (!found) return undefined;
  const { lead, notes } = found;
  return (
    <Page title={lead.business}>
      <p>
        <a href={`/businesses/${lead.business_id}`}>Business page</a> · stage: {lead.stage} · in{' '}
        <a href={`/lead-lists/${lead.lead_list_id}`}>{lead.list}</a>
      </p>
      <h2>Add a note</h2>
      <form method="post" action={`/lead-lists/leads/${lead.id}/notes`}>
        {error && error.noteId === undefined && <p class="error">{error.text}</p>}
        <label>
          Note
          <textarea name="body" maxlength={2000} required>
            {error?.draft ?? ''}
          </textarea>
        </label>
        <p>
          <button>Add note</button>
        </p>
      </form>
      <h2>Notes</h2>
      {notes.length === 0 && <p>No notes yet.</p>}
      {notes.map((note) => (
        <article>
          <small>{note.created_at}</small>
          <form method="post" action={`/lead-lists/notes/${note.id}`}>
            {error?.noteId === note.id && <p class="error">{error.text}</p>}
            <textarea name="body" maxlength={2000} required aria-label="Note">
              {error?.noteId === note.id ? (error.draft ?? '') : note.body}
            </textarea>
            <p>
              <button>Save note</button>
            </p>
          </form>
          <form method="post" action={`/lead-lists/notes/${note.id}/delete`}>
            <p>
              <button>Delete note</button>
            </p>
          </form>
        </article>
      ))}
    </Page>
  );
}

leadLists.get('/leads/:leadId{[0-9]{1,9}}', only('seller'), async (c) => {
  const page = await leadPage(c, Number(c.req.param('leadId')));
  return page ? c.html(page) : c.notFound();
});

leadLists.post('/leads/:leadId{[0-9]{1,9}}/notes', only('seller'), async (c) => {
  const leadId = Number(c.req.param('leadId'));
  const body = field(await c.req.parseBody(), 'body');
  try {
    const added = await asUser(c.var.db, me(c), async (tx) => {
      // Looking the lead up first means a lead that is not yours is a 404, not a database error.
      const [lead] = await tx.query('select id from lead where id = $1', [leadId]);
      if (!lead) return false;
      await tx.query('insert into note (account_id, lead_id, body) values ($1, $2, $3)', [
        me(c),
        leadId,
        body,
      ]);
      return true;
    });
    if (!added) return c.notFound();
  } catch (err) {
    const reason = reasonFor(err);
    if (!reason) throw err;
    return c.html((await leadPage(c, leadId, { text: reason, draft: body }))!, 422);
  }
  return c.redirect(`/lead-lists/leads/${leadId}`, 303);
});

leadLists.post('/notes/:noteId{[0-9]{1,9}}', only('seller'), async (c) => {
  const body = field(await c.req.parseBody(), 'body');
  const noteId = Number(c.req.param('noteId'));
  let leadId: number | undefined;
  try {
    const [note] = await asUser(c.var.db, me(c), (tx) =>
      tx.query<{ lead_id: number }>(
        'update note set body = $1, updated_at = now() where id = $2 returning lead_id',
        [body, noteId],
      ),
    );
    leadId = note?.lead_id;
  } catch (err) {
    const reason = reasonFor(err);
    if (!reason) throw err;
    const [note] = await asUser(c.var.db, me(c), (tx) =>
      tx.query<{ lead_id: number }>('select lead_id from note where id = $1', [noteId]),
    );
    if (!note) return c.notFound();
    return c.html((await leadPage(c, note.lead_id, { text: reason, noteId, draft: body }))!, 422);
  }
  return leadId === undefined ? c.notFound() : c.redirect(`/lead-lists/leads/${leadId}`, 303);
});

leadLists.post('/notes/:noteId{[0-9]{1,9}}/delete', only('seller'), async (c) => {
  const [note] = await asUser(c.var.db, me(c), (tx) =>
    tx.query<{ lead_id: number }>('delete from note where id = $1 returning lead_id', [
      Number(c.req.param('noteId')),
    ]),
  );
  return note ? c.redirect(`/lead-lists/leads/${note.lead_id}`, 303) : c.notFound();
});

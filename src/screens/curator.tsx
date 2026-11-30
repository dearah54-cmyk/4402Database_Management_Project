// Curator: the desk where one person keeps the directory right.
//
//   GET  /curator                          pending suggestions and claims, and the duplicates count
//   POST /curator/suggestions/:id/approve  apply a suggestion to the business (or make the new business)
//   POST /curator/suggestions/:id/reject
//   POST /curator/claims/:id/approve       approve or reject an owner's claim
//   POST /curator/claims/:id/reject
//   GET  /curator/businesses/:id           edit a business, close or reopen it, or merge it
//   POST /curator/businesses/:id           save the edit
//   POST /curator/businesses/:id/close     close it on a date, and record the change
//   POST /curator/businesses/:id/reopen
//   POST /curator/businesses/:id/merge     merge it into another business (field: into)
//   GET  /curator/duplicates               pairs that look like one business, with Keep left / Keep right
//
// Nothing is deleted. A business is closed or merged, and a suggestion or claim is rejected.
// Every change to a business sets edited_at, so a re-import keeps the curator's edited fields.
// A registration's status still follows the parish data. The Business dataset has no status,
// so a re-import leaves a closed or reopened business of that dataset as the curator set it.
//
// A merge sets merged_into_id on the business that goes away. Businesses that were already
// merged into it are moved to the one we keep. That way a merged business always points
// straight at a business that is still there.

import { Hono, type Context } from 'hono';
import { only, type Role } from '../account.tsx';
import {
  Changes,
  FieldInputs,
  applyFields,
  changedFields,
  industryNames,
  loadBusinesses,
  loadIndustries,
  problem,
  readFields,
  show,
  editable,
  labels,
  type Current,
  type Fields,
} from '../business-fields.tsx';
import { brokenConstraint, type AppEnv, type Queryable } from '../db.ts';
import { Pager, paging } from '../list.tsx';
import { Page } from '../page.tsx';

export const title = 'Curator';
export const roles: Role[] = ['curator'];

const curator = new Hono<AppEnv>();
export default curator;
curator.use('*', only('curator'));

// {1,9}: every id fits in a PostgreSQL integer, so a longer number is a 404, not a database error.
const id = '/businesses/:id{[0-9]{1,9}}';

/** Stops a change and undoes everything it did so far. The status is what the page answers with. */
class Stop extends Error {
  constructor(
    message: string,
    readonly status: 404 | 409 | 422,
  ) {
    super(message);
  }
}

/** What to tell the curator when the database refuses a row, by constraint name. */
const reasons: Record<string, string> = {
  business_name_check: 'Name cannot be empty.',
  business_closed_only: 'Only a closed business has a closing date.',
  suggestion_proposed_size: 'That suggestion is too big to apply.',
};

/** Runs a change in one transaction, then goes to the page it returns. A Stop or a refused row shows its reason instead. */
async function change(c: Context<AppEnv>, work: (tx: Queryable) => Promise<string>) {
  try {
    return c.redirect(await c.var.db.transaction(work), 303);
  } catch (err) {
    const constraint = brokenConstraint(err);
    const stop =
      err instanceof Stop
        ? err
        : constraint && reasons[constraint] && new Stop(reasons[constraint], 422);
    if (!stop) throw err;
    if (stop.status === 404) return c.notFound();
    return c.html(
      <Page title="Not done">
        <p class="error">{stop.message}</p>
        <p>Nothing was changed.</p>
        <p>
          <a href="/curator">Back to the desk</a>
        </p>
      </Page>,
      stop.status,
    );
  }
}

/** Finds a business and locks it until the transaction ends, so two curators cannot change it at once. */
async function lockBusiness(tx: Queryable, businessId: number) {
  const [row] = await tx.query<{ status: string; merged_into_id: number | null }>(
    'select status, merged_into_id from business where id = $1 for update',
    [businessId],
  );
  if (!row) throw new Stop('No such business.', 404);
  if (row.merged_into_id)
    throw new Stop('That business has been merged, so it cannot change.', 409);
  return row;
}

/** Today in the server's own time zone, as 2026-12-01. */
const today = () => new Date().toLocaleDateString('en-CA');

// ---- The desk ----

type Pending = {
  id: number;
  business_id: number | null;
  proposed: Partial<Fields>;
  note: string | null;
  contributor: string;
};

curator.get('/', async (c) => {
  const db = c.var.db;
  const { page, size, offset } = paging(c);
  const found = await db.query<Pending>(
    `select s.id, s.business_id, s.proposed, s.note, a.name as contributor
     from suggestion s join account a on a.id = s.account_id
     where s.status = 'pending'
     order by s.id
     limit $1 offset $2`,
    [size + 1, offset],
  );
  const suggestions = found.slice(0, size);
  const claims = await db.query<{
    id: number;
    business_id: number;
    business: string;
    owner: string;
    email: string;
    evidence: string;
  }>(
    `select c.id, c.business_id, b.name as business, a.name as owner, a.email, c.evidence
     from claim c
     join business b on b.id = c.business_id
     join account a on a.id = c.account_id
     where c.status = 'pending'
     order by c.id
     limit $1`,
    [size + 1],
  );
  const [{ count: duplicates }] = await db.query<{ count: number }>(
    'select count(*) as count from duplicate_candidate',
  );
  const current = await loadBusinesses(
    db,
    suggestions.flatMap((s) => (s.business_id ? [s.business_id] : [])),
  );
  const names = await industryNames(db, [
    ...suggestions.map((s) => s.proposed.industry),
    ...[...current.values()].map((b) => b.industry),
  ]);

  return c.html(
    <Page title="Curator">
      <p>
        <a href="/curator/duplicates">Possible duplicates: {duplicates.toLocaleString('en-US')}</a>
      </p>
      <p>
        <a href="/curator/odd-dates">Unusual dates</a>
      </p>

      <h2>Suggestions waiting</h2>
      {suggestions.length === 0 && <p>Nothing is waiting.</p>}
      {suggestions.map((s) => {
        const business = s.business_id ? current.get(s.business_id) : undefined;
        return (
          <article>
            <h3>
              {s.business_id ? (
                <a href={`/businesses/${s.business_id}`}>{business?.name}</a>
              ) : (
                'New business'
              )}
            </h3>
            <p>
              From {s.contributor}.{s.note && ` Note: ${s.note}`}
            </p>
            {business ? (
              <ul>
                {editable
                  .filter((key) => key in s.proposed)
                  .map((key) => (
                    <li>
                      {labels[key]}: {show(key, business[key], names)} {'→'}{' '}
                      {show(key, s.proposed[key], names)}
                    </li>
                  ))}
              </ul>
            ) : (
              <Changes proposed={s.proposed} names={names} />
            )}
            {business?.merged_into_id && <p>That business has been merged. Reject this one.</p>}
            <Decision kind="suggestions" id={s.id} />
          </article>
        );
      })}
      <Pager page={page} more={found.length > size} />

      <h2>Claims waiting</h2>
      {claims.length === 0 && <p>Nothing is waiting.</p>}
      {claims.slice(0, size).map((claim) => (
        <article>
          <h3>
            <a href={`/businesses/${claim.business_id}`}>{claim.business}</a>
          </h3>
          <p>
            Claimed by {claim.owner} ({claim.email}).
          </p>
          <blockquote>{claim.evidence}</blockquote>
          <Decision kind="claims" id={claim.id} />
        </article>
      ))}
      {claims.length > size && <p>Showing the oldest {size}. Decide some to see the rest.</p>}
    </Page>,
  );
});

/** The Approve and Reject buttons, each in its own form, side by side. */
function Decision({ kind, id }: { kind: 'suggestions' | 'claims'; id: number }) {
  return (
    <div class="actions">
      <form method="post" action={`/curator/${kind}/${id}/approve`}>
        <button>Approve</button>
      </form>
      <form method="post" action={`/curator/${kind}/${id}/reject`}>
        <button>Reject</button>
      </form>
    </div>
  );
}

// ---- Deciding suggestions and claims ----

type Suggestion = { business_id: number | null; proposed: Partial<Fields> };

/** Marks a suggestion or claim approved or rejected. Only a pending one can be decided. Returns the row. */
async function decide<Row>(
  tx: Queryable,
  table: 'suggestion' | 'claim',
  rowId: number,
  status: 'approved' | 'rejected',
  curatorId: number,
): Promise<Row> {
  // The update comes first: it locks the row, so two curators pressing the button cannot both win.
  const [row] = await tx.query<Row>(
    `update ${table} set status = $1, decided_by_id = $2, decided_at = now()
     where id = $3 and status = 'pending' returning *`,
    [status, curatorId, rowId],
  );
  if (row) return row;
  const [old] = await tx.query<{ status: string }>(`select status from ${table} where id = $1`, [
    rowId,
  ]);
  if (!old) throw new Stop(`No such ${table}.`, 404);
  throw new Stop(`That ${table} was already decided (${old.status}).`, 409);
}

/** The source that the businesses contributors suggested belong to. Made again if someone deleted it. */
async function contributorsSource(tx: Queryable): Promise<number> {
  await tx.query(
    `insert into source (name, homepage, may_store)
     values ('Biz-Radar contributors', 'https://github.com/dearah54-cmyk/4402Database_Management_Project', true)
     on conflict (name) do nothing`,
  );
  const [source] = await tx.query<{ id: number }>(
    "select id from source where name = 'Biz-Radar contributors'",
  );
  return source.id;
}

for (const status of ['approved', 'rejected'] as const) {
  const verb = status === 'approved' ? 'approve' : 'reject';

  curator.post(`/suggestions/:id{[0-9]{1,9}}/${verb}`, (c) =>
    change(c, async (tx) => {
      const suggestion = await decide<Suggestion>(
        tx,
        'suggestion',
        Number(c.req.param('id')),
        status,
        c.var.user!.id,
      );
      if (status === 'rejected') return '/curator';
      if (suggestion.business_id) {
        await lockBusiness(tx, suggestion.business_id);
        await applyFields(tx, suggestion.business_id, suggestion.proposed);
      } else {
        const [created] = await tx.query<{ id: number }>(
          `insert into business (source_id, name, status, in_parish, edited_at)
           values ($1, $2, 'open', true, now()) returning id`,
          [await contributorsSource(tx), suggestion.proposed.name],
        );
        await applyFields(tx, created.id, suggestion.proposed);
      }
      return '/curator';
    }),
  );

  curator.post(`/claims/:id{[0-9]{1,9}}/${verb}`, (c) =>
    change(c, async (tx) => {
      await decide(tx, 'claim', Number(c.req.param('id')), status, c.var.user!.id);
      return '/curator';
    }),
  );
}

// ---- One business ----

curator.get(id, async (c) => {
  const business = (await loadBusinesses(c.var.db, [Number(c.req.param('id'))])).get(
    Number(c.req.param('id')),
  );
  if (!business || business.merged_into_id) return c.notFound();
  return c.html(
    <EditPage business={business} fields={business} industries={await loadIndustries(c.var.db)} />,
  );
});

curator.post(id, async (c) => {
  const businessId = Number(c.req.param('id'));
  const business = (await loadBusinesses(c.var.db, [businessId])).get(businessId);
  if (!business || business.merged_into_id) return c.notFound();
  const fields = readFields(await c.req.parseBody());
  const changes = changedFields(business, fields);
  const wrong = await problem(c.var.db, changes);
  if (wrong) {
    return c.html(
      <EditPage
        business={business}
        fields={fields}
        industries={await loadIndustries(c.var.db)}
        error={wrong}
      />,
      422,
    );
  }
  return change(c, async (tx) => {
    await lockBusiness(tx, businessId);
    // Saving with nothing changed must not mark the business as edited by hand.
    if (Object.keys(changes).length > 0) await applyFields(tx, businessId, changes);
    return `/businesses/${businessId}`;
  });
});
curator.post(`${id}/dates`, async (c) => {
  const businessId = Number(c.req.param('id'));
  const form = await c.req.parseBody();
  const opened = String(form.opened_on ?? '').trim() || null;
  const closed = String(form.closed_on ?? '').trim() || null;

  return change(c, async (tx) => {
    const business = await lockBusiness(tx, businessId);

    // Check that the dates are real and not in the future
    for (const date of [opened, closed]) {
      if (!date) continue;
      const time = Date.parse(`${date}T00:00:00Z`);
      if (
        !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
        date < '0001-01-01' ||
        Number.isNaN(time) ||
        new Date(time).toISOString().slice(0, 10) !== date ||
        date > today()
      ) {
        throw new Stop('Enter a valid date no later than today.', 422);
      }
    }

    if (opened && closed && closed < opened)
      throw new Stop('Closing date cannot be before opening date.', 422);

    if (closed && business.status !== 'closed')
      throw new Stop('Only a closed business has a closing date.', 422);

    await tx.query(
      `update business
       set opened_on = $2, closed_on = $3, edited_at = now()
       where id = $1
       and (opened_on is distinct from $2::date
         or closed_on is distinct from $3::date)`,
      [businessId, opened, closed],
    );

    return '/curator/odd-dates';
  });
});
curator.post(`${id}/close`, async (c) => {
  const businessId = Number(c.req.param('id'));
  const date = String((await c.req.parseBody()).closed_on ?? '').trim();
  return change(c, async (tx) => {
    // A date such as 2026-02-30 looks right but is not a day: a round trip through Date shows it.
    // Date.parse gives NaN for a month such as 13, and year 0000 is a date PostgreSQL refuses.
    const time = Date.parse(`${date}T00:00:00Z`);
    const valid =
      /^\d{4}-\d{2}-\d{2}$/.test(date) &&
      date >= '0001-01-01' &&
      !Number.isNaN(time) &&
      new Date(time).toISOString().slice(0, 10) === date;
    if (!valid) throw new Stop('Enter the closing date as year-month-day.', 422);
    if (date > today()) throw new Stop('Enter a closing date no later than today.', 422);
    const business = await lockBusiness(tx, businessId);
    if (business.status === 'closed') throw new Stop('That business is already closed.', 409);
    await tx.query(
      "update business set status = 'closed', closed_on = $2, edited_at = now() where id = $1",
      [businessId, date],
    );
    await tx.query(
      "insert into status_change (business_id, status, changed_on, account_id) values ($1, 'closed', $2, $3)",
      [businessId, date, c.var.user!.id],
    );
    return `/businesses/${businessId}`;
  });
});

curator.post(`${id}/reopen`, (c) => {
  const businessId = Number(c.req.param('id'));
  return change(c, async (tx) => {
    const business = await lockBusiness(tx, businessId);
    if (business.status === 'open') throw new Stop('That business is already open.', 409);
    await tx.query(
      "update business set status = 'open', closed_on = null, edited_at = now() where id = $1",
      [businessId],
    );
    await tx.query(
      "insert into status_change (business_id, status, changed_on, account_id) values ($1, 'open', $2, $3)",
      [businessId, today(), c.var.user!.id],
    );
    return `/businesses/${businessId}`;
  });
});

curator.post(`${id}/merge`, async (c) => {
  const businessId = Number(c.req.param('id'));
  const form = await c.req.parseBody();
  const intoText = String(form.into ?? '').trim();
  const into = /^[0-9]{1,9}$/.test(intoText) ? Number(intoText) : undefined;
  return change(c, async (tx) => {
    if (into === undefined) throw new Stop('Enter the id of the business to keep.', 422);
    if (into === businessId) throw new Stop('A business cannot be merged into itself.', 422);
    // Lock both, lowest id first, so two merges at once cannot make a loop or a chain.
    const locked = await tx.query<{ id: number; merged_into_id: number | null }>(
      'select id, merged_into_id from business where id in ($1, $2) order by id for update',
      [businessId, into],
    );
    const loser = locked.find((row) => row.id === businessId);
    const keeper = locked.find((row) => row.id === into);
    if (!loser) throw new Stop('No such business.', 404);
    if (loser.merged_into_id) throw new Stop('That business has already been merged.', 409);
    if (!keeper) throw new Stop(`There is no business with id ${into}.`, 422);
    if (keeper.merged_into_id) {
      throw new Stop(`Business ${into} has itself been merged into another. Keep that one.`, 422);
    }
    // Businesses already merged into this one now point at the one we keep.
    await tx.query(
      'update business set merged_into_id = $2, edited_at = now() where merged_into_id = $1',
      [businessId, into],
    );
    await tx.query('update business set merged_into_id = $2, edited_at = now() where id = $1', [
      businessId,
      into,
    ]);
    // The duplicates page sends this field, so the curator goes back to the list of pairs.
    return form.from === 'duplicates' ? '/curator/duplicates' : `/businesses/${into}`;
  });
});

function EditPage({
  business,
  fields,
  industries,
  error,
}: {
  business: Current;
  fields: Fields;
  industries: Parameters<typeof FieldInputs>[0]['industries'];
  error?: string;
}) {
  return (
    <Page title={`Edit ${business.name}`}>
      <form method="post" action={`/curator/businesses/${business.id}`}>
        {error && <p class="error">{error}</p>}
        <FieldInputs fields={fields} industries={industries} />
        <p>
          <button>Save</button>
        </p>
      </form>
      <h2>Correct dates</h2>
      <form method="post" action={`/curator/businesses/${business.id}/dates`}>
        <label>
          Opened on
          <input name="opened_on" type="date" value={business.opened_on ?? ''} />
        </label>
        {business.status === 'closed' && (
          <label>
            Closed on
            <input name="closed_on" type="date" value={business.closed_on ?? ''} />
          </label>
        )}
        <p>
          <button>Save dates</button>
        </p>
      </form>
      <h2>{business.status === 'open' ? 'Close' : 'Reopen'}</h2>
      {business.status === 'open' ? (
        <form method="post" action={`/curator/businesses/${business.id}/close`}>
          <label>
            Closed on
            <input name="closed_on" type="date" value={today()} required />
          </label>
          <p>
            <button>Close business</button>
          </p>
        </form>
      ) : (
        <form method="post" action={`/curator/businesses/${business.id}/reopen`}>
          <p>Closed on {business.closed_on}.</p>
          <p>
            <button>Reopen business</button>
          </p>
        </form>
      )}

      <h2>Merge</h2>
      <form method="post" action={`/curator/businesses/${business.id}/merge`}>
        <label>
          Merge this business into the one with this id
          <input name="into" inputmode="numeric" required />
        </label>
        <p>
          <button>Merge</button>
        </p>
      </form>
      <p>
        <a href={`/businesses/${business.id}`}>Back to the business</a>
      </p>
    </Page>
  );
}
// ---- Unusual dates ----

type DateIssue = {
  id: number;
  name: string;
  opened_on: string | null;
  closed_on: string | null;
  issue: string;
};

curator.get('/odd-dates', async (c) => {
  const { page, size, offset } = paging(c);

  // Flag unusual dates for curator review
  const found = await c.var.db.query<DateIssue>(
    `with flagged as (
       select id, name, opened_on::text, closed_on::text,
         case
           when opened_on > $1::date then 'Future opening date'
           when closed_on > $1::date then 'Future closing date'
           when closed_on < opened_on then 'Closed before opening'
         end as issue
       from business
       where merged_into_id is null
     )
     select * from flagged
     where issue is not null
     order by name, id
     limit $2 offset $3`,
    [today(), size + 1, offset],
  );

  return c.html(
    <Page title="Unusual dates">
      <p>Review businesses with unusual dates.</p>
      {found.length === 0 ? (
        <p>No unusual dates found.</p>
      ) : (
        <table>
          <thead>
            <tr>
              {['Business', 'Opened', 'Closed', 'Issue'].map((heading) => (
                <th>{heading}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {found.slice(0, size).map((row) => (
              <tr>
                <td>
                  <a href={`/curator/businesses/${row.id}`}>{row.name}</a>
                </td>
                <td>{row.opened_on ?? '—'}</td>
                <td>{row.closed_on ?? '—'}</td>
                <td>{row.issue}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <Pager page={page} more={found.length > size} />
      <p>
        <a href="/curator/duplicates">Review possible duplicates</a>
      </p>
      <p>
        <a href="/curator">Back to the desk</a>
      </p>
    </Page>,
  );
});

// ---- Duplicates ----

type Side = {
  id: number;
  name: string;
  street: string | null;
  city: string | null;
  zip: string | null;
  phone: string | null;
  source: string;
};
type PairRow = { reason: string; score: number } & Record<string, unknown>;

curator.get('/duplicates', async (c) => {
  const { page, size, offset } = paging(c);
  const found = await c.var.db.query<PairRow>(
    `select d.reason, d.score,
            a.id as a_id, a.name as a_name, a.street as a_street, a.city as a_city, a.zip as a_zip,
            a.phone as a_phone, sa.name as a_source,
            b.id as b_id, b.name as b_name, b.street as b_street, b.city as b_city, b.zip as b_zip,
            b.phone as b_phone, sb.name as b_source
     from duplicate_candidate d
     join business a on a.id = d.business_id
     join business b on b.id = d.other_id
     join source sa on sa.id = a.source_id
     join source sb on sb.id = b.source_id
     order by d.score desc, d.business_id, d.other_id
     limit $1 offset $2`,
    [size + 1, offset],
  );
  const side = (row: PairRow, p: 'a' | 'b') =>
    Object.fromEntries(
      ['id', 'name', 'street', 'city', 'zip', 'phone', 'source'].map((k) => [k, row[`${p}_${k}`]]),
    ) as Side;
  return c.html(
    <Page title="Possible duplicates">
      <p>
        These look like one business listed twice. Keep one: the other is merged into it and no
        longer shows in the directory. The pairs are found when the parish data is imported, so a
        business added or changed here shows in a pair after the next import.
      </p>
      {found.length === 0 && <p>No duplicates found.</p>}
      {found.slice(0, size).map((row) => {
        const left = side(row, 'a');
        const right = side(row, 'b');
        const address = (s: Side) => [s.street, s.city, s.zip].filter(Boolean).join(', ');
        return (
          <article>
            <h3>
              {row.reason} ({row.score.toFixed(2)})
            </h3>
            <table>
              <thead>
                <tr>
                  <th></th>
                  <th>Left</th>
                  <th>Right</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <th scope="row">Name</th>
                  <td>
                    <a href={`/businesses/${left.id}`}>{left.name}</a>
                  </td>
                  <td>
                    <a href={`/businesses/${right.id}`}>{right.name}</a>
                  </td>
                </tr>
                <tr>
                  <th scope="row">Address</th>
                  <td>{address(left)}</td>
                  <td>{address(right)}</td>
                </tr>
                <tr>
                  <th scope="row">Phone</th>
                  <td>{left.phone}</td>
                  <td>{right.phone}</td>
                </tr>
                <tr>
                  <th scope="row">Source</th>
                  <td>{left.source}</td>
                  <td>{right.source}</td>
                </tr>
              </tbody>
            </table>
            {/* Keeping the left one merges the right one into it, and the other way round. */}
            <div class="actions">
              <Keep keep={left.id} drop={right.id} label="Keep left" />
              <Keep keep={right.id} drop={left.id} label="Keep right" />
            </div>
          </article>
        );
      })}
      <Pager page={page} more={found.length > size} />
    </Page>,
  );
});

function Keep({ keep, drop, label }: { keep: number; drop: number; label: string }) {
  return (
    <form method="post" action={`/curator/businesses/${drop}/merge`}>
      <input type="hidden" name="into" value={String(keep)} />
      <input type="hidden" name="from" value="duplicates" />
      <button>{label}</button>
    </form>
  );
}

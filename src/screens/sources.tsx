// Sources: where our data comes from. The curator keeps this list.
//
// This screen is the worked example. To add a screen, copy this file to a new one in
// src/screens/. Nothing else needs editing: the file name is the address (businesses.tsx
// is /businesses), `export const title` is the menu link (leave it out for no link),
// and `export default` is the Hono app. Copy its shape:
//   GET  /sources             the list, with a form to add a source (curators only)
//   POST /sources             add one
//   GET  /sources/:id         a form to change one
//   POST /sources/:id         save the change
//   POST /sources/:id/delete  delete it
// HTML forms only send GET and POST, so delete gets its own POST address.
// Everyone may read the list. Only a curator may add, change or delete: those routes
// start with only('curator'), which sends a signed-out visitor to sign in and refuses
// anyone else. Use only('seller') the same way for a screen that belongs to a role.
//
// The rules for a valid source live in the database, in
// db/migrations/001_sources.sql. When the database refuses a row, the screen
// shows the form again with the reason in plain English.

import { Hono, type Context } from 'hono';
import { only } from '../account.tsx';
import { brokenConstraint, type AppEnv } from '../db.ts';
import { Pager, SearchBox, paging } from '../list.tsx';
import { Page } from '../page.tsx';

type Source = {
  id: number;
  name: string;
  homepage: string;
  may_store: boolean;
  attribution: string;
};
type SourceFields = Omit<Source, 'id'>;

const blank: SourceFields = { name: '', homepage: '', may_store: true, attribution: '' };

// What to tell the curator when the database refuses a row, by constraint name.
const reasons: Record<string, string> = {
  source_name_key: 'Another source already has that name.',
  source_name_check: 'Name must be 1 to 100 characters.',
  source_homepage_check: 'Homepage must start with http:// or https://.',
};

export const title = 'Sources';

const sources = new Hono<AppEnv>();
export default sources;

sources.get('/', async (c) => {
  return c.html(await listPage(c, blank));
});

sources.post('/', only('curator'), async (c) => {
  const fields = readForm(await c.req.parseBody());
  try {
    await c.var.db.query(
      'insert into source (name, homepage, may_store, attribution) values ($1, $2, $3, $4)',
      [fields.name, fields.homepage, fields.may_store, fields.attribution],
    );
  } catch (err) {
    const reason = reasonFor(err);
    if (!reason) throw err;
    return c.html(await listPage(c, fields, reason), 422);
  }
  return c.redirect('/sources', 303);
});

// {1,9}: every id fits in a PostgreSQL integer, so a longer number is a 404, not a database error.
sources.get('/:id{[0-9]{1,9}}', only('curator'), async (c) => {
  const id = Number(c.req.param('id'));
  const [source] = await c.var.db.query<Source>(
    'select id, name, homepage, may_store, attribution from source where id = $1',
    [id],
  );
  if (!source) return c.notFound();
  return c.html(<EditPage id={id} fields={source} />);
});

sources.post('/:id{[0-9]{1,9}}', only('curator'), async (c) => {
  const id = Number(c.req.param('id'));
  const fields = readForm(await c.req.parseBody());
  try {
    const updated = await c.var.db.query(
      'update source set name = $1, homepage = $2, may_store = $3, attribution = $4 where id = $5 returning id',
      [fields.name, fields.homepage, fields.may_store, fields.attribution, id],
    );
    if (updated.length === 0) return c.notFound();
  } catch (err) {
    const reason = reasonFor(err);
    if (!reason) throw err;
    return c.html(<EditPage id={id} fields={fields} error={reason} />, 422);
  }
  return c.redirect('/sources', 303);
});

sources.post('/:id{[0-9]{1,9}}/delete', only('curator'), async (c) => {
  const id = Number(c.req.param('id'));
  try {
    await c.var.db.query('delete from source where id = $1', [id]);
  } catch (err) {
    // A foreign key refuses the delete while other rows still point at this source.
    if (!brokenConstraint(err)) throw err;
    const [source] = await c.var.db.query<Source>(
      'select id, name, homepage, may_store, attribution from source where id = $1',
      [id],
    );
    return c.html(
      <EditPage
        id={id}
        fields={source}
        error="Other records still use this source, so it can't be deleted."
      />,
      422,
    );
  }
  return c.redirect('/sources', 303);
});

/** One page of the list, filtered by ?q=. */
async function listPage(c: Context<AppEnv>, draft: SourceFields, error?: string) {
  const { q, page, size, offset } = paging(c);
  // % and _ typed into the search box act as wildcards. That is fine for a search box.
  // Asking for size + 1 rows tells us whether a next page exists, without counting.
  // Offset gets slow far into a very long list. Then switch to "where name > the last
  // name on the page", which continues after the last row's sort key.
  const found = await c.var.db.query<Source>(
    `select id, name, homepage, may_store, attribution from source
     where name ilike '%' || $1 || '%'
     order by name
     limit $2 offset $3`,
    [q, size + 1, offset],
  );
  return (
    <SourcesPage
      rows={found.slice(0, size)}
      more={found.length > size}
      q={q}
      page={page}
      draft={draft}
      error={error}
      canEdit={c.var.user?.role === 'curator'}
    />
  );
}

/**
 * The form's fields, tidied: spaces trimmed, and an unticked box (which browsers leave out) read as false.
 * A blank number or date field must reach SQL as null, not '': write text('employees') || null.
 */
function readForm(form: Record<string, unknown>): SourceFields {
  const text = (name: string) => String(form[name] ?? '').trim();
  return {
    name: text('name'),
    homepage: text('homepage'),
    may_store: form.may_store === 'on',
    attribution: text('attribution'),
  };
}

/** The plain-English reason the database refused a row, or undefined if the error was something else. */
function reasonFor(err: unknown): string | undefined {
  const constraint = brokenConstraint(err);
  return constraint ? reasons[constraint] : undefined;
}

function SourcesPage({
  rows,
  more,
  q,
  page,
  draft,
  error,
  canEdit,
}: {
  rows: Source[];
  more: boolean;
  q: string;
  page: number;
  draft: SourceFields;
  error?: string;
  canEdit: boolean;
}) {
  return (
    <Page title="Sources">
      <p>
        Where our data comes from. Records from a source we may not store are fetched live and never
        saved.
      </p>
      <SearchBox q={q} />
      <table>
        <thead>
          <tr>
            <th>Name</th>
            <th>Homepage</th>
            <th>May store</th>
            <th>Credit line</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((source) => (
            <tr>
              <td>{canEdit ? <a href={`/sources/${source.id}`}>{source.name}</a> : source.name}</td>
              <td>
                {/* Safe only because the database keeps homepage to http(s)://. Never put a stored URL in href without such a check. */}
                <a href={source.homepage}>{source.homepage}</a>
              </td>
              <td>{source.may_store ? 'Yes' : 'No'}</td>
              <td>{source.attribution}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <Pager page={page} more={more} q={q} />
      {canEdit && (
        <>
          <h2>Add a source</h2>
          <SourceForm action="/sources" fields={draft} error={error} button="Add source" />
        </>
      )}
    </Page>
  );
}

function EditPage({ id, fields, error }: { id: number; fields: SourceFields; error?: string }) {
  return (
    <Page title="Edit source">
      <SourceForm action={`/sources/${id}`} fields={fields} error={error} button="Save" />
      <form
        method="post"
        action={`/sources/${id}/delete`}
        onsubmit="return confirm('Delete this source?')"
      >
        <p>
          <button>Delete source</button>
        </p>
      </form>
      <p>
        <a href="/sources">Back to all sources</a>
      </p>
    </Page>
  );
}

type FormProps = { action: string; fields: SourceFields; error?: string; button: string };

// Pico spaces paragraphs and fieldsets but not buttons or checkboxes, so each button sits in its own <p>
// and the checkbox in a <fieldset>.
function SourceForm({ action, fields, error, button }: FormProps) {
  return (
    <form method="post" action={action}>
      {error && <p class="error">{error}</p>}
      <label>
        Name
        <input name="name" value={fields.name} required />
      </label>
      <label>
        Homepage
        <input name="homepage" type="url" value={fields.homepage} required />
      </label>
      <fieldset>
        <label>
          <input name="may_store" type="checkbox" checked={fields.may_store} />
          We may store copies of its records
        </label>
      </fieldset>
      <label>
        Credit line we must show
        <input name="attribution" value={fields.attribution} />
      </label>
      <p>
        <button>{button}</button>
      </p>
    </form>
  );
}

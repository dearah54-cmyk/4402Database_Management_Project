// Sources: where our data comes from. The curator keeps this list.
//
// This screen is the worked example. Copy its shape for every new screen:
//   GET  /sources             the list, with a form to add a source
//   POST /sources             add one
//   GET  /sources/:id         a form to change one
//   POST /sources/:id         save the change
//   POST /sources/:id/delete  delete it
// HTML forms only send GET and POST, so delete gets its own POST address.
//
// The rules for a valid source live in the database, in
// db/migrations/001_sources.sql. When the database refuses a row, the screen
// shows the form again with the reason in plain English.

import { Hono } from 'hono';
import type { AppEnv } from '../app.tsx';
import { brokenConstraint, type Db } from '../db.ts';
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

export const sources = new Hono<AppEnv>();

sources.get('/', async (c) => {
  return c.html(<SourcesPage rows={await listSources(c.var.db)} draft={blank} />);
});

sources.post('/', async (c) => {
  const fields = readForm(await c.req.parseBody());
  try {
    await c.var.db.query(
      'insert into source (name, homepage, may_store, attribution) values ($1, $2, $3, $4)',
      [fields.name, fields.homepage, fields.may_store, fields.attribution],
    );
  } catch (err) {
    const reason = reasonFor(err);
    if (!reason) throw err;
    return c.html(
      <SourcesPage rows={await listSources(c.var.db)} draft={fields} error={reason} />,
      422,
    );
  }
  return c.redirect('/sources', 303);
});

// {1,9}: every id fits in a PostgreSQL integer, so a longer number is a 404, not a database error.
sources.get('/:id{[0-9]{1,9}}', async (c) => {
  const id = Number(c.req.param('id'));
  const [source] = await c.var.db.query<Source>(
    'select id, name, homepage, may_store, attribution from source where id = $1',
    [id],
  );
  if (!source) return c.notFound();
  return c.html(<EditPage id={id} fields={source} />);
});

sources.post('/:id{[0-9]{1,9}}', async (c) => {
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

sources.post('/:id{[0-9]{1,9}}/delete', async (c) => {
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

function listSources(db: Db) {
  return db.query<Source>(
    'select id, name, homepage, may_store, attribution from source order by name',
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
  draft,
  error,
}: {
  rows: Source[];
  draft: SourceFields;
  error?: string;
}) {
  return (
    <Page title="Sources">
      <p>
        Where our data comes from. Records from a source we may not store are fetched live and never
        saved.
      </p>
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
              <td>
                <a href={`/sources/${source.id}`}>{source.name}</a>
              </td>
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
      <h2>Add a source</h2>
      <SourceForm action="/sources" fields={draft} error={error} button="Add source" />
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
        <button>Delete source</button>
      </form>
      <p>
        <a href="/sources">Back to all sources</a>
      </p>
    </Page>
  );
}

type FormProps = { action: string; fields: SourceFields; error?: string; button: string };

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
      <label>
        <input name="may_store" type="checkbox" checked={fields.may_store} />
        We may store copies of its records
      </label>
      <label>
        Credit line we must show
        <input name="attribution" value={fields.attribution} />
      </label>
      <button>{button}</button>
    </form>
  );
}

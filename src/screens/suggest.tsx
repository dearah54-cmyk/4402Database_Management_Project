// Suggest: a contributor tells the curators about a new business, or a fix to one we have.
//
//   GET  /suggest                 your own suggestions, newest first, and what became of them
//   GET  /suggest/new             a form for a new business
//   GET  /suggest/new?business=3  the same form filled with business 3's values, for a fix
//   POST /suggest                 save the suggestion
//
// A fix holds only the fields you changed. A curator approves or rejects it on /curator.
// Nothing is deleted: a suggestion stays in your list with its decision.

import { Hono } from 'hono';
import { only, type Role } from '../account.tsx';
import {
  Changes,
  FieldInputs,
  changedFields,
  industryNames,
  loadBusinesses,
  loadIndustries,
  problem,
  readFields,
  type Fields,
} from '../business-fields.tsx';
import { brokenConstraint, type AppEnv } from '../db.ts';
import { Pager, paging } from '../list.tsx';
import { Page } from '../page.tsx';

export const title = 'Suggest';
export const roles: Role[] = ['contributor'];

const suggest = new Hono<AppEnv>();
export default suggest;
suggest.use('*', only('contributor'));

type Row = {
  id: number;
  business_id: number | null;
  business_name: string | null;
  proposed: Partial<Fields>;
  status: string;
  decided_on: string | null;
};

suggest.get('/', async (c) => {
  const { page, size, offset } = paging(c);
  const found = await c.var.db.query<Row>(
    `select s.id, s.business_id, b.name as business_name, s.proposed, s.status,
            to_char(s.decided_at, 'YYYY-MM-DD') as decided_on
     from suggestion s
     left join business b on b.id = s.business_id
     where s.account_id = $1
     order by s.id desc
     limit $2 offset $3`,
    [c.var.user!.id, size + 1, offset],
  );
  const rows = found.slice(0, size);
  const names = await industryNames(
    c.var.db,
    rows.map((row) => row.proposed.industry),
  );
  return c.html(
    <Page title="Suggest">
      <p>Tell the curators about a business we are missing, or a fix to one we have.</p>
      <p>
        <a href="/suggest/new">Suggest a new business</a>
      </p>
      <h2>Your suggestions</h2>
      <table>
        <thead>
          <tr>
            <th>Business</th>
            <th>What changed</th>
            <th>Status</th>
            <th>Decided</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr>
              <td>
                {row.business_id ? (
                  <a href={`/businesses/${row.business_id}`}>{row.business_name}</a>
                ) : (
                  'New business'
                )}
              </td>
              <td>
                <Changes proposed={row.proposed} names={names} />
              </td>
              <td>{row.status}</td>
              <td>{row.decided_on}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {rows.length === 0 && <p>You have not suggested anything yet.</p>}
      <Pager page={page} more={found.length > size} />
    </Page>,
  );
});

// {1,9}: every id fits in a PostgreSQL integer, so a longer number is no business.
const idPattern = /^[0-9]{1,9}$/;

suggest.get('/new', async (c) => {
  const text = c.req.query('business');
  const industries = await loadIndustries(c.var.db);
  if (text === undefined) {
    return c.html(<FormPage fields={readFields({})} industries={industries} />);
  }
  const business = idPattern.test(text)
    ? (await loadBusinesses(c.var.db, [Number(text)])).get(Number(text))
    : undefined;
  if (!business || business.merged_into_id) return c.notFound();
  return c.html(
    <FormPage
      fields={business}
      industries={industries}
      business={{ id: business.id, name: business.name }}
    />,
  );
});

const reasons: Record<string, string> = {
  suggestion_proposed_size: 'That is too much text for one suggestion.',
  suggestion_note_check: 'The note must be 2000 characters or fewer.',
};

suggest.post('/', async (c) => {
  const form = await c.req.parseBody();
  const fields = readFields(form);
  const note = String(form.note ?? '')
    .replaceAll('\0', '')
    .trim();
  const industries = await loadIndustries(c.var.db);
  const idText = String(form.business ?? '');

  // A fix compares with what we hold now and keeps only what changed. A new business keeps
  // every box that has something in it.
  let business: { id: number; name: string } | undefined;
  let proposed: Partial<Fields>;
  if (idText === '') {
    proposed = Object.fromEntries(
      Object.entries(fields).filter(([key, value]) => key === 'name' || value !== null),
    );
  } else {
    const current = idPattern.test(idText)
      ? (await loadBusinesses(c.var.db, [Number(idText)])).get(Number(idText))
      : undefined;
    if (!current || current.merged_into_id) return c.notFound();
    business = { id: current.id, name: current.name };
    proposed = changedFields(current, fields);
  }

  const show = (error: string) =>
    c.html(
      <FormPage
        fields={fields}
        industries={industries}
        business={business}
        note={note}
        error={error}
      />,
      422,
    );
  if (business && Object.keys(proposed).length === 0) {
    return show('You have not changed anything.');
  }
  const wrong = await problem(c.var.db, proposed);
  if (wrong) return show(wrong);
  if (note.length > 2000) return show(reasons.suggestion_note_check);

  try {
    await c.var.db.query(
      'insert into suggestion (account_id, business_id, proposed, note) values ($1, $2, $3, $4)',
      [c.var.user!.id, business?.id ?? null, JSON.stringify(proposed), note || null],
    );
  } catch (err) {
    const constraint = brokenConstraint(err);
    if (!constraint || !reasons[constraint]) throw err;
    return show(reasons[constraint]);
  }
  return c.redirect('/suggest', 303);
});

function FormPage({
  fields,
  industries,
  business,
  note = '',
  error,
}: {
  fields: Fields;
  industries: Parameters<typeof FieldInputs>[0]['industries'];
  business?: { id: number; name: string };
  note?: string;
  error?: string;
}) {
  return (
    <Page title={business ? `Suggest a fix to ${business.name}` : 'Suggest a new business'}>
      <p>
        {business
          ? 'Change what is wrong. Only the boxes you change go to the curators.'
          : 'Fill in what you know. A name is all we need.'}
      </p>
      <form method="post" action="/suggest">
        {error && <p class="error">{error}</p>}
        {business && <input type="hidden" name="business" value={String(business.id)} />}
        <FieldInputs fields={fields} industries={industries} />
        <label>
          Note to the curator (optional)
          <textarea name="note" rows={3}>
            {note}
          </textarea>
        </label>
        <p>
          <button>Send suggestion</button>
        </p>
      </form>
      <p>
        <a href="/suggest">Back to your suggestions</a>
      </p>
    </Page>
  );
}

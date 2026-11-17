// Businesses: the public directory. Anyone may search it and read a business, signed in or not.
//
//   GET /businesses       the search: name, industry, ZIP, and a box to include businesses outside the parish
//   GET /businesses/:id   one business, with everything we hold about it
//
// Nobody edits here. The curator's edit, close and merge screens come later.

import { Hono } from 'hono';
import type { Child } from 'hono/jsx';
import type { AppEnv } from '../db.ts';
import { Pager, paging } from '../list.tsx';
import { Page } from '../page.tsx';

type Row = {
  id: number;
  name: string;
  street: string | null;
  zip: string | null;
  status: string;
  opened_on: string | null;
  industry: string | null;
  naics_code: string | null;
};

type Industry = {
  id: number;
  naics_code: string;
  name: string | null;
  group_name: string | null;
};

export const title = 'Businesses';

const businesses = new Hono<AppEnv>();
export default businesses;

businesses.get('/', async (c) => {
  const { q, page, size, offset } = paging(c);
  // Only digits count in the ZIP box, and the industry is an id from the select; anything else is no filter.
  const zip = (c.req.query('zip') ?? '').replace(/\D/g, '').slice(0, 5);
  const industryText = c.req.query('industry') ?? '';
  const industry = /^[0-9]{1,9}$/.test(industryText) ? Number(industryText) : undefined;
  const outside = c.req.query('outside') === 'on';

  // The WHERE is built from fixed pieces. Every value reaches SQL as a $ parameter.
  const params: unknown[] = [];
  const param = (value: unknown) => `$${params.push(value)}`;
  const where = ['b.merged_into_id is null'];
  if (!outside) where.push('b.in_parish');
  // \, % and _ typed into the search box are plain characters, not wildcards.
  if (q) where.push(`b.name ilike '%' || ${param(q.replace(/[\\%_]/g, '\\$&'))} || '%'`);
  if (industry !== undefined) where.push(`b.industry_id = ${param(industry)}`);
  if (zip) where.push(`b.zip like ${param(zip)} || '%'`);
  // The best matches first when searching, by name otherwise. Asking for size + 1 rows tells us
  // whether a next page exists, without counting.
  const order = q ? `word_similarity(${param(q)}, b.name) desc, b.name, b.id` : 'b.name, b.id';
  const found = await c.var.db.query<Row>(
    `select b.id, b.name, b.street, b.zip, b.status, b.opened_on, i.name as industry, i.naics_code
     from business b
     left join industry i on i.id = b.industry_id
     where ${where.join(' and ')}
     order by ${order}
     limit ${param(size + 1)} offset ${param(offset)}`,
    params,
  );
  const industries = await c.var.db.query<Industry>(
    'select id, naics_code, name, group_name from industry order by name is null, group_name, name, naics_code',
  );
  return c.html(
    <Page title="Businesses">
      <p>Every business registered in East Baton Rouge Parish.</p>
      <form method="get" role="search">
        <label>
          Name
          <input type="search" name="q" value={q} placeholder="Search by name" />
        </label>
        <label>
          Industry
          <select name="industry">
            <option value="">Any industry</option>
            {groups(industries).map(([group, list]) => (
              <optgroup label={group}>
                {list.map((i) => (
                  <option value={String(i.id)} selected={i.id === industry}>
                    {i.name ?? i.naics_code}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </label>
        <label>
          ZIP code
          <input name="zip" value={zip} inputmode="numeric" maxlength={5} placeholder="70802" />
        </label>
        <fieldset>
          <label>
            <input name="outside" type="checkbox" checked={outside} />
            Include businesses outside the parish
          </label>
        </fieldset>
        <p>
          <button>Search</button>
        </p>
      </form>
      <table>
        <thead>
          <tr>
            <th>Name</th>
            <th>Industry</th>
            <th>Street and ZIP</th>
            <th>Status</th>
            <th>Opened</th>
          </tr>
        </thead>
        <tbody>
          {found.slice(0, size).map((b) => (
            <tr>
              <td>
                <a href={`/businesses/${b.id}`}>{b.name}</a>
              </td>
              <td>{b.industry ?? b.naics_code}</td>
              <td>{[b.street, b.zip].filter(Boolean).join(', ')}</td>
              <td>{b.status}</td>
              <td>{b.opened_on}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {found.length === 0 && <p>No businesses found.</p>}
      <Pager page={page} more={found.length > size} />
    </Page>,
  );
});

type Detail = Row & {
  legal_name: string | null;
  closed_on: string | null;
  group_name: string | null;
  city: string | null;
  state: string | null;
  address_id: string | null;
  latitude: number | null;
  longitude: number | null;
  phone: string | null;
  website: string | null;
  home_based: boolean | null;
  has_alcohol_licence: boolean | null;
  in_parish: boolean;
  account_number: string | null;
  merged_into_id: number | null;
  merged_name: string | null;
  source_name: string;
  source_homepage: string;
  attribution: string;
};

// {1,9}: every id fits in a PostgreSQL integer, so a longer number is a 404, not a database error.
businesses.get('/:id{[0-9]{1,9}}', async (c) => {
  const [b] = await c.var.db.query<Detail>(
    `select b.*, i.name as industry, i.naics_code, i.group_name,
            s.name as source_name, s.homepage as source_homepage, s.attribution,
            m.name as merged_name
     from business b
     join source s on s.id = b.source_id
     left join industry i on i.id = b.industry_id
     left join business m on m.id = b.merged_into_id
     where b.id = $1`,
    [Number(c.req.param('id'))],
  );
  if (!b) return c.notFound();
  const yesNo = (value: boolean | null) => (value === null ? '' : value ? 'Yes' : 'No');
  const fields: [string, Child][] = [
    ['Status', b.status],
    ['Legal name', b.legal_name],
    ['Opened', b.opened_on],
    ['Closed', b.closed_on],
    [
      'Industry',
      b.naics_code && [b.naics_code, b.industry, b.group_name].filter(Boolean).join(', '),
    ],
    ['Street', b.street],
    ['City', b.city],
    ['State', b.state],
    ['ZIP', b.zip],
    ['In the parish', yesNo(b.in_parish)],
    ['Address id', b.address_id],
    ['Latitude', b.latitude],
    ['Longitude', b.longitude],
    ['Phone', b.phone],
    // A stored website is only a link when it starts with http:// or https://.
    [
      'Website',
      b.website && /^https?:\/\//i.test(b.website) ? (
        <a href={b.website}>{b.website}</a>
      ) : (
        b.website
      ),
    ],
    ['Home-based', yesNo(b.home_based)],
    ['Alcohol licence', yesNo(b.has_alcohol_licence)],
    ['Account number', b.account_number],
  ];
  return c.html(
    <Page title={b.name}>
      {b.merged_into_id && (
        <p>
          Merged into <a href={`/businesses/${b.merged_into_id}`}>{b.merged_name}</a>.
        </p>
      )}
      <table>
        <tbody>
          {fields.map(([label, value]) => (
            <tr>
              <th scope="row">{label}</th>
              <td>{value}</td>
            </tr>
          ))}
          <tr>
            <th scope="row">Source</th>
            <td>
              {/* Safe only because the database keeps homepage to http(s)://. */}
              <a href={b.source_homepage}>{b.source_name}</a>
              {b.attribution && <small> {b.attribution}</small>}
            </td>
          </tr>
        </tbody>
      </table>
      <p>
        <a href="/businesses">Back to search</a>
      </p>
    </Page>,
  );
});

/**
 * The industries grouped by group name, in order. Named industries with no group go under "Other".
 * Codes only the Business dataset uses have no name; they go last, so no business is out of reach.
 */
function groups(industries: Industry[]): [string, Industry[]][] {
  const byGroup = new Map<string, Industry[]>();
  for (const i of industries) {
    const group = i.name === null ? 'Code only, no name' : (i.group_name ?? 'Other');
    byGroup.set(group, [...(byGroup.get(group) ?? []), i]);
  }
  return [...byGroup];
}

// Industries: browse open businesses by NAICS industry. Anyone may read it.
//
//   GET /industries       each industry that has open businesses, with its count, most businesses first
//   GET /industries/:id   the open businesses in one industry
//
// Like the Businesses search, it counts only businesses in the parish that are not merged duplicates.

import { Hono } from 'hono';
import { type AppEnv } from '../db.ts';
import { Pager, SearchBox, paging } from '../list.tsx';
import { Page } from '../page.tsx';

type IndustrySummary = {
  id: number;
  naics_code: string;
  name: string | null;
  group_name: string | null;
  business_count: number;
};

type IndustryDetail = {
  id: number;
  naics_code: string;
  name: string | null;
  group_name: string | null;
};

type BusinessRow = {
  id: number;
  name: string;
  street: string | null;
  city: string | null;
  zip: string | null;
};

export const title = 'Industries';

const industries = new Hono<AppEnv>();
export default industries;

industries.get('/', async (c) => {
  const { q, page, size, offset } = paging(c);
  const found = await c.var.db.query<IndustrySummary>(
    `select i.id, i.naics_code, i.name, i.group_name, count(b.id)::int as business_count
     from industry i
     join business b on b.industry_id = i.id
     where b.status = 'open'
       and b.in_parish
       and b.merged_into_id is null
       and (
         coalesce(i.name, '') ilike '%' || $1 || '%'
         or i.naics_code ilike '%' || $1 || '%'
         or coalesce(i.group_name, '') ilike '%' || $1 || '%'
       )
     group by i.id, i.naics_code, i.name, i.group_name
     order by business_count desc, i.naics_code
     limit $2 offset $3`,
    [q, size + 1, offset],
  );

  const rows = found.slice(0, size);
  const more = found.length > size;

  return c.html(
    <Page title="Industries">
      <p>Browse open businesses by NAICS industry classification.</p>
      <SearchBox q={q} />
      <table>
        <thead>
          <tr>
            <th>NAICS</th>
            <th>Industry</th>
            <th>Group</th>
            <th>Open businesses</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr>
              <td>{row.naics_code}</td>
              <td>
                <a href={`/industries/${row.id}`}>{row.name ?? `NAICS ${row.naics_code}`}</a>
              </td>
              <td>{row.group_name ?? ''}</td>
              <td>{row.business_count}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <Pager page={page} more={more} />
    </Page>,
  );
});

industries.get('/:id{[0-9]{1,9}}', async (c) => {
  const id = Number(c.req.param('id'));
  const [industry] = await c.var.db.query<IndustryDetail>(
    'select id, naics_code, name, group_name from industry where id = $1',
    [id],
  );
  if (!industry) return c.notFound();

  const { q, page, size, offset } = paging(c);
  const found = await c.var.db.query<BusinessRow>(
    `select id, name, street, city, zip
     from business
     where industry_id = $1
       and status = 'open'
       and in_parish
       and merged_into_id is null
       and name ilike '%' || $2 || '%'
     order by name, id
     limit $3 offset $4`,
    [id, q, size + 1, offset],
  );

  const rows = found.slice(0, size);
  const more = found.length > size;
  const heading = industry.name
    ? `${industry.name} (${industry.naics_code})`
    : `NAICS ${industry.naics_code}`;

  return c.html(
    <Page title={heading}>
      <p>
        <a href="/industries">Back to all industries</a>
        {industry.group_name ? ` · Group: ${industry.group_name}` : ''}
      </p>
      <SearchBox q={q} />
      {rows.length === 0 ? (
        <p>No open businesses found in this industry.</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>Business</th>
              <th>Address</th>
              <th>ZIP</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((biz) => (
              <tr>
                <td>
                  <a href={`/businesses/${biz.id}`}>{biz.name}</a>
                </td>
                <td>{[biz.street, biz.city].filter(Boolean).join(', ')}</td>
                <td>
                  {biz.zip ? <a href={`/zips/${encodeURIComponent(biz.zip)}`}>{biz.zip}</a> : ''}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <Pager page={page} more={more} />
    </Page>,
  );
});

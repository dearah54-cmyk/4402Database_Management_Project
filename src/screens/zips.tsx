// ZIPs: browse open businesses by ZIP code. Anyone may read it.
//
//   GET /zips        every ZIP code with its count of open businesses, most businesses first
//   GET /zips/:zip   the open businesses in one ZIP code
//
// Like the Businesses search, it counts only businesses in the parish that are not merged duplicates.

import { Hono } from 'hono';
import { type AppEnv } from '../db.ts';
import { Pager, SearchBox, paging } from '../list.tsx';
import { Page } from '../page.tsx';

type ZipSummary = {
  zip: string;
  business_count: number;
};

type BusinessRow = {
  id: number;
  name: string;
  street: string | null;
  city: string | null;
  industry_name: string | null;
};

export const title = 'ZIPs';

const zips = new Hono<AppEnv>();
export default zips;

zips.get('/', async (c) => {
  const { q, page, size, offset } = paging(c);
  const found = await c.var.db.query<ZipSummary>(
    `select zip, count(*)::int as business_count
     from business
     where status = 'open'
       and in_parish
       and merged_into_id is null
       and zip is not null
       and zip <> ''
       and zip ilike '%' || $1 || '%'
     group by zip
     order by business_count desc, zip
     limit $2 offset $3`,
    [q, size + 1, offset],
  );

  const rows = found.slice(0, size);
  const more = found.length > size;

  return c.html(
    <Page title="ZIP codes">
      <p>Browse open businesses in the parish by ZIP code.</p>
      <SearchBox q={q} />
      <table>
        <thead>
          <tr>
            <th>ZIP code</th>
            <th>Open businesses</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr>
              <td>
                <a href={`/zips/${encodeURIComponent(row.zip)}`}>{row.zip}</a>
              </td>
              <td>{row.business_count}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <Pager page={page} more={more} />
    </Page>,
  );
});

zips.get('/:zip', async (c) => {
  // PostgreSQL refuses a NUL character in text, so drop it, as paging() does for the search text.
  const zip = c.req.param('zip').replaceAll('\0', '').trim();
  const { q, page, size, offset } = paging(c);

  const found = await c.var.db.query<BusinessRow>(
    `select b.id, b.name, b.street, b.city, i.name as industry_name
     from business b
     left join industry i on i.id = b.industry_id
     where b.zip = $1
       and b.status = 'open'
       and b.in_parish
       and b.merged_into_id is null
       and b.name ilike '%' || $2 || '%'
     order by b.name, b.id
     limit $3 offset $4`,
    [zip, q, size + 1, offset],
  );

  const rows = found.slice(0, size);
  const more = found.length > size;

  return c.html(
    <Page title={`ZIP ${zip}`}>
      <p>
        <a href="/zips">Back to all ZIP codes</a>
      </p>
      <SearchBox q={q} />
      {rows.length === 0 ? (
        <p>No open businesses found in ZIP {zip}.</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>Business</th>
              <th>Address</th>
              <th>Industry</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((biz) => (
              <tr>
                <td>
                  <a href={`/businesses/${biz.id}`}>{biz.name}</a>
                </td>
                <td>{[biz.street, biz.city].filter(Boolean).join(', ')}</td>
                <td>{biz.industry_name ?? ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <Pager page={page} more={more} />
    </Page>,
  );
});

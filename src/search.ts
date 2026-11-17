// The one business search. The website, the JSON API and the command line all call
// searchBusinesses, so they always agree on what a search finds and in what order.

import type { Queryable } from './db.ts';

/** What a list of businesses shows. latitude and longitude are null when the business has no point. miles is there only when the search had a `near`. */
export type BusinessRow = {
  id: number;
  name: string;
  street: string | null;
  zip: string | null;
  status: string;
  opened_on: string | null;
  industry: string | null;
  naics_code: string | null;
  latitude: number | null;
  longitude: number | null;
  miles?: number;
};

export type BusinessFilter = {
  /** Part of the name. Case does not matter. */
  q?: string;
  /** An industry id. */
  industry?: number;
  /** The start of a ZIP code, such as 708 or 70802. Anything but digits is ignored. */
  zip?: string;
  /** Include businesses outside the parish. They are left out unless this is true. */
  outside?: boolean;
  /** Only open businesses. Closed ones show unless this is true. */
  open?: boolean;
  /** Only businesses within this many miles of the point, nearest first. */
  near?: { lat: number; lon: number; miles: number };
};

const METERS_PER_MILE = 1609.344;

/**
 * One page of businesses that match every filter given. Merged businesses never show.
 * `more` says whether another page follows: we ask for one row too many instead of counting.
 */
export async function searchBusinesses(
  db: Queryable,
  f: BusinessFilter,
  page: { size: number; offset: number },
): Promise<{ rows: BusinessRow[]; more: boolean }> {
  // PostgreSQL refuses a NUL character in text.
  const q = (f.q ?? '').replaceAll('\0', '').trim();
  const zip = (f.zip ?? '').replace(/\D/g, '').slice(0, 5);

  // The WHERE is built from fixed pieces. Every value reaches SQL as a $ parameter.
  const params: unknown[] = [];
  const param = (value: unknown) => `$${params.push(value)}`;
  const where = ['b.merged_into_id is null'];
  if (!f.outside) where.push('b.in_parish');
  if (f.open) where.push("b.status = 'open'");
  // \, % and _ typed into the search box are plain characters, not wildcards.
  if (q) where.push(`b.name ilike '%' || ${param(q.replace(/[\\%_]/g, '\\$&'))} || '%'`);
  if (f.industry !== undefined) where.push(`b.industry_id = ${param(f.industry)}`);
  if (zip) where.push(`b.zip like ${param(zip)} || '%'`);

  let miles = '';
  let order = 'b.name, b.id';
  if (f.near) {
    // Metres from the point to the business. A business with no point has no distance, so it never matches.
    const point = `ll_to_earth(${param(f.near.lat)}, ${param(f.near.lon)})`;
    const here = 'll_to_earth(b.latitude, b.longitude)';
    const radius = param(f.near.miles * METERS_PER_MILE);
    const metres = `earth_distance(${here}, ${point})`;
    // The box lets the business_earth index pick the few businesses worth measuring. It is a
    // little bigger than the circle, so the exact distance still has to be checked.
    where.push(`earth_box(${point}, ${radius}) @> ${here}`, `${metres} <= ${radius}`);
    miles = `, ${metres} / ${METERS_PER_MILE} as miles`;
    order = 'miles, b.name, b.id';
  } else if (q) {
    // The best matches first when searching.
    order = `word_similarity(${param(q)}, b.name) desc, b.name, b.id`;
  }

  const found = await db.query<BusinessRow>(
    `select b.id, b.name, b.street, b.zip, b.status, b.opened_on, i.name as industry, i.naics_code,
            b.latitude, b.longitude${miles}
     from business b
     left join industry i on i.id = b.industry_id
     where ${where.join(' and ')}
     order by ${order}
     limit ${param(page.size + 1)} offset ${param(page.offset)}`,
    params,
  );
  return { rows: found.slice(0, page.size), more: found.length > page.size };
}

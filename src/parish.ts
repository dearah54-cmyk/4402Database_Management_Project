// Loads the parish's two business datasets into the industry and business tables.
//
// importParish takes rows keyed by the API's field names: the rows of db/sample/*.csv (read with
// parseCsv) or the JSON the API sends. Running it again changes nothing: a registration is found
// again by its account number, a Business row by its source and address id.
//
// It does not match the two datasets. The same business may be in both, as two rows: finding
// them is the duplicates work, and a curator records a match in business.merged_into_id.

import type { Db, Queryable } from './db.ts';

/** One row of a dataset: the API's field names, with text values (the_geom may also be GeoJSON). */
export type ParishRow = Record<string, unknown>;

const REGISTRATIONS = 'Businesses Registered with EBR Parish';
const BUSINESS = 'Business';

/**
 * Reads CSV text (RFC 4180): quoted fields, "" for a quote inside one, line breaks inside quotes.
 * The first record names the columns. Each later record becomes an object keyed by them.
 */
export function parseCsv(text: string): Record<string, string>[] {
  const records: string[][] = [];
  let record: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = text.charCodeAt(0) === 0xfeff ? 1 : 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch !== '"') field += ch;
      else if (text[i + 1] === '"') field += text[i++];
      else quoted = false;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') {
      record.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      record.push(field);
      // A blank line is not a record.
      if (record.length > 1 || field !== '') records.push(record);
      record = [];
      field = '';
    } else field += ch;
  }
  if (quoted) throw new Error('CSV: a quoted field never ends.');
  if (field !== '' || record.length > 0) records.push([...record, field]);

  const [header = [], ...rows] = records;
  return rows.map((row, i) => {
    if (row.length !== header.length) {
      throw new Error(
        `CSV: record ${i + 2} has ${row.length} fields, the header has ${header.length}.`,
      );
    }
    return Object.fromEntries(header.map((name, j) => [name, row[j]]));
  });
}

// The cleaners. Each takes a raw value and gives back what the column holds, or null.

/** Text with spaces trimmed and collapsed; empty is null. A NUL character is dropped, PostgreSQL refuses it. */
function text(value: unknown): string | null {
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  return String(value).replaceAll('\0', '').replace(/\s+/g, ' ').trim() || null;
}

/** '1995-01-01T00:00:00.000' becomes '1995-01-01'. Not a real day is null. */
function day(value: unknown): string | null {
  const s = /^(\d{4}-\d{2}-\d{2})/.exec(text(value) ?? '')?.[1];
  return s && new Date(`${s}T00:00:00Z`).toISOString().startsWith(s) ? s : null;
}

function yesNo(value: unknown): boolean | null {
  const s = text(value)?.toLowerCase();
  return s === 'yes' ? true : s === 'no' ? false : null;
}

/** [latitude, longitude], or nulls when either is missing or out of range. */
function point(lat: unknown, lon: unknown): [number | null, number | null] {
  const [la, lo] = [Number(lat), Number(lon)];
  const ok = lat != null && lon != null && Math.abs(la) <= 90 && Math.abs(lo) <= 180;
  return ok ? [la, lo] : [null, null];
}

/**
 * A Registrations point. The API's JSON sends {"latitude": "34.19", "longitude": "-118.34", ...}
 * (numbers written as text, and no keys at all when the row has no point). A CSV holds the
 * address on two lines and then "(lat, lon)".
 */
function fromGeolocation(value: unknown): [number | null, number | null] {
  if (value && typeof value === 'object') {
    const { latitude, longitude } = value as { latitude?: unknown; longitude?: unknown };
    return point(latitude, longitude);
  }
  const m = /\(\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*\)\s*$/.exec(String(value ?? ''));
  return point(m?.[1], m?.[2]);
}

/** The_geom is 'POINT (lon lat)' in a CSV and {"coordinates": [lon, lat]} in the API's JSON. */
function fromTheGeom(value: unknown): [number | null, number | null] {
  if (value && typeof value === 'object') {
    const [lon, lat] = (value as { coordinates?: unknown[] }).coordinates ?? [];
    return point(lat, lon);
  }
  const m = /^POINT\s*\(\s*(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s*\)$/i.exec(text(value) ?? '');
  return point(m?.[2], m?.[1]);
}

/** A ZIP code: 5 digits. '70809-1234' becomes '70809'. Anything else (a foreign postal code) stays as written. */
function zip(value: unknown): string | null {
  const s = text(value);
  return s?.match(/^(\d{5})(-.*)?$/)?.[1] ?? s;
}

/** A NAICS code is exactly 6 digits. */
function naics(value: unknown): string | null {
  const s = text(value);
  return s && /^\d{6}$/.test(s) ? s : null;
}

type Clean = {
  account_number: string | null;
  name: string;
  legal_name: string | null;
  status: 'open' | 'closed';
  opened_on: string | null;
  closed_on: string | null;
  naics: string | null;
  street: string | null;
  city: string | null;
  state: string | null;
  zip: string | null;
  address_id: string | null;
  latitude: number | null;
  longitude: number | null;
  phone: string | null;
  website: string | null;
  home_based: boolean | null;
  has_alcohol_licence: boolean | null;
  in_parish: boolean;
};

function fromRegistration(r: ParishRow): Clean {
  const account = text(r.taccount);
  const name = text(r.tname) ?? text(r.tlegalname);
  if (!account || !name)
    throw new Error(`A registration needs an account number and a name: ${JSON.stringify(r)}`);
  const status = { O: 'open', C: 'closed' }[text(r.tstatus) ?? ''];
  if (!status)
    throw new Error(
      `Account ${account}: tstatus must be O or C, not ${JSON.stringify(r.tstatus)}.`,
    );
  const [latitude, longitude] = fromGeolocation(r.geolocation);
  const where = text(r.location)?.toLowerCase();
  return {
    account_number: account,
    name,
    legal_name: text(r.tlegalname),
    status: status as 'open' | 'closed',
    opened_on: day(r.topendate),
    closed_on: day(r.tclosedate),
    naics: naics(r.tnaic),
    street: text(r.tphysicaladdress1),
    city: text(r.tphysicalcity),
    state: text(r.tphysicalstate),
    zip: zip(r.tphysicalzipcode5),
    // tfilingstatus holds the parish address id (or a filing number such as N-25238); address_id is a letter.
    address_id: text(r.tfilingstatus),
    latitude,
    longitude,
    phone: null,
    website: null,
    home_based: null,
    has_alcohol_licence: null,
    in_parish: where !== 'outside ebr parish' && where !== 'outside louisiana',
  };
}

function fromBusiness(r: ParishRow): Clean {
  const address = text(r.address_id);
  const name = text(r.business_name);
  if (!address || !name)
    throw new Error(`A Business row needs an address id and a name: ${JSON.stringify(r)}`);
  const [latitude, longitude] = fromTheGeom(r.the_geom);
  return {
    account_number: null,
    name,
    legal_name: null,
    status: 'open',
    opened_on: null,
    closed_on: null,
    naics: naics(r.business_naics_code),
    street: text(r.full_address),
    city: text(r.city),
    state: null,
    zip: zip(r.zip),
    address_id: address,
    latitude,
    longitude,
    phone: text(r.phone_number),
    website: text(r.website),
    home_based: yesNo(r.home_based_business),
    has_alcohol_licence: yesNo(r.abc),
    in_parish: true,
  };
}

// The columns both upserts write, with the type each has in the business table. Rows travel to
// the database as one jsonb value per batch, so every value is still data, never SQL text.
const COLUMNS = {
  account_number: 'text',
  name: 'text',
  legal_name: 'text',
  status: 'text',
  opened_on: 'date',
  closed_on: 'date',
  street: 'text',
  city: 'text',
  state: 'text',
  zip: 'text',
  address_id: 'text',
  latitude: 'float8',
  longitude: 'float8',
  phone: 'text',
  website: 'text',
  home_based: 'boolean',
  has_alcohol_licence: 'boolean',
  in_parish: 'boolean',
} as const;
const FIELDS = ['source_id', 'industry_id', ...Object.keys(COLUMNS)];
const TYPES: Record<string, string> = { source_id: 'integer', industry_id: 'integer', ...COLUMNS };

// A curator who edited a business (edited_at is set) owns its name, legal name, address, phone,
// website, industry, home-based flag and opening date (the fields the curator screens edit), so
// a re-import leaves those alone. A registration's status and closing date still follow the
// parish data: only a closed business may have a closing date, so the two cannot be kept apart.
// merged_into_id is a curator's too, so an import never writes it.
const CURATOR_OWNS = new Set([
  'name',
  'legal_name',
  'home_based',
  'street',
  'city',
  'state',
  'zip',
  'address_id',
  'latitude',
  'longitude',
  'phone',
  'website',
  'industry_id',
  'opened_on',
]);
const update = (fields: string[]) =>
  fields
    .map((f) =>
      CURATOR_OWNS.has(f)
        ? `${f} = case when business.edited_at is null then excluded.${f} else business.${f} end`
        : `${f} = excluded.${f}`,
    )
    .join(', ');
const upsert = (conflict: string, updated = FIELDS) =>
  `insert into business (${FIELDS.join(', ')})
   select ${FIELDS.join(', ')}
   from jsonb_to_recordset($1::jsonb) as r(${FIELDS.map((f) => `${f} ${TYPES[f]}`).join(', ')})
   ${conflict} do update set ${update(updated)}
   returning id, account_number, status, opened_on, closed_on`;
const UPSERT_REGISTRATION = upsert('on conflict (account_number)');
// The Business dataset never says whether a business is open or closed, so a re-import
// keeps the status and dates we hold (a curator may have closed it).
const UPSERT_BUSINESS = upsert(
  'on conflict (source_id, address_id) where account_number is null',
  FIELDS.filter((f) => !['status', 'opened_on', 'closed_on'].includes(f)),
);

// One statement saves this many rows. PostgreSQL stops two changes to one row inside a single
// statement, so a batch never holds the same business twice (see lastOfEach).
const BATCH = 1000;

/** The rows with each key once. When a key repeats, the last row wins, as it would if they were saved one by one. */
function lastOfEach(rows: Clean[], key: (row: Clean) => string | null): Clean[] {
  return [...new Map(rows.map((row) => [key(row), row])).values()];
}

type Saved = {
  id: number;
  account_number: string;
  status: string;
  opened_on: string | null;
  closed_on: string | null;
};
type StatusRow = { business_id: number; status: string; changed_on: string };

/**
 * The status_change rows one saved registration needs. before is what the table held for it:
 * nothing if the registration is new, else its status and whether it already has history.
 * A new registration (or one with no history yet) gets the history its dates tell: open on
 * opened_on, closed on closed_on. An older one whose status changed gets one row for the change,
 * dated closed_on when that day comes after its newest row, else today.
 */
function historyFor(
  saved: Saved,
  before: { status: string; has_history: boolean; last_changed: string | null } | undefined,
  today: string,
): StatusRow[] {
  const row = (status: string, changed_on: string) => ({
    business_id: saved.id,
    status,
    changed_on,
  });
  if (before?.has_history) {
    if (before.status === saved.status) return [];
    // closed_on dates the change only when it comes after the newest row, such as a curator's
    // reopening; otherwise the history would not end on the status we now hold.
    const closedLater =
      saved.status === 'closed' && saved.closed_on && saved.closed_on > (before.last_changed ?? '');
    return [row(saved.status, closedLater ? saved.closed_on! : today)];
  }
  const rows: StatusRow[] = [];
  if (saved.opened_on) rows.push(row('open', saved.opened_on));
  if (saved.status === 'closed' && saved.closed_on) rows.push(row('closed', saved.closed_on));
  // A registration stored before, whose new status no row above shows, still gets its change.
  if (before && before.status !== saved.status && !rows.some((r) => r.status === saved.status)) {
    rows.push(row(saved.status, today));
  }
  return rows;
}

/**
 * Loads the rows in one transaction: industries first, then businesses, 1,000 rows to a
 * statement. Rows that were loaded before are updated, not added again. Each registration's
 * opening and closing go into status_change (see historyFor); the Business dataset has no dates,
 * so it gets none. Then it refreshes the duplicate pairs. alsoInTransaction runs last in the same
 * transaction. Returns how many rows of
 * each dataset it handled.
 */
export async function importParish(
  db: Db,
  registrations: ParishRow[],
  businesses: ParishRow[],
  alsoInTransaction?: (tx: Queryable) => Promise<void>,
): Promise<{ registrations: number; businesses: number; industries: number }> {
  const regs = registrations.map(fromRegistration);
  const biz = businesses.map(fromBusiness);
  const today = new Date().toLocaleDateString('en-CA');
  return db.transaction(async (tx: Queryable) => {
    const sources = await tx.query<{ id: number; name: string }>(
      'select id, name from source where name in ($1, $2)',
      [REGISTRATIONS, BUSINESS],
    );
    const source = (name: string) => {
      const found = sources.find((s) => s.name === name);
      if (!found) throw new Error(`The source "${name}" is missing from the source table.`);
      return found.id;
    };

    // Registrations name their industries; the Business dataset gives only the code.
    const industries = new Map<string, { name: string | null; group: string | null }>();
    for (const r of registrations) {
      const code = naics(r.tnaic);
      if (code) industries.set(code, { name: text(r.naicname), group: text(r.naicgroupname) });
    }
    for (const b of biz)
      if (b.naics && !industries.has(b.naics)) industries.set(b.naics, { name: null, group: null });
    const industryId = new Map<string, number>();
    for (const [code, { name, group }] of industries) {
      const [row] = await tx.query<{ id: number }>(
        `insert into industry (naics_code, name, group_name) values ($1, $2, $3)
         on conflict (naics_code) do update
           set name = coalesce(excluded.name, industry.name),
               group_name = coalesce(excluded.group_name, industry.group_name)
         returning id`,
        [code, name, group],
      );
      industryId.set(code, row.id);
    }
    // A code with no name still belongs to a group: the first two digits are its NAICS sector,
    // and in the parish data each sector has one group. Take it from a named code in that sector.
    await tx.exec(
      `update industry set group_name = (
         select min(n.group_name) from industry n
         where n.group_name is not null and left(n.naics_code, 2) = left(industry.naics_code, 2))
       where group_name is null`,
    );

    const registered = lastOfEach(regs, (r) => r.account_number);
    const addressed = lastOfEach(biz, (r) => r.address_id);
    for (const [rows, name, sql] of [
      [registered, REGISTRATIONS, UPSERT_REGISTRATION],
      [addressed, BUSINESS, UPSERT_BUSINESS],
    ] as const) {
      const sourceId = source(name);
      for (let i = 0; i < rows.length; i += BATCH) {
        const batch = rows.slice(i, i + BATCH);
        const values = batch.map((row) => ({
          source_id: sourceId,
          industry_id: row.naics ? industryId.get(row.naics) : null,
          ...Object.fromEntries(Object.keys(COLUMNS).map((c) => [c, row[c as keyof Clean]])),
        }));
        if (name !== REGISTRATIONS) {
          await tx.query(sql, [JSON.stringify(values)]);
          continue;
        }
        // What each registration looked like before this batch changes it.
        const was = await tx.query<{
          account_number: string;
          status: string;
          has_history: boolean;
          last_changed: string | null;
        }>(
          `select b.account_number, b.status,
                  exists (select 1 from status_change s where s.business_id = b.id) as has_history,
                  (select max(s.changed_on)::text from status_change s where s.business_id = b.id) as last_changed
           from business b where b.account_number = any($1::text[])`,
          [batch.map((row) => row.account_number)],
        );
        const before = new Map(was.map((row) => [row.account_number, row]));
        const saved = await tx.query<Saved>(sql, [JSON.stringify(values)]);
        const history = saved.flatMap((s) => historyFor(s, before.get(s.account_number), today));
        if (history.length > 0) {
          await tx.query(
            `insert into status_change (business_id, status, changed_on)
             -- Oldest first, and opening before closing on one day, so ids follow the history.
             select business_id, status, changed_on
             from jsonb_to_recordset($1::jsonb) as r(business_id integer, status text, changed_on date)
             where not exists (select 1 from status_change s
                               where s.business_id = r.business_id and s.status = r.status
                                 and s.changed_on = r.changed_on)
             order by r.business_id, r.changed_on, r.status desc`,
            [JSON.stringify(history)],
          );
        }
      }
    }
    // The duplicates list reads saved pairs (migration 007), so find them again for the new rows.
    // Counting the rows first lets PostgreSQL plan the long query well: it has no idea how big the table is yet.
    await tx.exec('analyze business');
    await tx.exec('select refresh_duplicate_pairs()');
    await alsoInTransaction?.(tx);
    return { registrations: regs.length, businesses: biz.length, industries: industries.size };
  });
}

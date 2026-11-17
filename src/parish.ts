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

/** The (lat, lon) that ends a Registrations geolocation, which also holds the address on the lines before it. */
function fromGeolocation(value: unknown): [number | null, number | null] {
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

// The columns both inserts write, in the order of the $ parameters after source_id and industry_id.
const COLUMNS = [
  'account_number',
  'name',
  'legal_name',
  'status',
  'opened_on',
  'closed_on',
  'street',
  'city',
  'state',
  'zip',
  'address_id',
  'latitude',
  'longitude',
  'phone',
  'website',
  'home_based',
  'has_alcohol_licence',
  'in_parish',
] as const;
const FIELDS = ['source_id', 'industry_id', ...COLUMNS];
// merged_into_id is a curator's, so a re-import never touches it.
const UPDATE = FIELDS.map((f) => `${f} = excluded.${f}`).join(', ');
const INSERT = `insert into business (${FIELDS.join(', ')})
  values (${FIELDS.map((_, i) => `$${i + 1}`).join(', ')})`;
const UPSERT_REGISTRATION = `${INSERT} on conflict (account_number) do update set ${UPDATE}`;
const UPSERT_BUSINESS = `${INSERT} on conflict (source_id, address_id) where account_number is null do update set ${UPDATE}`;

/**
 * Loads the rows in one transaction: industries first, then businesses. Rows that were loaded
 * before are updated, not added again. alsoInTransaction runs last in the same transaction. Returns how many rows of each dataset it handled.
 */
export async function importParish(
  db: Db,
  registrations: ParishRow[],
  businesses: ParishRow[],
  alsoInTransaction?: (tx: Queryable) => Promise<void>,
): Promise<{ registrations: number; businesses: number; industries: number }> {
  const regs = registrations.map(fromRegistration);
  const biz = businesses.map(fromBusiness);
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

    for (const [rows, name, upsert] of [
      [regs, REGISTRATIONS, UPSERT_REGISTRATION],
      [biz, BUSINESS, UPSERT_BUSINESS],
    ] as const) {
      const sourceId = source(name);
      for (const row of rows) {
        await tx.query(upsert, [
          sourceId,
          row.naics && industryId.get(row.naics),
          ...COLUMNS.map((c) => row[c]),
        ]);
      }
    }
    await alsoInTransaction?.(tx);
    return { registrations: regs.length, businesses: biz.length, industries: industries.size };
  });
}

// The fields of a business that people may suggest or edit, shared by the Suggest and Curator
// screens: reading them from a form, checking them, comparing two versions, writing them
// to the business table, and showing them.

import type { Queryable } from './db.ts';

export const editable = [
  'name',
  'legal_name',
  'street',
  'city',
  'zip',
  'phone',
  'website',
  'industry',
  'home_based',
] as const;
export type Field = (typeof editable)[number];

/** industry is a NAICS code (such as 722511), and home_based is null when we do not know. */
export type Fields = {
  name: string;
  legal_name: string | null;
  street: string | null;
  city: string | null;
  zip: string | null;
  phone: string | null;
  website: string | null;
  industry: string | null;
  home_based: boolean | null;
};

export const labels: Record<Field, string> = {
  name: 'Name',
  legal_name: 'Legal name',
  street: 'Street',
  city: 'City',
  zip: 'ZIP',
  phone: 'Phone',
  website: 'Website',
  industry: 'Industry',
  home_based: 'Home-based',
};

/** A business as the screens see it: the editable fields, and where it stands. */
export type Current = Fields & {
  id: number;
  status: string;
  opened_on: string | null;
  closed_on: string | null;
  merged_into_id: number | null;
};

/**
 * The businesses with these ids, by id. A business that does not exist is not in the answer.
 * A merged business is in it too: callers decide what that means.
 */
export async function loadBusinesses(db: Queryable, ids: number[]): Promise<Map<number, Current>> {
  const rows = await db.query<Current>(
    `select b.id, b.name, b.legal_name, b.street, b.city, b.zip, b.phone, b.website,
            i.naics_code as industry, b.home_based, b.status, b.opened_on, b.closed_on, b.merged_into_id
     from business b
     left join industry i on i.id = b.industry_id
     where b.id = any($1)`,
    [ids],
  );
  return new Map(rows.map((row) => [row.id, row]));
}

/** The fields out of a form: spaces trimmed, a blank box read as empty (null), except the name. */
export function readFields(form: Record<string, unknown>): Fields {
  // Drop every control character: PostgreSQL refuses NUL, and the others (like Escape) would
  // act on a terminal when the command-line search prints the name.
  const text = (name: string) =>
    String(form[name] ?? '')
      .replace(/\p{Cc}/gu, '')
      .trim();
  const optional = (name: string) => text(name) || null;
  return {
    name: text('name'),
    legal_name: optional('legal_name'),
    street: optional('street'),
    city: optional('city'),
    zip: optional('zip'),
    phone: optional('phone'),
    website: optional('website'),
    industry: optional('industry'),
    home_based: ({ yes: true, no: false } as Record<string, boolean>)[text('home_based')] ?? null,
  };
}

/** Only the fields that differ between what is stored and what was sent. */
export function changedFields(before: Fields, after: Fields): Partial<Fields> {
  const changes: Partial<Fields> = {};
  for (const key of editable) {
    if (before[key] !== after[key]) Object.assign(changes, { [key]: after[key] });
  }
  return changes;
}

/** Why these fields cannot be saved, in plain English, or undefined when they are fine. Only the fields present are checked. */
export async function problem(
  db: Queryable,
  changes: Partial<Fields>,
): Promise<string | undefined> {
  for (const key of editable) {
    const value = changes[key];
    if (typeof value === 'string' && value.length > 300) {
      return `${labels[key]} must be 300 characters or fewer.`;
    }
  }
  if ('name' in changes && !changes.name) return 'Name cannot be empty.';
  if (changes.zip && !/^[0-9]{5}$/.test(changes.zip)) return 'ZIP must be 5 digits.';
  if (changes.website && !/^https?:\/\/\S+$/i.test(changes.website)) {
    return 'Website must start with http:// or https://.';
  }
  if (changes.industry) {
    const found = await db.query('select 1 from industry where naics_code = $1', [
      changes.industry,
    ]);
    if (found.length === 0) return 'That industry is not in our list.';
  }
  return undefined;
}

/**
 * Writes these fields to a business, and only these, and marks it as changed by hand so a
 * re-import keeps the change. The column names come from the list above, never from a person.
 */
export async function applyFields(tx: Queryable, id: number, changes: Partial<Fields>) {
  const sets = ['edited_at = now()'];
  const params: unknown[] = [id];
  for (const key of editable) {
    if (!(key in changes)) continue;
    params.push(changes[key]);
    const slot = `$${params.length}`;
    sets.push(
      key === 'industry'
        ? `industry_id = (select id from industry where naics_code = ${slot})`
        : `${key} = ${slot}`,
    );
  }
  await tx.query(`update business set ${sets.join(', ')} where id = $1`, params);
}

type Industry = { naics_code: string; name: string | null; group_name: string | null };

export function loadIndustries(db: Queryable) {
  return db.query<Industry>(
    'select naics_code, name, group_name from industry order by group_name is null, group_name, name is null, name, naics_code',
  );
}

/** The names of these NAICS codes, so a code can be shown with its name. */
export async function industryNames(db: Queryable, codes: (string | null | undefined)[]) {
  const wanted = codes.filter((code): code is string => !!code);
  const rows = await db.query<{ naics_code: string; name: string | null }>(
    'select naics_code, name from industry where naics_code = any($1)',
    [wanted],
  );
  return new Map(rows.map((row) => [row.naics_code, row.name]));
}

/** One value as text for a person. */
export function show(key: Field, value: unknown, names?: Map<string, string | null>): string {
  if (key === 'home_based') return value === true ? 'Yes' : value === false ? 'No' : 'Unknown';
  if (value === null || value === undefined || value === '') return '(empty)';
  const name = key === 'industry' ? names?.get(String(value)) : undefined;
  return name ? `${value} ${name}` : String(value);
}

/** A list of the fields in a suggestion, such as "Phone: 225-555-0100". */
export function Changes({
  proposed,
  names,
}: {
  proposed: Partial<Fields>;
  names?: Map<string, string | null>;
}) {
  return (
    <ul>
      {editable
        .filter((key) => key in proposed)
        .map((key) => (
          <li>
            {labels[key]}: {show(key, proposed[key], names)}
          </li>
        ))}
    </ul>
  );
}

/** The input boxes for every editable field. The screen puts them inside its own form. */
export function FieldInputs({ fields, industries }: { fields: Fields; industries: Industry[] }) {
  const groups = new Map<string, Industry[]>();
  for (const industry of industries) {
    const group = industry.group_name ?? 'Other';
    groups.set(group, [...(groups.get(group) ?? []), industry]);
  }
  const text = (key: Exclude<Field, 'industry' | 'home_based'>) => (
    <label>
      {labels[key]}
      <input name={key} value={fields[key] ?? ''} required={key === 'name'} />
    </label>
  );
  return (
    <>
      {text('name')}
      {text('legal_name')}
      {text('street')}
      {text('city')}
      <label>
        ZIP
        <input name="zip" value={fields.zip ?? ''} inputmode="numeric" placeholder="70802" />
      </label>
      {text('phone')}
      <label>
        Website
        <input name="website" type="url" value={fields.website ?? ''} placeholder="https://" />
      </label>
      <label>
        Industry
        <select name="industry">
          <option value="">No industry</option>
          {[...groups].map(([group, list]) => (
            <optgroup label={group}>
              {list.map((i) => (
                <option value={i.naics_code} selected={i.naics_code === fields.industry}>
                  {i.naics_code} {i.name}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </label>
      <label>
        Home-based
        <select name="home_based">
          <option value="unknown" selected={fields.home_based === null}>
            Unknown
          </option>
          <option value="yes" selected={fields.home_based === true}>
            Yes
          </option>
          <option value="no" selected={fields.home_based === false}>
            No
          </option>
        </select>
      </label>
    </>
  );
}

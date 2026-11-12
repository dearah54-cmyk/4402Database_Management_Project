// Draws docs/schema.md, the database diagram that GitHub shows, from db/migrations.
// npm test runs this first (tsx src/schema.ts --write), so the diagram never goes stale.

import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { openDb, type Queryable } from './db.ts';
import { migrate } from './migrate.ts';

// Mermaid needs one-word types.
const SHORT_TYPES: Record<string, string> = {
  'timestamp with time zone': 'timestamptz',
  'timestamp without time zone': 'timestamp',
  'time with time zone': 'timetz',
  'time without time zone': 'time',
  'character varying': 'varchar',
  'double precision': 'float8',
};
const KEY_NAMES: Record<string, string> = { p: 'PK', f: 'FK', u: 'UK' };
// Mermaid reads "~a to ~b" in a note as a type, so ~ becomes the look-alike tilde U+223C.
const TILDE = String.fromCodePoint(0x223c);

/** The tables in the public schema, as a Mermaid ER diagram in Markdown. */
export async function drawSchema(db: Queryable): Promise<string> {
  const columns = await db.query<{
    tbl: string;
    col: string;
    type: string;
    keys: string[];
    note: string | null;
  }>(`
    select c.relname as tbl, a.attname as col, format_type(a.atttypid, null) as type,
           array(select distinct k.contype::text from pg_constraint k
                 where k.conrelid = c.oid and a.attnum = any(k.conkey) and k.contype in ('p', 'f', 'u')) as keys,
           col_description(c.oid, a.attnum) as note
    from pg_class c
    join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
    where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p') and c.relname <> 'schema_migrations'
    order by c.relname, a.attnum`);
  const links = await db.query<{
    child: string;
    parent: string;
    cols: string;
    required: boolean;
    single: boolean;
    identifying: boolean;
  }>(`
    select c.relname as child, p.relname as parent,
           string_agg(a.attname, ', ' order by a.attnum) as cols, bool_and(a.attnotnull) as required,
           exists (select 1 from pg_constraint u where u.conrelid = k.conrelid
                   and u.contype in ('p', 'u') and u.conkey <@ k.conkey) as single,
           exists (select 1 from pg_constraint u where u.conrelid = k.conrelid
                   and u.contype = 'p' and k.conkey <@ u.conkey) as identifying
    from pg_constraint k
    join pg_class c on c.oid = k.conrelid
    join pg_class p on p.oid = k.confrelid
    join pg_attribute a on a.attrelid = k.conrelid and a.attnum = any(k.conkey)
    where k.contype = 'f' and c.relnamespace = 'public'::regnamespace
    group by k.oid, k.conrelid, k.conkey, c.relname, p.relname
    order by c.relname, cols`);

  const lines = ['erDiagram'];
  for (const link of links) {
    // Parent side: || exactly one, |o zero or one (the column may be null).
    // Line: -- solid when the link is part of the child's primary key, .. dashed when not.
    // Child side: o{ zero or more, o| at most one (the link columns are unique).
    const parentEnd = link.required ? '||' : '|o';
    const line = link.identifying ? '--' : '..';
    const childEnd = link.single ? 'o|' : 'o{';
    lines.push(
      `  "${link.parent}" ${parentEnd}${line}${childEnd} "${link.child}" : "${link.cols}"`,
    );
  }
  let table = '';
  for (const { tbl, col, type, keys, note } of columns) {
    if (tbl !== table) {
      if (table) lines.push('  }');
      lines.push(`  "${tbl}" {`);
      table = tbl;
    }
    const keyList = ['p', 'f', 'u'].filter((k) => keys.includes(k)).map((k) => KEY_NAMES[k]);
    const shortType = (SHORT_TYPES[type] ?? type).replaceAll(' ', '_');
    const oneLine = note?.replace(/\s+/g, ' ').replaceAll('"', "'").replaceAll('~', TILDE);
    const comment = oneLine ? ` "${oneLine}"` : '';
    lines.push(
      `    ${shortType} ${col}${keyList.length ? ` ${keyList.join(', ')}` : ''}${comment}`,
    );
  }
  if (table) lines.push('  }');

  return [
    '# Database diagram',
    '',
    '`npm test` draws this from `db/migrations/`, so never edit it by hand.',
    '',
    '```mermaid',
    ...lines,
    '```',
    '',
  ].join('\n');
}

if (process.argv.includes('--write')) {
  const db = await openDb('memory://');
  await migrate(db);
  await writeFile(join(import.meta.dirname, '../docs/schema.md'), await drawSchema(db));
  await db.close();
}

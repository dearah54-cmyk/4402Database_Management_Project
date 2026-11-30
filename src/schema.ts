// Writes docs/schema.md, the list of relations with their keys and column notes, from db/migrations.
// npm test runs this first (tsx src/schema.ts --write), so the list never goes stale.

import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { openDb, type Queryable } from './db.ts';
import { migrate } from './migrate.ts';

/**
 * The tables in the public schema as a Markdown list of relations: columns, foreign keys, unique
 * columns, then the note on the table and on each column (comment on table, comment on column).
 */
export async function listSchema(db: Queryable): Promise<string> {
  const columns = await db.query<{
    tbl: string;
    col: string;
    pk: boolean;
    note: string | null;
    about: string | null;
  }>(`
    select c.relname::text as tbl, a.attname::text as col,
           exists (select 1 from pg_constraint k
                   where k.conrelid = c.oid and k.contype = 'p' and a.attnum = any(k.conkey)) as pk,
           col_description(c.oid, a.attnum) as note, obj_description(c.oid, 'pg_class') as about
    from pg_class c
    join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
    where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p') and c.relname <> 'schema_migrations'
    order by c.oid, a.attnum`);
  const keys = await db.query<{
    tbl: string;
    type: string;
    cols: string[];
    parent: string;
    refs: string[];
  }>(`
    select c.relname::text as tbl, k.contype::text as type, p.relname::text as parent,
           array(select a.attname::text from unnest(k.conkey) with ordinality u(n, i)
                 join pg_attribute a on a.attrelid = k.conrelid and a.attnum = u.n order by u.i) as cols,
           array(select a.attname::text from unnest(k.confkey) with ordinality u(n, i)
                 join pg_attribute a on a.attrelid = k.confrelid and a.attnum = u.n order by u.i) as refs
    from pg_constraint k
    join pg_class c on c.oid = k.conrelid
    left join pg_class p on p.oid = k.confrelid
    where k.contype in ('f', 'u') and c.relnamespace = 'public'::regnamespace and c.relname <> 'schema_migrations'
    order by c.oid, k.contype, k.conkey[1]`);

  const group = (names: string[]) => (names.length > 1 ? `(${names.join(', ')})` : names[0]);
  // A note on one line. GitHub reads ~a to ~b~ as crossed-out text, so each ~ is escaped.
  const text = (note: string) => note.replace(/\s+/g, ' ').replaceAll('~', '\\~');
  const tables = new Map<string, { cols: string[]; notes: string[]; about: string | null }>();
  for (const { tbl, col, pk, note, about } of columns) {
    if (!tables.has(tbl)) tables.set(tbl, { cols: [], notes: [], about });
    const table = tables.get(tbl)!;
    table.cols.push(pk ? `<ins>${col}</ins>` : col);
    if (note) table.notes.push(`\`${col}\`: ${text(note)}`);
  }
  const out = [
    '# Relational schema',
    '',
    '`npm test` writes this from `db/migrations/`, so never edit it by hand. A primary key is underlined. An arrow points from a foreign key to the table it refers to. A note on a column is its `comment on column`.',
  ];
  for (const [tbl, { cols, notes, about }] of tables) {
    out.push('', `**${tbl}**(${cols.join(', ')})`);
    if (about) out.push('', text(about));
    const items = keys
      .filter((k) => k.tbl === tbl)
      .map((k) =>
        k.type === 'f'
          ? `${group(k.cols)} → ${k.parent}(${k.refs.join(', ')})`
          : `Unique: ${group(k.cols)}`,
      )
      .concat(notes);
    if (items.length) out.push('', ...items.map((item) => `- ${item}`));
  }
  return out.join('\n') + '\n';
}

if (process.argv.includes('--write')) {
  const db = await openDb('memory://');
  await migrate(db);
  await writeFile(join(import.meta.dirname, '../docs/schema.md'), await listSchema(db));
  await db.close();
}

import assert from 'node:assert/strict';
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { loadSamples } from '../src/migrate.ts';
import { runQueries } from '../src/queries.ts';
import { freshDb } from './helpers.ts';

const folders: string[] = [];
after(() => Promise.all(folders.map((dir) => rm(dir, { recursive: true, force: true }))));

/** Writes query files into a new temporary folder and returns its path. */
async function folderWith(files: Record<string, string>): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'queries-'));
  folders.push(dir);
  for (const [name, sql] of Object.entries(files)) await writeFile(join(dir, name), sql);
  return dir;
}

test('a query becomes a heading, its SQL and a result table', async () => {
  const db = await freshDb();
  const dir = await folderWith({
    '02_second.sql': '-- Second question?\nselect 2 as n;',
    '01_first.sql': "-- First question?\nselect 1 as n, 'a' as letter;\n",
    'notes.txt': 'not a query',
  });
  const page = await runQueries(db, dir);
  assert.match(page, /^# Test queries\n/);
  assert.match(page, /sample rows in `db\/sample\/`/);
  assert.match(
    page,
    /## 1\. First question\?\n\nFile: `01_first\.sql`\n\n```sql\nselect 1 as n, 'a' as letter;\n```\n\n\| n \| letter \|\n\| --- \| --- \|\n\| 1 \| a \|\n\n1 row\.\n/,
  );
  assert.match(page, /## 2\. Second question\?/);
  assert.ok(page.indexOf('First question') < page.indexOf('Second question'));
  assert.doesNotMatch(page, /not a query/);
  await db.close();
});

test('only 10 rows are shown, and the page says how many there are', async () => {
  const db = await freshDb();
  const dir = await folderWith({
    '01_many.sql': '-- Many?\nselect n from generate_series(1, 37) n order by n;',
  });
  const page = await runQueries(db, dir);
  assert.match(page, /\| 10 \|\n\nAnd 27 more rows \(37 in all\)\.\n/);
  assert.doesNotMatch(page, /\| 11 \|/);
  await db.close();
});

test('a query with no rows says so', async () => {
  const db = await freshDb();
  const dir = await folderWith({ '01_none.sql': '-- None?\nselect 1 as n where false;' });
  assert.match(await runQueries(db, dir), /```\n\nNo rows\.\n/);
  await db.close();
});

test('a cell with a pipe, a line break or a backslash cannot break the table, and null shows as null', async () => {
  const db = await freshDb();
  const dir = await folderWith({
    '01_odd.sql':
      "-- Odd text?\nselect E'a|b\\nc\\\\d' as text, null as nothing, '2026-11-14'::date as day, '2026-11-14 10:00+00'::timestamptz as moment, '{\"a\":1}'::jsonb as data;",
  });
  const page = await runQueries(db, dir);
  const row = page.split('\n').find((line) => line.startsWith('| a'))!;
  assert.equal(row, '| a\\|b<br>c\\\\d | null | 2026-11-14 | 2026-11-14T10:00:00.000Z | {"a":1} |');
  await db.close();
});

test('a file with a bad first line, no SQL, or failing SQL is refused with its name', async () => {
  const db = await freshDb();
  await assert.rejects(
    runQueries(db, await folderWith({ '01_bad.sql': 'select 1;' })),
    /db\/queries\/01_bad\.sql: the first line must ask the question/,
  );
  await assert.rejects(
    runQueries(db, await folderWith({ '02_empty.sql': '-- Only a question?\n' })),
    /db\/queries\/02_empty\.sql has a question but no SQL/,
  );
  await assert.rejects(
    runQueries(db, await folderWith({ '03_fails.sql': '-- Fails?\nselect * from no_such_table;' })),
    /db\/queries\/03_fails\.sql failed: .*no_such_table/,
  );
  await db.close();
});

test('no query files gives a line on how to add the first', async () => {
  const db = await freshDb();
  assert.match(
    await runQueries(db, await folderWith({})),
    /no test queries yet.*db\/queries\/01_name\.sql/,
  );
  await db.close();
});

test('every real file in db/queries runs on the sample rows', async () => {
  const db = await freshDb();
  await loadSamples(db);
  const page = await runQueries(db);
  const files = (await readdir(join(import.meta.dirname, '../db/queries'))).filter((f) =>
    f.endsWith('.sql'),
  );
  for (const file of files) assert.ok(page.includes(`File: \`${file}\``), file);
  await db.close();
});

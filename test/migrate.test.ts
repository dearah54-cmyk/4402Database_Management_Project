import assert from 'node:assert/strict';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { Db } from '../src/db.ts';
import { loadSamples, migrate } from '../src/migrate.ts';
import { emptyDb, freshDb } from './helpers.ts';

const count = async (db: Db, sql: string) =>
  (await db.query<{ n: number }>(`select count(*) as n from ${sql}`))[0].n;

/** Writes migration files into a new temporary folder and returns its path. */
async function folderWith(files: Record<string, string>): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'migrations-'));
  for (const [name, sql] of Object.entries(files)) await writeFile(join(dir, name), sql);
  return dir;
}

test('the real migrations apply, and a second run applies nothing', async () => {
  const db = await freshDb();
  assert.deepEqual(await migrate(db), []);
  await db.close();
});

test('a failing migration leaves nothing behind', async () => {
  const db = await emptyDb();
  const dir = await folderWith({
    '001_works.sql': 'create table a (x int);',
    '002_fails.sql': 'create table b (x int); select * from no_such_table;',
  });
  await assert.rejects(migrate(db, dir), /002_fails\.sql failed.*no_such_table/);
  const tables = await db.query<{ table_name: string }>(
    "select table_name from information_schema.tables where table_schema = 'public' order by table_name",
  );
  assert.deepEqual(
    tables.map((t) => t.table_name),
    ['a', 'schema_migrations'],
  );
  await db.close();
});

test('badly named or same-numbered migrations are refused', async () => {
  const db = await emptyDb();
  await assert.rejects(
    migrate(db, await folderWith({ '1_short.sql': 'select 1;' })),
    /name it like/,
  );
  await assert.rejects(
    migrate(db, await folderWith({ '001_one.sql': 'select 1;', '001_two.sql': 'select 2;' })),
    /001_one\.sql and 001_two\.sql are both numbered 001/,
  );
  await db.close();
});

test('a migration edited after it ran is refused', async () => {
  const db = await emptyDb();
  const dir = await folderWith({ '001_one.sql': 'create table a (x int);' });
  await migrate(db, dir);
  await writeFile(join(dir, '001_one.sql'), 'create table a (x int, y int);');
  await assert.rejects(migrate(db, dir), /changed after it ran/);
  await db.close();
});

test('the sample rows load into a new database with the generated data, once', async () => {
  const db = await freshDb();
  assert.equal(await count(db, 'account'), 0, 'a fresh test database starts empty');
  const applied = await loadSamples(db);
  assert.equal(applied.at(-1), 'sample/generated');
  const people = await count(db, 'account');
  assert.equal(people, 35);
  assert.ok((await count(db, 'api_request')) > 0);
  assert.equal(await count(db, "schema_migrations where name = 'sample/generated'"), 1);

  // A second run loads nothing, so the people are not made twice.
  assert.deepEqual(await loadSamples(db), []);
  assert.equal(await count(db, 'account'), people);
  await db.close();
});

test('a database loaded before the generated data existed is told to run npm run reset', async (t) => {
  const db = await freshDb();
  await loadSamples(db);
  await db.exec("delete from schema_migrations where name = 'sample/generated'");
  const log = t.mock.method(console, 'log', () => {});
  assert.deepEqual(await loadSamples(db), []);
  assert.match(String(log.mock.calls[0]?.arguments[0]), /generated.*npm run reset/);
  await db.close();
});

test('sample rows load into a new database only, even when a migration has the same file name', async (t) => {
  const db = await freshDb();
  const dir = await folderWith({
    '001_sources.sql':
      "insert into source (name, homepage, may_store) values ('Sample', 'https://example.com', false);",
  });
  assert.deepEqual(await loadSamples(db, dir), ['sample/001_sources.sql']);
  await writeFile(join(dir, '001_sources.sql'), 'select 1;'); // edited after it loaded: no error
  assert.deepEqual(await loadSamples(db, dir), []);
  assert.deepEqual(await db.query("select name from source where name = 'Sample'"), [
    { name: 'Sample' },
  ]);

  // A sample file that arrives later, say from a git pull, waits for npm run reset.
  const log = t.mock.method(console, 'log', () => {});
  await writeFile(join(dir, '002_more.sql'), 'select 1;');
  assert.deepEqual(await loadSamples(db, dir), []);
  assert.match(String(log.mock.calls[0]?.arguments[0]), /002_more\.sql.*npm run reset/);
  await db.close();
});

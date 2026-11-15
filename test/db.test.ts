import assert from 'node:assert/strict';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { brokenConstraint, openDb } from '../src/db.ts';
import { emptyDb } from './helpers.ts';

test('PGlite and PostgreSQL return the same JavaScript values', async () => {
  const db = await emptyDb();
  const [row] = await db.query(
    "select count(*) as n, date '2026-12-01' as day, interval '3 days' as span, 1.50::numeric as price, true as yes",
  );
  assert.deepEqual(row, { n: 1, day: '2026-12-01', span: '3 days', price: '1.50', yes: true });
  // A JavaScript Date sent as a parameter is read in UTC on both, whatever the computer's time zone.
  const [lists] = await db.query(
    "select array[date '2026-12-01'] as days, array[2::bigint] as ns, array[interval '3 days'] as spans",
  );
  assert.deepEqual(lists, { days: ['2026-12-01'], ns: [2], spans: ['3 days'] });
  const [sent] = await db.query('select $1::date as day', [new Date('2026-12-01T00:00:00Z')]);
  assert.deepEqual(sent, { day: '2026-12-01' });
  await db.close();
  await db.close(); // closing twice is harmless, on both drivers
});

test('a refused row names the rule it broke, on both drivers', async () => {
  const db = await emptyDb();
  await db.exec("create table lead (stage text not null check (stage <> ''))");
  const refusal = (sql: string) => db.query(sql).then(() => undefined, brokenConstraint);
  assert.equal(await refusal("insert into lead values ('')"), 'lead_stage_check');
  assert.equal(await refusal('insert into lead values (null)'), 'lead_stage_not_null');
  await db.close();
});

test('only one program at a time can open the PGlite files', async () => {
  const dataDir = join(await mkdtemp(join(tmpdir(), 'pglite-')), 'db');
  const first = await openDb(dataDir);
  await assert.rejects(openDb(dataDir), /open in another program/);
  await first.close();
  await first.close(); // closing twice is harmless

  // A lock left behind by a program that crashed doesn't block the next one.
  await writeFile(`${dataDir}.lock`, '2147483647');
  const second = await openDb(dataDir);
  await second.close();
});

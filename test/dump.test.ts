import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { loadSamples } from '../src/migrate.ts';
import { runQueries } from '../src/queries.ts';
import { emptyDb, freshDb } from './helpers.ts';

test('db/biz-radar.sql loads into an empty database and gives the test queries their sample outcomes', async () => {
  const sample = await freshDb();
  await loadSamples(sample);
  const expected = await runQueries(sample);
  await sample.close();

  const db = await emptyDb();
  await db.exec(await readFile(join(import.meta.dirname, '../db/biz-radar.sql'), 'utf8'));
  // The file empties search_path while it loads, as pg_dump files do; put it back.
  await db.exec('reset search_path');
  assert.equal(
    await runQueries(db),
    expected,
    'db/biz-radar.sql is out of date: run npm run dump, then npm test.',
  );
  await db.close();
});

import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { createApp } from '../src/app.tsx';
import { freshDb } from './helpers.ts';

const db = await freshDb();
const app = createApp(db);
after(() => db.close());

/** Sends a form the way a browser does when you press its button. */
function submit(path: string, fields: Record<string, string>) {
  return app.request(path, { method: 'POST', body: new URLSearchParams(fields) });
}

test('the list shows the two parish datasets', async () => {
  const page = await (await app.request('/sources')).text();
  assert.match(page, /Businesses Registered with EBR Parish/);
  assert.match(page, />Business</);
  // count(*) must be the number 2 on PGlite and on PostgreSQL alike, not the string "2".
  const [{ n }] = await db.query<{ n: number }>('select count(*) as n from source');
  assert.equal(n, 2);
});

test('add, change and delete a source', async () => {
  let res = await submit('/sources', { name: 'Test source', homepage: 'https://example.com' });
  assert.equal(res.status, 303);
  const [added] = await db.query<{ id: number; may_store: boolean }>(
    "select id, may_store from source where name = 'Test source'",
  );
  assert.equal(added.may_store, false, 'an unticked box means false');

  res = await submit(`/sources/${added.id}`, { name: 'Renamed source', homepage: 'https://example.com', may_store: 'on' });
  assert.equal(res.status, 303);
  const [changed] = await db.query('select name, may_store from source where id = $1', [added.id]);
  assert.deepEqual(changed, { name: 'Renamed source', may_store: true });

  res = await submit(`/sources/${added.id}/delete`, {});
  assert.equal(res.status, 303);
  assert.deepEqual(await db.query('select id from source where id = $1', [added.id]), []);
});

test('the database refuses a bad source, and the form says why', async () => {
  const badHomepage = await submit('/sources', { name: 'Bad homepage', homepage: 'ftp://example.com' });
  assert.equal(badHomepage.status, 422);
  assert.match(await badHomepage.text(), /must start with http/);

  const takenName = await submit('/sources', { name: 'Business', homepage: 'https://example.com' });
  assert.equal(takenName.status, 422);
  assert.match(await takenName.text(), /already has that name/);
});

test('a source that does not exist is a 404', async () => {
  assert.equal((await app.request('/sources/9999')).status, 404);
});

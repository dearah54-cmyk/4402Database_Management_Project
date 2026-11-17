import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { createApp } from '../src/app.tsx';
import { hashApiKey } from '../src/keys.ts';
import { freshDb, signInAs } from './helpers.ts';

const db = await freshDb();
const app = createApp(db);
after(() => db.close());
const developer = await signInAs(db, 'developer');
const [{ id: otherId }] = await db.query<{ id: number }>(
  "insert into account (name, email, role) values ('Other Dev', 'other@test.example', 'developer') returning id",
);
const other = `account=${otherId}`;

/** Sends a form the way a browser does from one of our own pages. A developer is signed in unless you pass another cookie. */
const submit = (
  path: string,
  fields: Record<string, string> = {},
  cookie = developer,
  origin = 'http://localhost',
) =>
  app.request(path, {
    method: 'POST',
    body: new URLSearchParams(fields),
    headers: { origin, cookie },
  });
const page = async (cookie = developer) =>
  (await app.request('/api-keys', { headers: { cookie } })).text();

/** Makes a key on the screen and returns the whole key from the page that shows it. */
async function makeKey(name: string, cookie = developer): Promise<string> {
  const res = await submit('/api-keys', { name }, cookie);
  assert.equal(res.status, 200);
  const key = /<code>(br_[0-9a-f]{32})<\/code>/.exec(await res.text());
  assert.ok(key, 'the page shows the key');
  return key[1];
}
/** The text of each cell in the table row that mentions this name. */
function cells(html: string, name: string): string[] {
  const row = [...html.matchAll(/<tr>(.*?)<\/tr>/gs)].find((m) =>
    m[1].includes(`<td>${name}</td>`),
  );
  assert.ok(row, `a row for ${name}`);
  return [...row[1].matchAll(/<td>(.*?)<\/td>/gs)].map((m) => m[1].replace(/<[^>]*>/g, '').trim());
}
const call = (key: string, path = '/api/businesses') =>
  app.request(path, { headers: { authorization: `Bearer ${key}` } });

test('signed out goes to sign in, and another role is refused', async () => {
  const curator = await signInAs(db, 'curator');
  const paths = ['/api-keys', '/api-keys/1/revoke'];
  for (const path of paths) {
    const method = path.endsWith('revoke') ? 'POST' : 'GET';
    const out = await app.request(path, { method, headers: { origin: 'http://localhost' } });
    assert.equal(out.status, 303, `${path} signed out`);
    assert.equal(out.headers.get('location'), '/sign-in');
    const wrong = await app.request(path, {
      method,
      headers: { cookie: curator, origin: 'http://localhost' },
    });
    assert.equal(wrong.status, 403, `${path} as a curator`);
  }
  const post = await submit('/api-keys', { name: 'x' }, curator);
  assert.equal(post.status, 403);
  const signedOut = await app.request('/api-keys', {
    method: 'POST',
    body: new URLSearchParams({ name: 'x' }),
    headers: { origin: 'http://localhost' },
  });
  assert.equal(signedOut.status, 303);
  assert.deepEqual(await db.query('select id from api_key'), [], 'none of those made a key');
});

test('a form sent from another website is refused', async () => {
  const forged = await submit('/api-keys', { name: 'sneaky' }, developer, 'http://evil.example');
  assert.equal(forged.status, 403);
  assert.deepEqual(await db.query('select id from api_key'), []);
});

test('only developers see the menu link', async () => {
  const link = '<a href="/api-keys">API keys</a>';
  const html = await (await app.request('/sources', { headers: { cookie: developer } })).text();
  assert.ok(html.includes(`<li>${link}</li>`));
  const curator = await signInAs(db, 'curator');
  assert.ok(
    !(await (await app.request('/sources', { headers: { cookie: curator } })).text()).includes(
      link,
    ),
  );
  assert.ok(!(await (await app.request('/sources')).text()).includes(link));
});

test('the page starts empty, and says how to call the API', async () => {
  const html = await page();
  assert.match(html, /You have no keys yet/);
  assert.match(html, /<h2>How to call the API<\/h2>/);
  assert.match(
    html,
    /curl -H &quot;Authorization: Bearer br_your_key_here&quot; &quot;http:\/\/localhost\/api\/businesses/,
  );
});

test('making a key shows it once, and the database keeps only its hash', async () => {
  const res = await submit('/api-keys', { name: ' my laptop ' });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  const html = await res.text();
  const key = /<code>(br_[0-9a-f]{32})<\/code>/.exec(html)![1];
  assert.match(html, /It will not be shown again/);
  const [row] = await db.query<{ name: string; key_hash: string; key_prefix: string }>(
    'select name, key_hash, key_prefix from api_key',
  );
  assert.deepEqual(row, {
    name: 'my laptop',
    key_hash: hashApiKey(key),
    key_prefix: key.slice(0, 8),
  });
  // The list shows the name and the start of the key, never the whole key.
  const list = await page();
  assert.ok(!list.includes(key));
  assert.deepEqual(cells(list, 'my laptop').slice(0, 2), ['my laptop', key.slice(0, 8)]);
  // And the key works.
  assert.equal((await call(key)).status, 200);
});

test('a name must be 1 to 100 characters', async () => {
  for (const name of ['', '   ', 'x'.repeat(101)]) {
    const res = await submit('/api-keys', { name });
    assert.equal(res.status, 422);
    assert.match(await res.text(), /Name must be 1 to 100 characters/);
  }
  assert.equal((await db.query('select id from api_key')).length, 1, 'only the laptop key');
});

test('the page counts calls in total and in the last 7 days', async () => {
  const key = await makeKey('counted');
  for (let i = 0; i < 3; i++) await call(key);
  await call(key, '/api/businesses?page=0');
  const [{ id }] = await db.query<{ id: number }>('select id from api_key where key_hash = $1', [
    hashApiKey(key),
  ]);
  await db.query(
    "insert into api_request (api_key_id, path, status, requested_at) values ($1, '/api', 200, now() - interval '10 days')",
    [id],
  );
  const row = cells(await page(), 'counted');
  assert.deepEqual([row[4], row[5]], ['5', '4']);
  assert.equal(cells(await page(), 'my laptop')[4], '1', 'a key counts only its own calls');
});

test('a developer sees only their own keys and calls', async () => {
  assert.match(await page(other), /You have no keys yet/);
  const theirs = await makeKey('theirs', other);
  await call(theirs);
  await call(theirs);
  const html = await page(other);
  assert.deepEqual(cells(html, 'theirs').slice(4), ['2', '2', 'Revoke']);
  assert.ok(!html.includes('<td>my laptop</td>') && !html.includes('<td>counted</td>'));
  assert.ok(!(await page()).includes('<td>theirs</td>'));
});

test('revoking stops the key, keeps its history, and says when it was already done', async () => {
  const key = await makeKey('to revoke');
  await call(key);
  const [{ id }] = await db.query<{ id: number }>('select id from api_key where key_hash = $1', [
    hashApiKey(key),
  ]);
  const res = await submit(`/api-keys/${id}/revoke`);
  assert.equal(res.status, 303);
  assert.equal(res.headers.get('location'), '/api-keys');
  const [row] = await db.query<{ revoked: boolean }>(
    'select revoked_at is not null as revoked from api_key where id = $1',
    [id],
  );
  assert.equal(row.revoked, true);

  assert.equal((await call(key)).status, 401);
  const list = await page();
  const cell = cells(list, 'to revoke');
  assert.match(cell[3], /^\d{4}-\d\d-\d\d \d\d:\d\d$/, 'the revoked date shows');
  assert.equal(cell[4], '1', 'the history stays; a refused call is not counted');
  assert.ok(!list.includes(`action="/api-keys/${id}/revoke"`), 'no button on a revoked key');

  const again = await submit(`/api-keys/${id}/revoke`);
  assert.equal(again.status, 200);
  assert.match(await again.text(), /already revoked/);
});

test('another developer cannot revoke a key, and an unknown id is a 404', async () => {
  const key = await makeKey('mine alone');
  const [{ id }] = await db.query<{ id: number }>('select id from api_key where key_hash = $1', [
    hashApiKey(key),
  ]);
  const res = await submit(`/api-keys/${id}/revoke`, {}, other);
  assert.equal(res.status, 404);
  assert.equal((await call(key)).status, 200, 'the key still works');
  assert.equal((await submit('/api-keys/999999/revoke')).status, 404);
  assert.equal((await submit('/api-keys/99999999999/revoke')).status, 404);
});

test('a NUL character in a key name is dropped, not a 500', async () => {
  const res = await submit('/api-keys', { name: 'a\0b' });
  assert.equal(res.status, 200);
  assert.match(await page(), />ab</);
});

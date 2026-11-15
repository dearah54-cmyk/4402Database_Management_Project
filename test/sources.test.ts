import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { createApp } from '../src/app.tsx';
import { freshDb, signInAs } from './helpers.ts';

const db = await freshDb();
const app = createApp(db);
after(() => db.close());
const curator = await signInAs(db, 'curator');

/** Sends a form the way a browser does when you press its button, from one of our own pages. A curator is signed in unless you pass another cookie. */
function submit(
  path: string,
  fields: Record<string, string>,
  origin = 'http://localhost',
  cookie = curator,
) {
  return app.request(path, {
    method: 'POST',
    body: new URLSearchParams(fields),
    headers: { origin, cookie },
  });
}

test('the list shows the two parish datasets', async () => {
  const page = await (await app.request('/sources')).text();
  assert.match(page, /Businesses Registered with EBR Parish/);
  assert.match(page, />Business</);
});

test('add, change and delete a source', async () => {
  let res = await submit('/sources', { name: 'Test source', homepage: 'https://example.com' });
  assert.equal(res.status, 303);
  const [added] = await db.query<{ id: number; may_store: boolean }>(
    "select id, may_store from source where name = 'Test source'",
  );
  assert.equal(added.may_store, false, 'an unticked box means false');

  res = await submit(`/sources/${added.id}`, {
    name: 'Renamed source',
    homepage: 'https://example.com',
    may_store: 'on',
  });
  assert.equal(res.status, 303);
  const [changed] = await db.query('select name, may_store from source where id = $1', [added.id]);
  assert.deepEqual(changed, { name: 'Renamed source', may_store: true });

  res = await submit(`/sources/${added.id}/delete`, {});
  assert.equal(res.status, 303);
  assert.deepEqual(await db.query('select id from source where id = $1', [added.id]), []);
});

test('the database refuses a bad source, and the form says why', async () => {
  const badHomepage = await submit('/sources', {
    name: 'Bad homepage',
    homepage: 'ftp://example.com',
  });
  assert.equal(badHomepage.status, 422);
  assert.match(await badHomepage.text(), /must start with http/);

  const takenName = await submit('/sources', { name: 'Business', homepage: 'https://example.com' });
  assert.equal(takenName.status, 422);
  assert.match(await takenName.text(), /already has that name/);
});

test('a source still in use cannot be deleted, and the page says why', async () => {
  // Stands in for a table such as business, whose rows will point at their source.
  await db.exec('create table uses_source (source_id integer references source)');
  const [source] = await db.query<{ id: number }>("select id from source where name = 'Business'");
  await db.query('insert into uses_source values ($1)', [source.id]);

  const res = await submit(`/sources/${source.id}/delete`, {});
  assert.equal(res.status, 422);
  assert.match(await res.text(), /still use this source/);
  await db.exec('drop table uses_source');
});

test('a source that does not exist is a 404', async () => {
  const get = (path: string) => app.request(path, { headers: { cookie: curator } });
  assert.equal((await get('/sources/9999')).status, 404);
  // Too big for an integer id: still a 404, not a database error.
  assert.equal((await get('/sources/99999999999')).status, 404);
});

test('a form posted from another website is refused', async () => {
  const res = await submit(
    '/sources',
    { name: 'Forged', homepage: 'https://example.com' },
    'https://evil.example',
  );
  assert.equal(res.status, 403);
  assert.deepEqual(await db.query("select id from source where name = 'Forged'"), []);
});

test('a long list shows 50 a page, and Next and Previous keep the search', async () => {
  await db.exec(
    "insert into source (name, homepage, may_store) select 'Bulk ' || lpad(n::text, 3, '0'), 'https://example.com', false from generate_series(1, 60) n",
  );
  const first = await (await app.request('/sources?q=bulk')).text();
  assert.match(first, /Bulk 001/);
  assert.doesNotMatch(first, /Bulk 051/);
  assert.match(first, /href="\?q=bulk&amp;page=2">Next/);
  assert.doesNotMatch(first, />Previous</);

  const second = await (await app.request('/sources?q=bulk&page=2')).text();
  assert.match(second, /Bulk 051/);
  assert.doesNotMatch(second, /Bulk 050/);
  assert.doesNotMatch(second, />Next</);
  assert.match(second, /href="\?q=bulk&amp;page=1">Previous/);
  await db.exec("delete from source where name like 'Bulk %'");
});

test('the search box filters, and a wild page number is page 1', async () => {
  const found = await (await app.request('/sources?q=BUSINESS')).text();
  assert.match(found, /Businesses Registered with EBR Parish/);
  const none = await (await app.request('/sources?q=zzzz')).text();
  assert.doesNotMatch(none, /Businesses Registered/);
  const wild = await (await app.request('/sources?page=abc')).text();
  assert.match(wild, /Businesses Registered/);
  assert.equal((await app.request('/sources?page=-3')).status, 200);
  assert.equal((await app.request('/sources?page=1e20')).status, 200);
  assert.equal((await app.request('/sources?q=%00')).status, 200);
});

test('Pico is served, and every page links it before our own stylesheet', async () => {
  const css = await app.request('/pico.css');
  assert.equal(css.status, 200);
  assert.match(css.headers.get('content-type') ?? '', /^text\/css/);
  const page = await (await app.request('/sources')).text();
  const pico = page.indexOf('href="/pico.css"');
  assert.ok(pico > -1 && pico < page.indexOf('href="/style.css"'));
});

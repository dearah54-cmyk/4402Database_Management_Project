import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { createApp } from '../src/app.tsx';
import { freshDb, signInAs } from './helpers.ts';

const db = await freshDb();
const app = createApp(db);
after(() => db.close());

const cam = await signInAs(db, 'contributor');
const curator = await signInAs(db, 'curator');
const [{ id: camId }] = await db.query<{ id: number }>(
  "select id from account where role = 'contributor'",
);
// A second contributor, whose suggestions Cam must never see.
const [{ id: otherId }] = await db.query<{ id: number }>(
  "insert into account (name, email, role) values ('Other Person', 'other@test.example', 'contributor') returning id",
);
const other = `account=${otherId}`;

await db.exec(
  "insert into industry (naics_code, name, group_name) values ('722511', 'Full-Service Restaurants', 'Food'), ('445110', 'Supermarkets', 'Retail')",
);
const [{ id: shop }] = await db.query<{ id: number }>(
  `insert into business (source_id, name, status, in_parish, account_number, street, zip, phone, industry_id)
   values (1, 'BLUE HERON CAFE', 'open', true, '1', '1 MAIN ST', '70802', '225-555-0100',
           (select id from industry where naics_code = '722511')) returning id`,
);
const [{ id: gone }] = await db.query<{ id: number }>(
  `insert into business (source_id, name, status, in_parish, account_number, merged_into_id)
   values (1, 'OLD NAME', 'open', true, '2', $1) returning id`,
  [shop],
);

const get = (path: string, cookie?: string) =>
  app.request(path, { headers: cookie ? { cookie } : {} });
function submit(
  path: string,
  fields: Record<string, string>,
  cookie = cam,
  origin = 'http://localhost',
) {
  return app.request(path, {
    method: 'POST',
    body: new URLSearchParams(fields),
    headers: { origin, cookie },
  });
}
const saved = () =>
  db.query<{ business_id: number | null; proposed: Record<string, unknown>; note: string | null }>(
    'select business_id, proposed, note from suggestion where account_id = $1 order by id',
    [camId],
  );
const same = { name: 'BLUE HERON CAFE', street: '1 MAIN ST', zip: '70802', phone: '225-555-0100' };

test('signed out, every route goes to sign-in; the wrong role gets a 403', async () => {
  for (const path of ['/suggest', '/suggest/new', `/suggest/new?business=${shop}`]) {
    const out = await get(path);
    assert.equal(out.status, 303, path);
    assert.equal(out.headers.get('location'), '/sign-in');
    assert.equal((await get(path, curator)).status, 403, path);
  }
  const out = await app.request('/suggest', {
    method: 'POST',
    body: new URLSearchParams({ name: 'X' }),
    headers: { origin: 'http://localhost' },
  });
  assert.equal(out.status, 303);
  assert.equal((await submit('/suggest', { name: 'X' }, curator)).status, 403);
  assert.deepEqual(await saved(), []);
});

test('a form posted from another website is refused', async () => {
  const res = await submit('/suggest', { name: 'Forged' }, cam, 'https://evil.example');
  assert.equal(res.status, 403);
  assert.deepEqual(await saved(), []);
});

test('a new business keeps only the boxes that have something in them', async () => {
  const res = await submit('/suggest', {
    name: '  Fresh Bakery ',
    street: '',
    zip: '70809',
    industry: '722511',
    home_based: 'yes',
    note: 'Opened last week.',
  });
  assert.equal(res.status, 303);
  assert.equal(res.headers.get('location'), '/suggest');
  assert.deepEqual(await saved(), [
    {
      business_id: null,
      proposed: { name: 'Fresh Bakery', zip: '70809', industry: '722511', home_based: true },
      note: 'Opened last week.',
    },
  ]);
});

test('control characters, like Escape, are dropped from a suggested name', async () => {
  const res = await submit('/suggest', { name: 'Odd\u001b[2J Name\0\u0007' }, other);
  assert.equal(res.status, 303);
  const [row] = await db.query<{ proposed: { name: string } }>(
    'select proposed from suggestion where account_id = $1',
    [otherId],
  );
  assert.equal(row.proposed.name, 'Odd[2J Name');
  await db.query('delete from suggestion where account_id = $1', [otherId]);
});

test('a fix keeps only the fields that changed, and "unknown" is a change from yes or no', async () => {
  await db.query('update business set home_based = true where id = $1', [shop]);
  const res = await submit('/suggest', {
    business: String(shop),
    ...same,
    phone: '225-555-0199',
    home_based: 'unknown',
    industry: '722511',
  });
  assert.equal(res.status, 303);
  const rows = await saved();
  assert.deepEqual(rows[1], {
    business_id: shop,
    proposed: { phone: '225-555-0199', home_based: null },
    note: null,
  });
  await db.query('update business set home_based = null where id = $1', [shop]);
});

test('a fix with no change is refused, and nothing is saved', async () => {
  const before = (await saved()).length;
  const res = await submit('/suggest', {
    business: String(shop),
    ...same,
    industry: '722511',
    home_based: 'unknown',
  });
  assert.equal(res.status, 422);
  assert.match(await res.text(), /You have not changed anything/);
  assert.equal((await saved()).length, before);
});

test('bad values are refused with the reason, and the form keeps what was typed', async () => {
  const before = (await saved()).length;
  const cases: [Record<string, string>, RegExp][] = [
    [{ name: 'X', zip: '7080' }, /ZIP must be 5 digits/],
    [{ name: 'X', website: 'ftp://example.com' }, /must start with http/],
    [{ name: 'X', industry: '000000' }, /not in our list/],
    [{ name: '   ' }, /Name cannot be empty/],
    [{ name: 'X'.repeat(301) }, /300 characters or fewer/],
    [{ name: 'X', note: 'n'.repeat(2001) }, /2000 characters or fewer/],
  ];
  for (const [fields, message] of cases) {
    const res = await submit('/suggest', fields);
    assert.equal(res.status, 422, JSON.stringify(fields).slice(0, 40));
    const html = await res.text();
    assert.match(html, message);
    assert.match(html, /<form method="post" action="\/suggest">/);
  }
  assert.equal((await saved()).length, before);
  const typed = await (await submit('/suggest', { name: 'Typed Name', zip: 'abc' })).text();
  assert.match(typed, /value="Typed Name"/);
});

test('a website with a safe address is accepted', async () => {
  const res = await submit('/suggest', { name: 'With Site', website: 'https://example.com/a' });
  assert.equal(res.status, 303);
});

test('the fix form is filled with the business, and a missing or merged business is a 404', async () => {
  const html = await (await get(`/suggest/new?business=${shop}`, cam)).text();
  assert.match(html, /value="BLUE HERON CAFE"/);
  assert.match(html, /value="225-555-0100"/);
  assert.match(html, /<option value="722511" selected="">/);
  assert.match(html, new RegExp(`name="business" value="${shop}"`));
  const blank = await (await get('/suggest/new', cam)).text();
  assert.doesNotMatch(blank, /name="business"/);

  for (const bad of [String(gone), '999999', 'abc', '99999999999']) {
    assert.equal((await get(`/suggest/new?business=${bad}`, cam)).status, 404, bad);
  }
  const post = await submit('/suggest', { business: String(gone), name: 'NEW NAME' });
  assert.equal(post.status, 404);
  assert.equal((await submit('/suggest', { business: '999999', name: 'N' })).status, 404);
});

test('the list shows your own suggestions, newest first, with their decision', async () => {
  await db.query(
    `update suggestion set status = 'approved', decided_by_id = $1, decided_at = '2026-11-20 12:00'
     where proposed ->> 'name' = 'Fresh Bakery'`,
    [Number(curator.split('=')[1])],
  );
  await submit('/suggest', { name: 'Not Cam', zip: '70801' }, other);
  const html = await (await get('/suggest', cam)).text();
  assert.doesNotMatch(html, /Not Cam/);
  assert.match(html, /New business/);
  assert.match(html, new RegExp(`<a href="/businesses/${shop}">BLUE HERON CAFE</a>`));
  assert.match(html, /Phone: 225-555-0199/);
  assert.match(html, /Home-based: Unknown/);
  assert.match(html, /Industry: 722511 Full-Service Restaurants/);
  assert.match(html, /<td>approved<\/td>\s*<td>2026-11-20<\/td>/);
  assert.match(html, /<td>pending<\/td>/);
  assert.match(html, /href="\/suggest\/new">Suggest a new business/);
  // Newest first: the last suggestion made comes before the first.
  assert.ok(html.indexOf('With Site') < html.indexOf('Fresh Bakery'));
  const theirs = await (await get('/suggest', other)).text();
  assert.match(theirs, /Name: Not Cam/);
  assert.doesNotMatch(theirs, /Fresh Bakery/);
});

test('a long list shows 50 a page', async () => {
  await db.query(
    `insert into suggestion (account_id, proposed) select $1, jsonb_build_object('name', 'Bulk ' || n) from generate_series(1, 60) n`,
    [otherId],
  );
  const first = await (await get('/suggest', other)).text();
  assert.match(first, /href="\?page=2">Next/);
  const second = await (await get('/suggest?page=2', other)).text();
  assert.match(second, /Name: Not Cam/);
  assert.doesNotMatch(second, />Next</);
});

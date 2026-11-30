import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { createApp } from '../src/app.tsx';
import { freshDb, signInAs } from './helpers.ts';

const db = await freshDb();
const app = createApp(db);
after(() => db.close());

const boss = await signInAs(db, 'curator');
const bossId = Number(boss.split('=')[1]);
const cam = await signInAs(db, 'contributor');
const camId = Number(cam.split('=')[1]);
const owner = await signInAs(db, 'owner');
const ownerId = Number(owner.split('=')[1]);

await db.exec(
  "insert into industry (naics_code, name, group_name) values ('722511', 'Full-Service Restaurants', 'Food'), ('445110', 'Supermarkets', 'Retail')",
);
let accounts = 0;
async function add(name: string, fields: Record<string, unknown> = {}): Promise<number> {
  const row = {
    source_id: 1,
    status: 'open',
    in_parish: true,
    account_number: String(++accounts),
    ...fields,
    name,
  };
  const names = Object.keys(row);
  const [{ id }] = await db.query<{ id: number }>(
    `insert into business (${names.join(', ')}) values (${names.map((_, i) => `$${i + 1}`).join(', ')}) returning id`,
    Object.values(row),
  );
  return id;
}
const get = (path: string, cookie = boss) => app.request(path, { headers: { cookie } });
function post(
  path: string,
  fields: Record<string, string> = {},
  cookie = boss,
  origin = 'http://localhost',
) {
  return app.request(path, {
    method: 'POST',
    body: new URLSearchParams(fields),
    headers: { origin, cookie },
  });
}
async function suggest(proposed: object, businessId: number | null) {
  const [{ id }] = await db.query<{ id: number }>(
    'insert into suggestion (account_id, business_id, proposed) values ($1, $2, $3) returning id',
    [camId, businessId, JSON.stringify(proposed)],
  );
  return id;
}
async function claim(businessId: number) {
  const [{ id }] = await db.query<{ id: number }>(
    "insert into claim (account_id, business_id, evidence) values ($1, $2, 'I pay the rent. Call 225-555-0111.') returning id",
    [ownerId, businessId],
  );
  return id;
}
const row = async (sql: string, params: unknown[] = []) => (await db.query<any>(sql, params))[0];
const today = () => new Date().toLocaleDateString('en-CA');

const cafe = await add('BLUE HERON CAFE', {
  street: '1 MAIN ST',
  city: 'BATON ROUGE',
  zip: '70802',
  phone: '225-555-0100',
  website: 'https://blueheron.example',
  legal_name: 'BLUE HERON LLC',
  industry_id: (await row("select id from industry where naics_code = '722511'")).id,
  home_based: false,
});
const other = await add('OTHER SHOP');

test('signed out goes to sign-in, the wrong role gets a 403, a forged post gets a 403', async () => {
  const pending = await suggest({ phone: '1' }, cafe);
  const pendingClaim = await claim(other);
  const gets = [
    '/curator',
    '/curator/duplicates',
    '/curator/odd-dates',
    `/curator/businesses/${cafe}`,
  ];

  const posts = [
    `/curator/suggestions/${pending}/approve`,
    `/curator/suggestions/${pending}/reject`,
    `/curator/claims/${pendingClaim}/approve`,
    `/curator/claims/${pendingClaim}/reject`,
    `/curator/businesses/${cafe}`,
    `/curator/businesses/${cafe}/close`,
    `/curator/businesses/${cafe}/reopen`,
    `/curator/businesses/${cafe}/merge`,
  ];
  for (const path of gets) {
    const out = await app.request(path);
    assert.equal(out.status, 303, path);
    assert.equal(out.headers.get('location'), '/sign-in');
    assert.equal((await get(path, cam)).status, 403, path);
  }
  for (const path of posts) {
    const out = await app.request(path, {
      method: 'POST',
      body: new URLSearchParams({ name: 'X' }),
      headers: { origin: 'http://localhost' },
    });
    assert.equal(out.status, 303, path);
    assert.equal(out.headers.get('location'), '/sign-in');
    assert.equal((await post(path, {}, cam)).status, 403, path);
    assert.equal((await post(path, {}, boss, 'https://evil.example')).status, 403, path);
  }
  // Nothing above did anything.
  assert.equal(
    (await row('select status from suggestion where id = $1', [pending])).status,
    'pending',
  );
  assert.equal(
    (await row('select status from claim where id = $1', [pendingClaim])).status,
    'pending',
  );
  assert.equal((await row('select edited_at from business where id = $1', [cafe])).edited_at, null);
  await db.exec('delete from suggestion; delete from claim');
});

test('ids that do not exist are a 404', async () => {
  for (const path of [
    '/curator/businesses/999999',
    '/curator/businesses/99999999999',
    '/curator/businesses/abc',
  ]) {
    assert.equal((await get(path)).status, 404, path);
  }
  for (const path of [
    '/curator/suggestions/999999/approve',
    '/curator/suggestions/999999/reject',
    '/curator/claims/999999/approve',
    '/curator/claims/999999/reject',
    '/curator/businesses/999999',
    '/curator/businesses/999999/close',
    '/curator/businesses/999999/reopen',
    '/curator/businesses/999999/merge',
    '/curator/suggestions/99999999999/approve',
  ]) {
    assert.equal(
      (await post(path, { into: String(cafe), closed_on: '2026-01-01' })).status,
      404,
      path,
    );
  }
});

test('the desk shows each pending suggestion as current value then proposed value, and each claim', async () => {
  const fix = await suggest({ phone: '225-555-0199', industry: '445110', home_based: null }, cafe);
  await suggest({ name: 'Fresh Bakery', zip: '70809' }, null);
  const decided = await suggest({ phone: 'DECIDED' }, cafe);
  await db.query(
    "update suggestion set status = 'rejected', decided_by_id = $1, decided_at = now() where id = $2",
    [bossId, decided],
  );
  await claim(other);
  const html = await (await get('/curator')).text();
  assert.match(html, /Phone: 225-555-0100 → 225-555-0199/);
  assert.match(html, /Industry: 722511 Full-Service Restaurants → 445110 Supermarkets/);
  assert.match(html, /Home-based: No → Unknown/);
  assert.match(html, /<h3>New business<\/h3>/);
  assert.match(html, /Name: Fresh Bakery/);
  assert.match(html, /From Test contributor\./);
  assert.doesNotMatch(html, /DECIDED/);
  assert.doesNotMatch(html, /Street:/, 'only the proposed fields are listed');
  assert.match(html, new RegExp(`action="/curator/suggestions/${fix}/approve"`));
  assert.match(html, new RegExp(`action="/curator/suggestions/${fix}/reject"`));
  assert.match(html, /Claimed by Test owner \(owner@test.example\)/);
  assert.match(html, /I pay the rent/);
  assert.match(html, /<a href="\/businesses\/\d+">OTHER SHOP<\/a>/);
  assert.match(html, /<a href="\/curator\/duplicates">Possible duplicates: 0<\/a>/);
  await db.exec('delete from suggestion; delete from claim');
});

test('approve applies exactly the proposed fields, marks the business edited, and records who decided', async () => {
  const before = await row('select * from business where id = $1', [cafe]);
  const id = await suggest({ phone: '225-555-0199', industry: '445110', home_based: null }, cafe);
  const res = await post(`/curator/suggestions/${id}/approve`);
  assert.equal(res.status, 303);
  assert.equal(res.headers.get('location'), '/curator');

  const after = await row('select * from business where id = $1', [cafe]);
  assert.equal(after.phone, '225-555-0199');
  assert.equal(after.home_based, null);
  assert.equal(
    after.industry_id,
    (await row("select id from industry where naics_code = '445110'")).id,
  );
  assert.ok(after.edited_at);
  // Every other column is exactly as it was.
  const same = (r: Record<string, unknown>) => {
    const { phone, home_based, industry_id, edited_at, ...rest } = r;
    return rest;
  };
  assert.deepEqual(same(after), same(before));

  const done = await row('select * from suggestion where id = $1', [id]);
  assert.equal(done.status, 'approved');
  assert.equal(done.decided_by_id, bossId);
  assert.ok(done.decided_at);
});

test('a suggestion cannot be decided twice, and the second try changes nothing', async () => {
  const id = await suggest({ phone: '225-555-0001' }, cafe);
  assert.equal((await post(`/curator/suggestions/${id}/approve`)).status, 303);
  await db.query("update business set phone = 'KEPT' where id = $1", [cafe]);
  for (const verb of ['approve', 'reject']) {
    const res = await post(`/curator/suggestions/${id}/${verb}`);
    assert.equal(res.status, 409, verb);
    assert.match(await res.text(), /already decided \(approved\)/);
  }
  assert.equal((await row('select phone from business where id = $1', [cafe])).phone, 'KEPT');
  assert.equal((await row('select status from suggestion where id = $1', [id])).status, 'approved');
});

test('reject changes nothing in the business', async () => {
  const id = await suggest({ phone: 'REJECTED' }, cafe);
  const before = await row('select * from business where id = $1', [cafe]);
  assert.equal((await post(`/curator/suggestions/${id}/reject`)).status, 303);
  assert.deepEqual(await row('select * from business where id = $1', [cafe]), before);
  const done = await row('select * from suggestion where id = $1', [id]);
  assert.deepEqual([done.status, done.decided_by_id], ['rejected', bossId]);
  assert.equal((await post(`/curator/suggestions/${id}/approve`)).status, 409);
});

test('a suggestion for a business that was merged cannot be approved, and stays pending', async () => {
  const gone = await add('GONE SHOP');
  const id = await suggest({ phone: 'NO' }, gone);
  await db.query('update business set merged_into_id = $1 where id = $2', [other, gone]);
  const res = await post(`/curator/suggestions/${id}/approve`);
  assert.equal(res.status, 409);
  assert.match(await res.text(), /has been merged/);
  assert.equal((await row('select status from suggestion where id = $1', [id])).status, 'pending');
  assert.equal((await row('select phone from business where id = $1', [gone])).phone, null);
  assert.equal((await post(`/curator/suggestions/${id}/reject`)).status, 303);
});

test('an approved new business is open, in the parish, edited, from the contributors source, and found by the search', async () => {
  const id = await suggest(
    { name: 'Zebra Crossing Bakery', zip: '70809', industry: '722511', home_based: true },
    null,
  );
  assert.equal((await post(`/curator/suggestions/${id}/approve`)).status, 303);
  const made = await row(
    `select b.*, s.name as source, i.naics_code from business b
     join source s on s.id = b.source_id left join industry i on i.id = b.industry_id
     where b.name = 'Zebra Crossing Bakery'`,
  );
  assert.equal(made.status, 'open');
  assert.equal(made.in_parish, true);
  assert.equal(made.zip, '70809');
  assert.equal(made.naics_code, '722511');
  assert.equal(made.home_based, true);
  assert.equal(made.source, 'Biz-Radar contributors');
  assert.ok(made.edited_at);
  assert.equal(made.account_number, null);
  const found = await (await app.request('/businesses?q=zebra')).text();
  assert.match(found, new RegExp(`<a href="/businesses/${made.id}">Zebra Crossing Bakery</a>`));
});

test('the contributors source is made again when it was deleted', async () => {
  const sources = await db.query<{ id: number }>(
    "select id from source where name = 'Biz-Radar contributors'",
  );
  await db.query('update business set source_id = 1 where source_id = $1', [sources[0].id]);
  await db.query('delete from source where id = $1', [sources[0].id]);
  const id = await suggest({ name: 'Second Bakery' }, null);
  assert.equal((await post(`/curator/suggestions/${id}/approve`)).status, 303);
  const made = await row(
    "select s.name from business b join source s on s.id = b.source_id where b.name = 'Second Bakery'",
  );
  assert.equal(made.name, 'Biz-Radar contributors');
});

test('a claim is approved or rejected once; a rejected claim frees the business', async () => {
  const mine = await add('CLAIMED SHOP');
  const first = await claim(mine);
  const res = await post(`/curator/claims/${first}/approve`);
  assert.equal(res.status, 303);
  const done = await row('select * from claim where id = $1', [first]);
  assert.deepEqual([done.status, done.decided_by_id], ['approved', bossId]);
  assert.ok(done.decided_at);
  for (const verb of ['approve', 'reject']) {
    const again = await post(`/curator/claims/${first}/${verb}`);
    assert.equal(again.status, 409, verb);
  }
  assert.equal((await row('select status from claim where id = $1', [first])).status, 'approved');

  const shop = await add('SECOND SHOP');
  const second = await claim(shop);
  assert.equal((await post(`/curator/claims/${second}/reject`)).status, 303);
  assert.equal((await row('select status from claim where id = $1', [second])).status, 'rejected');
  assert.equal((await post(`/curator/claims/${second}/approve`)).status, 409);
  // Another owner may now claim the same business.
  assert.ok(await claim(shop));
});

test('the edit page shows every field, and saving changes only what changed', async () => {
  const html = await (await get(`/curator/businesses/${cafe}`)).text();
  for (const name of [
    'name',
    'legal_name',
    'street',
    'city',
    'zip',
    'phone',
    'website',
    'industry',
    'home_based',
  ]) {
    assert.match(html, new RegExp(`name="${name}"`), name);
  }
  assert.match(html, /Closed on/);
  assert.match(html, new RegExp(`value="${today()}"`));
  assert.match(html, /Merge this business into/);

  const fresh = await add('PLAIN SHOP', { phone: '1', zip: '70801' });
  const form = {
    name: 'PLAIN SHOP',
    phone: '1',
    zip: '70801',
    industry: '',
    home_based: 'unknown',
  };
  // Saving nothing new does not count as an edit.
  assert.equal((await post(`/curator/businesses/${fresh}`, form)).status, 303);
  assert.equal(
    (await row('select edited_at from business where id = $1', [fresh])).edited_at,
    null,
  );

  const res = await post(`/curator/businesses/${fresh}`, {
    ...form,
    name: 'PLAIN SHOP TWO',
    website: 'https://plain.example',
    home_based: 'yes',
    industry: '445110',
  });
  assert.equal(res.status, 303);
  assert.equal(res.headers.get('location'), `/businesses/${fresh}`);
  const after = await row(
    'select b.*, i.naics_code from business b left join industry i on i.id = b.industry_id where b.id = $1',
    [fresh],
  );
  assert.deepEqual(
    [after.name, after.website, after.home_based, after.naics_code, after.phone, after.zip],
    ['PLAIN SHOP TWO', 'https://plain.example', true, '445110', '1', '70801'],
  );
  assert.ok(after.edited_at);
});

test('a bad edit is refused with the reason and the form keeps what was typed', async () => {
  const before = await row('select * from business where id = $1', [other]);
  const form = { name: 'OTHER SHOP', industry: '', home_based: 'unknown' };
  const cases: [Record<string, string>, RegExp][] = [
    [{ zip: '123' }, /ZIP must be 5 digits/],
    [{ website: 'javascript:alert(1)' }, /must start with http/],
    [{ industry: '999999' }, /not in our list/],
    [{ name: '' }, /Name cannot be empty/],
  ];
  for (const [change, message] of cases) {
    const res = await post(`/curator/businesses/${other}`, { ...form, ...change });
    assert.equal(res.status, 422);
    const html = await res.text();
    assert.match(html, message);
    assert.match(html, /<form method="post" action="\/curator\/businesses\/\d+">/);
  }
  assert.deepEqual(await row('select * from business where id = $1', [other]), before);
});

test('closing writes a status change by this curator; closing again is refused; reopening writes another', async () => {
  const shop = await add('CLOSING SHOP');
  const bad = await post(`/curator/businesses/${shop}/close`, { closed_on: '2026-02-30' });
  assert.equal(bad.status, 422);
  assert.equal((await post(`/curator/businesses/${shop}/close`, { closed_on: '' })).status, 422);
  for (const closed_on of ['2026-13-01', '2026-00-10', '0000-01-01']) {
    assert.equal((await post(`/curator/businesses/${shop}/close`, { closed_on })).status, 422);
  }
  const future = await post(`/curator/businesses/${shop}/close`, { closed_on: '9999-12-31' });
  assert.equal(future.status, 422);
  assert.match(await future.text(), /no later than today/);
  assert.equal((await row('select status from business where id = $1', [shop])).status, 'open');

  const res = await post(`/curator/businesses/${shop}/close`, { closed_on: '2026-10-31' });
  assert.equal(res.status, 303);
  const closed = await row('select status, closed_on, edited_at from business where id = $1', [
    shop,
  ]);
  assert.deepEqual([closed.status, closed.closed_on], ['closed', '2026-10-31']);
  assert.ok(closed.edited_at);
  const changes = await db.query<any>(
    'select status, changed_on, account_id from status_change where business_id = $1',
    [shop],
  );
  assert.deepEqual(changes, [{ status: 'closed', changed_on: '2026-10-31', account_id: bossId }]);
  assert.equal(
    (await post(`/curator/businesses/${shop}/close`, { closed_on: '2026-11-01' })).status,
    409,
  );

  const page = await (await get(`/curator/businesses/${shop}`)).text();
  assert.match(page, /Closed on 2026-10-31/);
  assert.match(page, /Reopen business/);
  assert.doesNotMatch(page, /Close business/);

  assert.equal((await post(`/curator/businesses/${shop}/reopen`)).status, 303);
  const open = await row('select status, closed_on from business where id = $1', [shop]);
  assert.deepEqual([open.status, open.closed_on], ['open', null]);
  const both = await db.query<any>(
    'select status, changed_on, account_id from status_change where business_id = $1 order by id',
    [shop],
  );
  assert.deepEqual(
    both.map((r) => [r.status, r.account_id]),
    [
      ['closed', bossId],
      ['open', bossId],
    ],
  );
  assert.equal(both[1].changed_on, today());
  assert.equal((await post(`/curator/businesses/${shop}/reopen`)).status, 409);
});

test('every merge refusal, then a merge that works', async () => {
  const a = await add('MERGE A');
  const b = await add('MERGE B');
  const c = await add('MERGE C');
  const merge = (id: number, into: string) => post(`/curator/businesses/${id}/merge`, { into });
  const refused = async (res: Response, status: number, message: RegExp) => {
    assert.equal(res.status, status);
    assert.match(await res.text(), message);
  };
  await refused(await merge(a, String(a)), 422, /into itself/);
  await refused(await merge(a, ''), 422, /Enter the id/);
  await refused(await merge(a, 'abc'), 422, /Enter the id/);
  await refused(await merge(a, '999999'), 422, /no business with id 999999/);
  assert.equal((await merge(999999, String(a))).status, 404);
  assert.equal(
    (await row('select merged_into_id from business where id = $1', [a])).merged_into_id,
    null,
  );

  const res = await merge(a, String(b));
  assert.equal(res.status, 303);
  assert.equal(res.headers.get('location'), `/businesses/${b}`);
  const merged = await row('select merged_into_id, edited_at from business where id = $1', [a]);
  assert.equal(merged.merged_into_id, b);
  assert.ok(merged.edited_at);

  await refused(await merge(a, String(c)), 409, /already been merged/);
  await refused(await merge(c, String(a)), 422, /itself been merged/);
  // Merging b into c moves a along with it, so a points straight at c.
  assert.equal((await merge(b, String(c))).status, 303);
  const after = await row('select merged_into_id from business where id = $1', [b]);
  assert.equal(after.merged_into_id, c);
  const moved = await row('select merged_into_id from business where id = $1', [a]);
  assert.equal(moved.merged_into_id, c);

  // A merged business has no edit page, and cannot be changed.
  assert.equal((await get(`/curator/businesses/${a}`)).status, 404);
  assert.equal((await post(`/curator/businesses/${a}`, { name: 'X' })).status, 404);
  assert.equal(
    (await post(`/curator/businesses/${a}/close`, { closed_on: '2026-01-01' })).status,
    409,
  );
});

test('the duplicates page lists a pair, shows both sides, and a merge removes it', async () => {
  const left = await add('DUP SHOP', {
    address_id: '900',
    street: '9 OAK ST',
    phone: '225-555-0900',
  });
  const right = await add('DUP SHOP TWO', { address_id: '900', street: '9 OAK STREET' });
  // The duplicates view reads pairs that an import saves, so this test saves them itself.
  await db.exec('select refresh_duplicate_pairs()');
  const html = await (await get('/curator/duplicates')).text();
  assert.match(html, /same address id \(0\.\d\d\)/);
  assert.match(html, new RegExp(`<a href="/businesses/${left}">DUP SHOP</a>`));
  assert.match(html, new RegExp(`<a href="/businesses/${right}">DUP SHOP TWO</a>`));
  assert.match(html, /9 OAK ST/);
  assert.match(html, /225-555-0900/);
  assert.match(html, /Businesses Registered with EBR Parish/);
  assert.match(
    html,
    new RegExp(
      `action="/curator/businesses/${right}/merge"[^]*?name="into" value="${left}"[^]*?Keep left`,
    ),
  );
  assert.match(
    html,
    new RegExp(
      `action="/curator/businesses/${left}/merge"[^]*?name="into" value="${right}"[^]*?Keep right`,
    ),
  );
  assert.match(await (await get('/curator')).text(), /Possible duplicates: 1</);

  // Keep left: the right one is merged into the left one.
  const res = await post(`/curator/businesses/${right}/merge`, {
    into: String(left),
    from: 'duplicates',
  });
  assert.equal(res.status, 303);
  assert.equal(res.headers.get('location'), '/curator/duplicates');
  assert.equal(
    (await row('select merged_into_id from business where id = $1', [right])).merged_into_id,
    left,
  );
  const after = await (await get('/curator/duplicates')).text();
  assert.doesNotMatch(after, /DUP SHOP/);
  assert.match(after, /No duplicates found/);
});

test('the duplicates page shows 50 pairs a page, best score first', async () => {
  await db.query(
    `insert into business (source_id, name, status, in_parish, account_number, address_id)
     select 1, 'PAIR ' || n || ' ' || side, 'open', true, '9' || lpad(n::text, 3, '0') || (case side when 'A' then 1 else 2 end), 'pair' || n
     from generate_series(1, 51) n, unnest(array['A', 'B']) side`,
  );
  await db.exec('select refresh_duplicate_pairs()');
  const first = await (await get('/curator/duplicates')).text();
  assert.equal(first.match(/<article>/g)?.length, 50);
  assert.match(first, /href="\?page=2">Next/);
  const second = await (await get('/curator/duplicates?page=2')).text();
  assert.equal(second.match(/<article>/g)?.length, 1);
  assert.doesNotMatch(second, />Next</);
});
test('unusual dates lists suspicious dates and excludes valid or merged businesses', async () => {
  const future = await add('FUTURE OPENING', {
    opened_on: '9999-12-31',
  });

  await add('FUTURE CLOSING', {
    status: 'closed',
    closed_on: '9999-12-31',
  });

  await add('INVALID DATE ORDER', {
    status: 'closed',
    opened_on: '2020-01-01',
    closed_on: '2019-01-01',
  });

  await add('VALID DATES', {
    opened_on: '2020-01-01',
  });

  await add('MISSING DATES');

  await add('MERGED BUSINESS', {
    opened_on: '9999-12-31',
    merged_into_id: future,
  });

  const res = await get('/curator/odd-dates');
  assert.equal(res.status, 200);

  const html = await res.text();

  for (const issue of ['Future opening date', 'Future closing date', 'Closed before opening']) {
    assert.ok(html.includes(issue));
  }

  assert.match(html, new RegExp(`/curator/businesses/${future}"`));
  assert.doesNotMatch(html, /VALID DATES|MISSING DATES|MERGED BUSINESS/);
  assert.match(await (await get('/curator')).text(), /href="\/curator\/odd-dates"/);
});

test('curator can correct unusual dates', async () => {
  const shop = await add('DATE CORRECTION SHOP', {
    opened_on: '9999-12-31',
  });
  const path = `/curator/businesses/${shop}/dates`;

  for (const opened_on of ['2026-02-30', '9999-12-31']) {
    assert.equal((await post(path, { opened_on })).status, 422);
  }
  // An open business has no closing date, and a closing date never comes before the opening.
  assert.equal(
    (await post(path, { opened_on: '2020-01-01', closed_on: '2021-01-01' })).status,
    422,
  );
  const closed = await add('CLOSED SHOP', {
    status: 'closed',
    opened_on: '2020-01-01',
    closed_on: '2021-01-01',
  });
  const backwards = { opened_on: '2020-01-01', closed_on: '2019-01-01' };
  assert.equal((await post(`/curator/businesses/${closed}/dates`, backwards)).status, 422);

  const res = await post(path, { opened_on: '2020-01-01' });
  assert.equal(res.status, 303);
  assert.equal(res.headers.get('location'), '/curator/odd-dates');

  const saved = await row('select opened_on, edited_at from business where id = $1', [shop]);

  assert.equal(saved.opened_on, '2020-01-01');
  assert.ok(saved.edited_at);
  assert.doesNotMatch(await (await get('/curator/odd-dates')).text(), /DATE CORRECTION SHOP/);
});

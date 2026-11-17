import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { createApp } from '../src/app.tsx';
import { asUser, type Db } from '../src/db.ts';
import { newApiKey } from '../src/keys.ts';
import { freshDb, signInAs } from './helpers.ts';

const db = await freshDb();
const app = createApp(db);
after(() => db.close());

// The Old State Capitol. A degree of latitude is about 69 miles, so 0.0145 degrees is about a mile.
const capitol = { latitude: 30.4467, longitude: -91.189 };
const mile = 0.0145;
const north = (miles: number) => ({ ...capitol, latitude: capitol.latitude + miles * mile });

async function add(name: string, fields: Record<string, unknown> = {}): Promise<number> {
  const row = { source_id: 1, status: 'open', in_parish: true, address_id: name, ...fields, name };
  const names = Object.keys(row);
  const [{ id }] = await db.query<{ id: number }>(
    `insert into business (${names.join(', ')}) values (${names.map((_, i) => `$${i + 1}`).join(', ')}) returning id`,
    Object.values(row),
  );
  return id;
}

const [{ id: industry }] = await db.query<{ id: number }>(
  "insert into industry (naics_code, name, group_name) values ('722511', 'Restaurants', 'Food') returning id",
);
const [{ id: otherIndustry }] = await db.query<{ id: number }>(
  "insert into industry (naics_code, name, group_name) values ('811111', 'Car repair', 'Repair') returning id",
);
const centre = await add('OLD STATE CAPITOL GIFT SHOP', { ...north(0), street: '100 NORTH BLVD' });
const cafe = await add('CAFE NERO', {
  ...north(0.25),
  zip: '70802',
  street: '2 MAIN ST',
  industry_id: industry,
  legal_name: 'NERO LLC',
  opened_on: '2020-02-03',
  home_based: false,
  phone: '225-555-0100',
});
const farCafe = await add('FAR CAFE', { ...north(1.5), zip: '70802', industry_id: industry });
const garage = await add('JOES GARAGE', { zip: '70809', industry_id: otherIndustry });
const chicago = await add('CHICAGO CAFE', { ...north(0.05), in_parish: false, zip: '60601' });
const merged = await add('CAFE NERO TWIN', { zip: '70802', merged_into_id: cafe });
const nowhere = await add('NO POINT AT ALL');

const developer = await signInAs(db, 'developer');
const [{ id: developerId }] = await db.query<{ id: number }>(
  "select id from account where role = 'developer'",
);

/** A new key for the developer, made as their own screen makes it. */
async function makeKey(name: string, database: Db = db) {
  const made = newApiKey();
  const [row] = await asUser(database, developerId, (tx) =>
    tx.query<{ id: number }>(
      'insert into api_key (account_id, name, key_hash, key_prefix) values ($1, $2, $3, $4) returning id',
      [developerId, name, made.hash, made.prefix],
    ),
  );
  return { ...made, id: row.id };
}
const good = await makeKey('good');
const revoked = await makeKey('revoked');
await db.query('update api_key set revoked_at = now() where id = $1', [revoked.id]);

const get = (path: string, key = good.key, application = app) =>
  application.request(path, { headers: { authorization: `Bearer ${key}` } });
type Json = Record<string, any>;
const json = async (path: string, key = good.key): Promise<{ status: number; body: Json }> => {
  const res = await get(path, key);
  assert.match(res.headers.get('content-type') ?? '', /^application\/json/);
  return { status: res.status, body: (await res.json()) as Json };
};
const names = async (path: string) =>
  (await json(path)).body.results.map((r: { name: string }) => r.name);
const requestCount = async () =>
  (await db.query<{ n: number }>('select count(*) as n from api_request'))[0].n;

const routes = ['/api', '/api/businesses', `/api/businesses/${cafe}`, '/api/nothing-here'];

test('every route refuses a call with no key, an unknown key, a revoked key or a badly made header', async () => {
  const before = await requestCount();
  for (const path of routes) {
    const none = await app.request(path);
    assert.equal(none.status, 401, `${path} with no key`);
    assert.match(((await none.json()) as Json).error, /Authorization/);

    // A signed-in cookie is not a key.
    const cookie = await app.request(path, { headers: { cookie: developer } });
    assert.equal(cookie.status, 401, `${path} with only a cookie`);

    const unknown = await json(path, 'br_00000000000000000000000000000000');
    assert.equal(unknown.status, 401, `${path} with an unknown key`);
    assert.match(unknown.body.error, /not one we know/);

    const gone = await json(path, revoked.key);
    assert.equal(gone.status, 401, `${path} with a revoked key`);
    assert.match(gone.body.error, /revoked/);

    for (const header of ['Basic abc', 'Bearer', `Bearer ${good.key} extra`, good.key]) {
      const res = await app.request(path, { headers: { authorization: header } });
      assert.equal(res.status, 401, `${path} with "${header}"`);
    }
  }
  assert.equal(await requestCount(), before, 'a call with no working key leaves no row');
});

test('a good key gets the list of endpoints, and an unknown address is a JSON 404', async () => {
  const list = await json('/api');
  assert.equal(list.status, 200);
  const paths = list.body.endpoints.map((e: { path: string }) => e.path);
  assert.deepEqual(paths, ['/api/businesses', '/api/businesses/{id}']);
  for (const name of ['q', 'industry', 'zip', 'outside', 'near', 'miles', 'page']) {
    assert.ok(name in list.body.endpoints[0].parameters, `${name} is listed`);
  }
  for (const path of ['/api/nothing-here', '/api/businesses/abc', '/api/businesses/99999999999']) {
    const res = await json(path);
    assert.equal(res.status, 404, path);
    assert.ok(res.body.error);
  }
});

test('with no parameters the search lists the parish, merged and outside businesses left out', async () => {
  const { status, body } = await json('/api/businesses');
  assert.equal(status, 200);
  assert.equal(body.page, 1);
  assert.equal(body.next, null);
  assert.deepEqual(
    body.results.map((r: { id: number }) => r.id).sort(),
    [centre, cafe, farCafe, garage, nowhere].sort(),
  );
  const row = body.results.find((r: { id: number }) => r.id === cafe);
  assert.equal(row.industry, 'Restaurants');
  assert.equal(row.zip, '70802');
  assert.equal(row.miles, undefined, 'miles only comes with near');
});

test('q finds a name, in any case, and a % is a plain character', async () => {
  assert.deepEqual(await names('/api/businesses?q=cafe'), ['CAFE NERO', 'FAR CAFE']);
  assert.deepEqual(await names('/api/businesses?q=NERO'), ['CAFE NERO']);
  assert.deepEqual(await names('/api/businesses?q=%25'), []);
  assert.equal((await names('/api/businesses?q=')).length, 5, 'an empty q is no filter');
});

test('industry, zip and outside narrow the search', async () => {
  assert.deepEqual(await names(`/api/businesses?industry=${industry}`), ['CAFE NERO', 'FAR CAFE']);
  assert.deepEqual(await names(`/api/businesses?industry=${otherIndustry}`), ['JOES GARAGE']);
  assert.deepEqual(await names('/api/businesses?zip=7080'), [
    'CAFE NERO',
    'FAR CAFE',
    'JOES GARAGE',
  ]);
  assert.deepEqual(await names('/api/businesses?zip=70809'), ['JOES GARAGE']);
  assert.deepEqual(await names('/api/businesses?zip=60601'), []);
  assert.deepEqual(await names('/api/businesses?zip=60601&outside=true'), ['CHICAGO CAFE']);
  assert.deepEqual(await names('/api/businesses?q=cafe&outside=false'), ['CAFE NERO', 'FAR CAFE']);
  assert.deepEqual(await names('/api/businesses?q=cafe&outside=true'), [
    'CAFE NERO',
    'CHICAGO CAFE',
    'FAR CAFE',
  ]);
});

test('near with miles gives the nearest first, each with its distance', async () => {
  const { body } = await json(`/api/businesses?near=${centre}&miles=1`);
  assert.deepEqual(
    body.results.map((r: { name: string }) => r.name),
    ['OLD STATE CAPITOL GIFT SHOP', 'CAFE NERO'],
  );
  assert.ok(Math.abs(body.results[1].miles - 0.25) < 0.01);
  // Miles is 1 when left out, and may be a fraction.
  assert.equal((await names(`/api/businesses?near=${centre}`)).length, 2);
  assert.equal((await names(`/api/businesses?near=${centre}&miles=0.1`)).length, 1);
  assert.equal((await names(`/api/businesses?near=${centre}&miles=2`)).length, 3);
  // Outside businesses stay hidden unless asked for, near or not.
  assert.equal((await names(`/api/businesses?near=${centre}&miles=2&outside=true`)).length, 4);
  // A business with no point never matches.
  assert.ok(!(await names(`/api/businesses?near=${centre}&miles=25`)).includes('NO POINT AT ALL'));
});

test('a bad parameter is a 400 that names it', async () => {
  const cases: [string, string][] = [
    ['industry=abc', 'industry'],
    ['industry=-1', 'industry'],
    ['industry=12345678901', 'industry'],
    ['zip=abc', 'zip'],
    ['zip=708021', 'zip'],
    ['zip=70 8', 'zip'],
    ['outside=yes', 'outside'],
    ['outside=on', 'outside'],
    ['page=0', 'page'],
    ['page=abc', 'page'],
    ['page=1.5', 'page'],
    ['page=-2', 'page'],
    ['near=abc', 'near'],
    [`near=${nowhere}`, 'near'],
    ['near=999999', 'near'],
    ['near=99999999999', 'near'],
    [`near=${centre}&miles=abc`, 'miles'],
    [`near=${centre}&miles=0`, 'miles'],
    [`near=${centre}&miles=26`, 'miles'],
    [`near=${centre}&miles=-3`, 'miles'],
    [`near=${centre}&miles=1e1`, 'miles'],
    ['miles=2', 'miles'],
  ];
  for (const [query, name] of cases) {
    const { status, body } = await json(`/api/businesses?${query}`);
    assert.equal(status, 400, query);
    assert.match(body.error, new RegExp(`^${name} `), query);
    if (query === 'near=99999999999') assert.match(body.error, /1 to 9 digits/);
  }
});

test('the next link leads to the following page, until there is none', async () => {
  // 120 more businesses make three pages of 50.
  await db.query(
    `insert into business (source_id, name, status, in_parish, address_id, zip)
     select 1, 'PAGED ' || lpad(n::text, 3, '0'), 'open', true, 'paged ' || n, '70999' from generate_series(1, 120) n`,
  );
  const seen: string[] = [];
  let link: string | null = 'http://localhost/api/businesses?zip=70999';
  const pages: number[] = [];
  while (link) {
    const url: URL = new URL(link);
    const { status, body } = await json(url.pathname + url.search);
    assert.equal(status, 200);
    pages.push(body.page);
    seen.push(...body.results.map((r: { name: string }) => r.name));
    link = body.next;
  }
  assert.deepEqual(pages, [1, 2, 3]);
  assert.equal(seen.length, 120);
  assert.deepEqual(seen, [...seen].sort(), 'in name order, none twice');
  assert.equal(new Set(seen).size, 120);
  // The link keeps every other parameter.
  const first = await json('/api/businesses?zip=70999&q=paged');
  assert.equal(new URL(first.body.next).search, '?zip=70999&q=paged&page=2');
  // Past the end is an empty page, not an error.
  const past = await json('/api/businesses?zip=70999&page=9');
  assert.deepEqual([past.status, past.body.results, past.body.next], [200, [], null]);
});

test('one business comes with its industry and its source', async () => {
  const { status, body } = await json(`/api/businesses/${cafe}`);
  assert.equal(status, 200);
  assert.equal(body.id, cafe);
  assert.equal(body.name, 'CAFE NERO');
  assert.equal(body.legal_name, 'NERO LLC');
  assert.equal(body.opened_on, '2020-02-03');
  assert.equal(body.home_based, false);
  assert.equal(body.phone, '225-555-0100');
  assert.equal(body.in_parish, true);
  assert.equal(typeof body.latitude, 'number');
  assert.deepEqual(body.industry, {
    naics_code: '722511',
    name: 'Restaurants',
    group_name: 'Food',
  });
  assert.equal(body.merged_into, null);
  assert.deepEqual(Object.keys(body.source), ['name', 'homepage', 'attribution']);
  const [source] = await db.query<{ name: string; attribution: string }>(
    'select s.name, s.attribution from source s join business b on b.source_id = s.id where b.id = $1',
    [cafe],
  );
  assert.equal(body.source.name, source.name);
  assert.equal(body.source.attribution, source.attribution);
  assert.match(body.source.homepage, /^https?:\/\//);
});

test('a business with no industry has industry null, and a merged one says what it went into', async () => {
  const plain = await json(`/api/businesses/${centre}`);
  assert.equal(plain.body.industry, null);
  const twin = await json(`/api/businesses/${merged}`);
  assert.equal(twin.status, 200);
  assert.deepEqual(twin.body.merged_into, { id: cafe, name: 'CAFE NERO' });
  const outside = await json(`/api/businesses/${chicago}`);
  assert.equal(outside.body.in_parish, false);
});

test('a business that does not exist is a JSON 404', async () => {
  const { status, body } = await json('/api/businesses/999999');
  assert.equal(status, 404);
  assert.match(body.error, /no business/);
});

test('every call with a working key leaves one row with its path and its status', async () => {
  await db.query('delete from api_request');
  await get('/api');
  await get('/api/businesses?q=cafe&page=1');
  await get('/api/businesses?page=0');
  await get(`/api/businesses/${cafe}`);
  await get('/api/businesses/999999');
  await get('/api/nothing-here');
  await get('/api', revoked.key);
  const rows = await db.query<{ api_key_id: number; path: string; status: number }>(
    'select api_key_id, path, status from api_request order by id',
  );
  assert.deepEqual(rows, [
    { api_key_id: good.id, path: '/api', status: 200 },
    { api_key_id: good.id, path: '/api/businesses?q=cafe&page=1', status: 200 },
    { api_key_id: good.id, path: '/api/businesses?page=0', status: 400 },
    { api_key_id: good.id, path: `/api/businesses/${cafe}`, status: 200 },
    { api_key_id: good.id, path: '/api/businesses/999999', status: 404 },
    { api_key_id: good.id, path: '/api/nothing-here', status: 404 },
  ]);
});

test('a crash inside the API is a JSON 500 and is counted too', async () => {
  await db.query('delete from api_request');
  const broken: Db = {
    ...db,
    query: ((sql: string, params?: unknown[]) =>
      sql.includes('from business b')
        ? Promise.reject(new Error('the database fell over'))
        : db.query(sql, params)) as Db['query'],
  };
  const crashing = createApp(broken);
  const log = console.error;
  console.error = () => {};
  try {
    const res = await get('/api/businesses', good.key, crashing);
    assert.equal(res.status, 500);
    assert.match(res.headers.get('content-type') ?? '', /^application\/json/);
    const body = (await res.json()) as Json;
    assert.match(body.error, /went wrong/);
    assert.ok(!JSON.stringify(body).includes('fell over'), 'the reason stays in our log');
  } finally {
    console.error = log;
  }
  assert.deepEqual(await db.query('select path, status from api_request'), [
    { path: '/api/businesses', status: 500 },
  ]);
});

test('a key is never stored as it was given', async () => {
  const [stored] = await db.query<{ key_hash: string; key_prefix: string }>(
    'select key_hash, key_prefix from api_key where id = $1',
    [good.id],
  );
  assert.equal(stored.key_hash, good.hash);
  assert.notEqual(stored.key_hash, good.key);
  // No table anywhere holds the whole key, in any column.
  const tables = await db.query<{ name: string }>(
    "select quote_ident(table_name) as name from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE'",
  );
  for (const { name } of tables) {
    const [{ n }] = await db.query<{ n: number }>(
      `select count(*) as n from ${name} t where t::text like '%' || $1 || '%'`,
      [good.key],
    );
    assert.equal(n, 0, `${name} holds the key`);
  }
});

test('a post to the API from another website gets the API answer, and the website still refuses it', async () => {
  const before = await requestCount();
  const post = (path: string, headers: Record<string, string>) =>
    app.request(path, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', ...headers },
      body: 'a=b',
    });
  const noKey = await post('/api/businesses', { origin: 'http://evil.example' });
  assert.equal(noKey.status, 401);
  assert.match(noKey.headers.get('content-type') ?? '', /^application\/json/);

  const withKey = await post('/api/businesses', {
    origin: 'http://evil.example',
    authorization: `Bearer ${good.key}`,
  });
  assert.equal(withKey.status, 404);
  assert.match(withKey.headers.get('content-type') ?? '', /^application\/json/);
  assert.equal(await requestCount(), before + 1, 'the call with a key was written down');

  // Every other path keeps the form check.
  const form = await post('/sign-in', { origin: 'http://evil.example' });
  assert.equal(form.status, 403);
});

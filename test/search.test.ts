import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { searchBusinesses, type BusinessFilter } from '../src/search.ts';
import { freshDb } from './helpers.ts';

const db = await freshDb();
after(() => db.close());

// The Old State Capitol. A degree of latitude is about 69 miles, so 0.0145 degrees is about a mile.
const capitol = { lat: 30.4467, lon: -91.189 };
const mile = 0.0145;

await db.exec(`
  insert into industry (naics_code, name, group_name) values
    ('722000', 'Food Services', 'Accommodation and Food Services'),
    ('524000', 'Insurance Carriers', 'Finance and Insurance')`);
async function add(name: string, more: Record<string, unknown> = {}): Promise<number> {
  const row = { source_id: 1, status: 'open', in_parish: true, address_id: name, ...more, name };
  const names = Object.keys(row);
  const [{ id }] = await db.query<{ id: number }>(
    `insert into business (${names.join(', ')}) values (${names.map((_, i) => `$${i + 1}`).join(', ')}) returning id`,
    Object.values(row),
  );
  return id;
}
const [food, insurance] = (
  await db.query<{ id: number }>('select id from industry order by naics_code desc')
).map((i) => i.id);
/** A point this many miles north of the Capitol. */
const north = (miles: number) => ({
  latitude: capitol.lat + miles * mile,
  longitude: capitol.lon,
});

await add('CAFE DU MONDE', { zip: '70802', industry_id: food, ...north(0.5) });
await add('CAFE NERO', { zip: '70802', industry_id: food, ...north(0.25) });
await add('CAFETERIA ONE', { zip: '70809', industry_id: food, ...north(1.5) });
await add('RABENHORST LIFE INS', { zip: '70809', industry_id: insurance, ...north(3) });
await add('CAFE IN CHICAGO', { zip: '60606', in_parish: false, ...north(0.1) });
await add('NO POINT AT ALL', { zip: '70802' });
await add("O'BRIEN 100% PURE_BEER \\ CO", { zip: '70815' });
const merged = await add('CAFE GONE', { zip: '70802', ...north(0.2) });
await db.query('update business set merged_into_id = $1 where id = $2', [
  await add('CAFE KEPT', { zip: '70802' }),
  merged,
]);

const page = { size: 50, offset: 0 };
const names = async (f: BusinessFilter, p = page) =>
  (await searchBusinesses(db, f, p)).rows.map((r) => r.name);

test('no filter lists every parish business by name, and never a merged one', async () => {
  assert.deepEqual(await names({}), [
    'CAFE DU MONDE',
    'CAFE KEPT',
    'CAFE NERO',
    'CAFETERIA ONE',
    'NO POINT AT ALL',
    "O'BRIEN 100% PURE_BEER \\ CO",
    'RABENHORST LIFE INS',
  ]);
});

test('a row has the columns the list shows, and no miles without near', async () => {
  const { rows } = await searchBusinesses(db, { q: 'rabenhorst' }, page);
  assert.equal(rows.length, 1);
  assert.deepEqual(rows[0], {
    id: rows[0].id,
    name: 'RABENHORST LIFE INS',
    street: null,
    zip: '70809',
    status: 'open',
    opened_on: null,
    industry: 'Insurance Carriers',
    naics_code: '524000',
    latitude: north(3).latitude,
    longitude: north(3).longitude,
  });
  assert.equal('miles' in rows[0], false);
  const [noPoint] = (await searchBusinesses(db, { q: 'no point' }, page)).rows;
  assert.deepEqual([noPoint.latitude, noPoint.longitude, noPoint.industry], [null, null, null]);
});

test('the name filter ignores case and puts the best match first', async () => {
  assert.deepEqual(await names({ q: 'cafe' }), [
    'CAFE DU MONDE',
    'CAFE KEPT',
    'CAFE NERO',
    'CAFETERIA ONE', // it only contains the word in part
  ]);
  assert.deepEqual(await names({ q: 'CaFe nEro' }), ['CAFE NERO']);
  assert.deepEqual(await names({ q: 'zzzz' }), []);
});

test('%, _ and \\ in the name are plain characters, and a NUL or spaces change nothing', async () => {
  const obrien = ["O'BRIEN 100% PURE_BEER \\ CO"];
  assert.deepEqual(await names({ q: '%' }), obrien);
  assert.deepEqual(await names({ q: '_' }), obrien);
  assert.deepEqual(await names({ q: '\\' }), obrien);
  assert.deepEqual(await names({ q: "o'brien" }), obrien);
  assert.deepEqual(await names({ q: "  o'br\0ien  " }), obrien);
  assert.deepEqual(await names({ q: "'; select 1; --" }), []);
  assert.deepEqual(await names({ q: '' }), await names({}));
});

test('the industry filter', async () => {
  assert.deepEqual(await names({ industry: insurance }), ['RABENHORST LIFE INS']);
  assert.deepEqual(await names({ industry: food }), [
    'CAFE DU MONDE',
    'CAFE NERO',
    'CAFETERIA ONE',
  ]);
  assert.deepEqual(await names({ industry: 999999 }), []);
});

test('the ZIP filter takes the start of a ZIP and ignores anything but digits', async () => {
  const both = ['CAFETERIA ONE', 'RABENHORST LIFE INS'];
  assert.deepEqual(await names({ zip: '70809' }), both);
  assert.equal((await names({ zip: '7080' })).length, 6, 'the start of a ZIP: 70802 and 70809');
  assert.deepEqual(await names({ zip: '70815' }), ["O'BRIEN 100% PURE_BEER \\ CO"]);
  assert.deepEqual(await names({ zip: '70809abc' }), both);
  assert.deepEqual(await names({ zip: '708090000' }), both);
  assert.equal((await names({ zip: 'abc' })).length, 7, 'no digits: no filter');
});

test('businesses outside the parish show only when asked', async () => {
  assert.deepEqual(await names({ q: 'chicago' }), []);
  assert.deepEqual(await names({ q: 'chicago', outside: true }), ['CAFE IN CHICAGO']);
  assert.equal((await names({ outside: true })).length, 8);
});

test('the filters work together', async () => {
  assert.deepEqual(await names({ q: 'cafe', zip: '70809' }), ['CAFETERIA ONE']);
  assert.deepEqual(await names({ q: 'cafe', industry: insurance }), []);
  assert.deepEqual(await names({ q: 'cafe', industry: food, zip: '70802' }), [
    'CAFE DU MONDE',
    'CAFE NERO',
  ]);
});

test('near keeps businesses within that many miles, nearest first, with the distance', async () => {
  const { rows } = await searchBusinesses(db, { near: { ...capitol, miles: 2 } }, page);
  assert.deepEqual(
    rows.map((r) => r.name),
    ['CAFE NERO', 'CAFE DU MONDE', 'CAFETERIA ONE'],
  );
  assert.deepEqual(
    rows.map((r) => Math.round((r.miles ?? -1) * 100) / 100),
    [0.25, 0.5, 1.5],
  );
  assert.deepEqual(await names({ near: { ...capitol, miles: 1 } }), ['CAFE NERO', 'CAFE DU MONDE']);
  assert.deepEqual(await names({ near: { ...capitol, miles: 0.3 } }), ['CAFE NERO']);
  assert.equal((await names({ near: { ...capitol, miles: 25 } })).length, 4);
  // Far from everything: nothing.
  assert.deepEqual(await names({ near: { lat: 40, lon: -75, miles: 25 } }), []);
});

test('near never finds a business that has no point, and works with the other filters', async () => {
  const wide = { ...capitol, miles: 25 };
  assert.ok(!(await names({ near: wide })).includes('NO POINT AT ALL'));
  assert.deepEqual(await names({ near: wide, industry: insurance }), ['RABENHORST LIFE INS']);
  assert.deepEqual(await names({ near: wide, zip: '70809' }), [
    'CAFETERIA ONE',
    'RABENHORST LIFE INS',
  ]);
  const two = { ...capitol, miles: 2 };
  assert.deepEqual(await names({ near: two, q: 'cafe du' }), ['CAFE DU MONDE']);
  // Nearest first wins over the best name match.
  assert.deepEqual(await names({ near: two, q: 'cafe' }), [
    'CAFE NERO',
    'CAFE DU MONDE',
    'CAFETERIA ONE',
  ]);
  assert.deepEqual(await names({ near: { ...capitol, miles: 1 }, outside: true }), [
    'CAFE IN CHICAGO',
    'CAFE NERO',
    'CAFE DU MONDE',
  ]);
});

test('a page is `size` rows, and more says whether another follows', async () => {
  await db.exec(
    `insert into business (source_id, name, status, in_parish, address_id)
     select 1, 'BULK ' || lpad(n::text, 3, '0'), 'open', true, 'bulk' || n from generate_series(1, 120) n`,
  );
  const ask = (size: number, offset: number) =>
    searchBusinesses(db, { q: 'bulk' }, { size, offset });
  const first = await ask(50, 0);
  assert.deepEqual([first.rows.length, first.rows[0].name, first.more], [50, 'BULK 001', true]);
  const second = await ask(50, 50);
  assert.deepEqual([second.rows[0].name, second.more], ['BULK 051', true]);
  const last = await ask(50, 100);
  assert.deepEqual([last.rows.length, last.rows[19].name, last.more], [20, 'BULK 120', false]);
  const exact = await ask(120, 0);
  assert.deepEqual(
    [exact.rows.length, exact.more],
    [120, false],
    'filling a page exactly is the last',
  );
  const past = await ask(50, 500);
  assert.deepEqual([past.rows, past.more], [[], false]);

  // Paging works the same nearest first.
  await db.exec(
    `update business set latitude = 30.4467 + x.n * 0.0001, longitude = -91.189
     from (select id, row_number() over (order by name) as n from business where name like 'BULK%') x
     where business.id = x.id`,
  );
  const near = { ...capitol, miles: 1 };
  const nearFirst = await searchBusinesses(db, { q: 'bulk', near }, { size: 50, offset: 0 });
  assert.deepEqual(
    [nearFirst.rows[0].name, nearFirst.rows[49].name, nearFirst.more],
    ['BULK 001', 'BULK 050', true],
  );
  const nearNext = await searchBusinesses(db, { q: 'bulk', near }, { size: 50, offset: 50 });
  assert.equal(nearNext.rows[0].name, 'BULK 051');
});

import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { loadSamples } from '../src/migrate.ts';
import { freshDb } from './helpers.ts';

const db = await freshDb();
after(() => db.close());

type Pair = { business_id: number; other_id: number; reason: string; score: number };

let accounts = 0;
async function add(name: string, fields: Record<string, unknown> = {}): Promise<number> {
  const row = {
    source_id: 1,
    status: 'open',
    in_parish: true,
    account_number: String(++accounts).padStart(8, '0'),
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
// The view reads pairs that an import saves (migration 008). These tests add rows with plain SQL, so they save the pairs themselves.
const candidates = async () => {
  await db.exec('select refresh_duplicate_pairs()');
  return db.query<Pair>(
    'select * from duplicate_candidate order by score desc, business_id, other_id',
  );
};
const sameness = async (a: string, b: string) =>
  (await db.query<{ s: number }>('select similarity($1, $2) as s', [a, b]))[0].s;

test('two businesses with the same address id, or the same phone, are a pair', async () => {
  const shop = await add('ALPHA SHOP', { address_id: '100' });
  const other = await add('COMPLETELY DIFFERENT NAME', { address_id: '100' });
  await add('NOT THE SAME BUILDING', { address_id: '101' });
  const one = await add('ONE PHONE', { phone: '225-555-0100' });
  const two = await add('ANOTHER PHONE', { phone: '225-555-0100', zip: '70801' });
  // One building often holds different businesses, so a same-address pair scores by how alike the names are.
  const alike = await sameness('ALPHA SHOP', 'COMPLETELY DIFFERENT NAME');
  assert.deepEqual(await candidates(), [
    { business_id: one, other_id: two, reason: 'same phone', score: 1 },
    { business_id: shop, other_id: other, reason: 'same address id', score: alike },
  ]);
  assert.ok(alike < 0.3);
  await db.exec('delete from business');
});

test('a business with no address id, phone or ZIP matches nothing on it', async () => {
  await add('SAME NAME TWICE');
  await add('SAME NAME TWICE');
  assert.deepEqual(await candidates(), []);
  await db.exec('delete from business');
});

test('similar names count only in one ZIP, only above 0.6, and score as pg_trgm says', async () => {
  const long = await add('STATE LUMBER & SUPPLY CO INC', { zip: '70809' });
  const short = await add('STATE LUMBER & SUPPLY CO', { zip: '70809' });
  await add('STATE LUMBER & SUPPLY CO INC', { zip: '70810' });
  const blue = await add('BLUE HERON CAFE', { zip: '70809' });
  await add('GREEN HERON CAFE', { zip: '70809' });
  assert.ok((await sameness('STATE LUMBER & SUPPLY CO INC', 'STATE LUMBER & SUPPLY CO')) > 0.6);
  assert.ok((await sameness('BLUE HERON CAFE', 'GREEN HERON CAFE')) < 0.6);

  const pairs = await candidates();
  assert.equal(pairs.length, 1, 'the other ZIP and the weaker match are left out');
  assert.deepEqual(
    [pairs[0].business_id, pairs[0].other_id, pairs[0].reason],
    [long, short, 'similar name, same ZIP'],
  );
  const [{ s }] = await db.query<{ s: number }>(
    'select similarity(a.name, b.name) as s from business a, business b where a.id = $1 and b.id = $2',
    [long, short],
  );
  assert.equal(pairs[0].score, s);
  assert.ok(pairs[0].score > 0.6 && pairs[0].score < 1);
  assert.ok(blue > 0);
  await db.exec('delete from business');
});

test('a pair that matches for several reasons is listed once, under its best', async () => {
  const a = await add('DAYS INN BY WYNDHAM', {
    address_id: '7',
    phone: '225-555-0199',
    zip: '70806',
  });
  const b = await add('DAYS INN BY WYNDHAM', {
    address_id: '7',
    phone: '225-555-0199',
    zip: '70806',
  });
  const c = await add('DAYS INN BY WYNDHAM BATON ROUGE', { phone: '225-555-0199', zip: '70806' });
  const pairs = await candidates();
  assert.deepEqual(
    pairs.map((p) => [p.business_id, p.other_id, p.reason]),
    [
      [a, b, 'same address id'], // address id, phone and name all match: the first reason wins the tie
      [a, c, 'same phone'], // phone and name match
      [b, c, 'same phone'],
    ],
  );
  await db.exec('delete from business');
});

test('every pair has business_id before other_id, and a merged business is in no pair', async () => {
  const ids: number[] = [];
  for (const n of ['A', 'B', 'C', 'D']) ids.push(await add(`SHOP ${n}`, { address_id: '9' }));
  const total = (await candidates()).length;
  assert.equal(total, 6, 'four businesses at one address make six pairs');
  assert.ok((await candidates()).every((p) => p.business_id < p.other_id));

  await db.query('update business set merged_into_id = $1 where id = $2', [ids[0], ids[3]]);
  const after = await candidates();
  assert.equal(after.length, 3);
  assert.ok(after.every((p) => p.business_id !== ids[3] && p.other_id !== ids[3]));
  // The row it was merged into stays in the pairs.
  assert.ok(after.some((p) => p.business_id === ids[0]));
  await db.exec('delete from business');
});

// The sample is the 4,000 rows of real parish data a new database loads. The tests above need
// an empty table, so the tests below load it when they first need it.
let sample: Promise<string[]> | undefined;
const withSample = () => (sample ??= loadSamples(db));

test('the sample gives pairs for every reason, in the order callers sort by', async () => {
  await withSample();
  const rows = await db.query<Pair>(
    'select * from duplicate_candidate order by score desc, business_id, other_id limit 50',
  );
  assert.equal(rows.length, 50);
  assert.deepEqual(
    rows.map((r) => r.score),
    rows.map((r) => r.score).toSorted((x, y) => y - x),
  );
  const all = await db.query<{ reason: string; n: number; low: number; high: number }>(
    `select reason, count(*) as n, min(score) as low, max(score) as high
     from duplicate_candidate group by reason order by reason`,
  );
  assert.deepEqual(
    all.map((r) => r.reason),
    ['same address id', 'same phone', 'similar name, same ZIP'],
  );
  assert.ok(all.every((r) => r.n > 0));
  assert.deepEqual([all[1].low, all[1].high], [1, 1], 'a shared phone scores 1');
  assert.ok(
    all[0].low >= 0 && all[0].high <= 1 && all[0].low < all[0].high,
    'a shared address scores by name',
  );
  assert.ok(all[2].low > 0.6 && all[2].high < 1.0001);
  assert.equal(
    (await db.query('select 1 from duplicate_candidate where business_id >= other_id')).length,
    0,
  );
});

test('the sample answers in about a second or less', async () => {
  await withSample();
  // About half a second on a laptop. Comparing every pair of names in a ZIP took five seconds,
  // so a limit of two seconds still catches that without failing on a slow computer.
  const started = Date.now();
  await db.query(
    'select * from duplicate_candidate order by score desc, business_id, other_id limit 50',
  );
  const took = Date.now() - started;
  assert.ok(took < 2000, `took ${took} ms`);
});

test('the shortcut for similar names finds exactly the pairs a full comparison finds', async () => {
  await withSample();
  // Every fourth business keeps the full comparison (about 35,000 pairs) quick. The ids are
  // the same in both lists, so any pair the shortcut missed or invented shows up.
  const fromView = await db.query<{ a: number; b: number }>(
    `select business_id as a, other_id as b from duplicate_candidate
     where business_id % 4 = 0 and other_id % 4 = 0 order by 1, 2`,
  );
  const fromFullComparison = await db.query<{ a: number; b: number }>(
    `select a.id as a, b.id as b from business a join business b on b.id > a.id
     where a.id % 4 = 0 and b.id % 4 = 0
       and a.merged_into_id is null and b.merged_into_id is null
       and (a.address_id = b.address_id or a.phone = b.phone
            or (a.zip = b.zip and similarity(a.name, b.name) > 0.6::real))
     order by 1, 2`,
  );
  assert.ok(fromFullComparison.length > 100, 'there are pairs to compare');
  assert.deepEqual(fromView, fromFullComparison);
  const [{ n }] = await db.query<{ n: number }>(
    `select count(*) as n from business a join business b on b.id > a.id and b.zip = a.zip
     where a.id % 4 = 0 and b.id % 4 = 0 and similarity(a.name, b.name) > 0.6::real
       and a.address_id is distinct from b.address_id and a.phone is distinct from b.phone`,
  );
  assert.ok(n > 0, 'some of the pairs are found by name alone');
});

test('the view reads saved pairs, and still hides a merge at once', async () => {
  // The sample's opening and closing days, and the generated leads and claims, refer to its businesses.
  await db.exec('truncate business cascade');
  const a = await add('SAVED PAIR SHOP', { phone: '225-555-0111' });
  const b = await add('ANOTHER NAME', { phone: '225-555-0111' });
  await db.exec('select refresh_duplicate_pairs()');
  const add2 = await add('ADDED AFTER THE REFRESH', { phone: '225-555-0111' });
  const ids = async () =>
    (await db.query<Pair>('select * from duplicate_candidate order by 1, 2')).map(
      (p) => `${p.business_id}-${p.other_id}`,
    );
  assert.deepEqual(await ids(), [`${a}-${b}`], 'a business added later waits for the next refresh');
  await db.exec('select refresh_duplicate_pairs()');
  assert.equal((await ids()).length, 3);
  await db.query('update business set merged_into_id = $1 where id = $2', [a, add2]);
  assert.deepEqual(await ids(), [`${a}-${b}`], 'a merge needs no refresh');
  await db.query('update business set merged_into_id = null where id = $1', [add2]);
  assert.equal((await ids()).length, 3, 'and an undone merge comes back');
  await db.exec('delete from business');
  assert.equal((await ids()).length, 0, 'deleting a business deletes its pairs');
});

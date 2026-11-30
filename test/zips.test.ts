import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { createApp } from '../src/app.tsx';
import { freshDb } from './helpers.ts';

const db = await freshDb();
const app = createApp(db);
after(() => db.close());

async function addBusiness(name: string, zip: string, fields: Record<string, unknown> = {}) {
  const b = { status: 'open', in_parish: true, merged_into_id: null, ...fields };
  const [{ id }] = await db.query<{ id: number }>(
    `insert into business (source_id, name, zip, status, in_parish, merged_into_id, address_id)
     values (1, $1, $2, $3, $4, $5, $1) returning id`,
    [name, zip, b.status, b.in_parish, b.merged_into_id],
  );
  return id;
}

const cafe = await addBusiness('CAFE ONE', '70802');
await addBusiness('BAKERY TWO', '70802');
await addBusiness('GRILL THREE', '70809');
await addBusiness('CLOSED FOUR', '70809', { status: 'closed' });
await addBusiness('OUTSIDE FIVE', '70802', { in_parish: false });
await addBusiness('OLD CAFE', '70802', { merged_into_id: cafe });

const page = async (path: string) => (await app.request(path)).text();

test('the list counts open businesses by ZIP code, most businesses first', async () => {
  const list = await page('/zips');
  // Closed, outside the parish and merged businesses are not counted.
  assert.match(list, /<a href="\/zips\/70802">70802<\/a><\/td><td>2</);
  assert.match(list, /<a href="\/zips\/70809">70809<\/a><\/td><td>1</);
  assert.ok(list.indexOf('70802') < list.indexOf('70809'));
});

test('the search box filters the ZIP codes', async () => {
  const found = await page('/zips?q=809');
  assert.match(found, /70809/);
  assert.doesNotMatch(found, /70802/);
});

test('one ZIP code lists its open businesses, and its search box filters them by name', async () => {
  const zip = await page('/zips/70802');
  assert.match(zip, new RegExp(`<a href="/businesses/${cafe}">CAFE ONE</a>`));
  assert.match(zip, /BAKERY TWO/);
  assert.doesNotMatch(zip, /GRILL THREE|CLOSED FOUR|OUTSIDE FIVE|OLD CAFE/);

  const found = await page('/zips/70802?q=bakery');
  assert.match(found, /BAKERY TWO/);
  assert.doesNotMatch(found, /CAFE ONE/);
});

test('a ZIP code with no open business says so', async () => {
  assert.match(await page('/zips/99999'), /No open businesses found in ZIP 99999/);
  // A NUL character is dropped, not sent to the database.
  assert.equal((await app.request('/zips/%00')).status, 200);
});

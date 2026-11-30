import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { createApp } from '../src/app.tsx';
import { freshDb } from './helpers.ts';

const db = await freshDb();
const app = createApp(db);
after(() => db.close());

async function addIndustry(naics_code: string, name: string | null, group_name: string | null) {
  const [{ id }] = await db.query<{ id: number }>(
    'insert into industry (naics_code, name, group_name) values ($1, $2, $3) returning id',
    [naics_code, name, group_name],
  );
  return id;
}
async function addBusiness(
  name: string,
  industry_id: number,
  fields: Record<string, unknown> = {},
) {
  const b = { status: 'open', in_parish: true, merged_into_id: null, zip: '70802', ...fields };
  const [{ id }] = await db.query<{ id: number }>(
    `insert into business (source_id, name, industry_id, zip, status, in_parish, merged_into_id, address_id)
     values (1, $1, $2, $3, $4, $5, $6, $1) returning id`,
    [name, industry_id, b.zip, b.status, b.in_parish, b.merged_into_id],
  );
  return id;
}

const food = await addIndustry('722000', 'Food Services', 'Accommodation and Food Services');
// The Business dataset uses codes that have no name.
const unnamed = await addIndustry('999999', null, null);
const empty = await addIndustry('524000', 'Insurance Carriers', 'Finance and Insurance');
const cafe = await addBusiness('CAFE ONE', food);
await addBusiness('BAKERY TWO', food);
await addBusiness('SHOP THREE', unnamed);
await addBusiness('CLOSED FOUR', food, { status: 'closed' });
await addBusiness('OUTSIDE FIVE', food, { in_parish: false });
await addBusiness('OLD CAFE', food, { merged_into_id: cafe });

const page = async (path: string) => (await app.request(path)).text();

test('the list counts open businesses by industry, most businesses first', async () => {
  const list = await page('/industries');
  // Closed, outside the parish and merged businesses are not counted.
  assert.match(
    list,
    new RegExp(
      `<a href="/industries/${food}">Food Services</a></td><td>Accommodation and Food Services</td><td>2<`,
    ),
  );
  // An industry with no name shows its code.
  assert.match(list, new RegExp(`<a href="/industries/${unnamed}">NAICS 999999</a>`));
  assert.ok(list.indexOf('Food Services') < list.indexOf('NAICS 999999'));
  // An industry with no open business is left out.
  assert.doesNotMatch(list, /Insurance Carriers/);
});

test('the search box finds an industry by name, code or group', async () => {
  for (const q of ['food serv', '7220', 'accommodation']) {
    const found = await page(`/industries?q=${q}`);
    assert.match(found, /Food Services/, q);
    assert.doesNotMatch(found, /NAICS 999999/, q);
  }
});

test('one industry lists its open businesses, and its search box filters them by name', async () => {
  const industry = await page(`/industries/${food}`);
  assert.match(industry, /Food Services \(722000\)/);
  assert.match(industry, new RegExp(`<a href="/businesses/${cafe}">CAFE ONE</a>`));
  assert.match(industry, /BAKERY TWO/);
  assert.match(industry, /<a href="\/zips\/70802">70802<\/a>/);
  assert.doesNotMatch(industry, /SHOP THREE|CLOSED FOUR|OUTSIDE FIVE|OLD CAFE/);

  const found = await page(`/industries/${food}?q=bakery`);
  assert.match(found, /BAKERY TWO/);
  assert.doesNotMatch(found, /CAFE ONE/);

  assert.match(await page(`/industries/${empty}`), /No open businesses found in this industry/);
});

test('an industry that does not exist is a 404', async () => {
  assert.equal((await app.request('/industries/9999')).status, 404);
  // Too big for an integer id: still a 404, not a database error.
  assert.equal((await app.request('/industries/99999999999')).status, 404);
});

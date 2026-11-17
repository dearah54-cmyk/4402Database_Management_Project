import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { createApp } from '../src/app.tsx';
import { freshDb } from './helpers.ts';

const db = await freshDb();
const app = createApp(db);
after(() => db.close());

async function add(name: string, fields: Record<string, unknown> = {}): Promise<number> {
  const row = { source_id: 1, status: 'open', in_parish: true, address_id: name, ...fields, name };
  const names = Object.keys(row);
  const [{ id }] = await db.query<{ id: number }>(
    `insert into business (${names.join(', ')}) values (${names.map((_, i) => `$${i + 1}`).join(', ')}) returning id`,
    Object.values(row),
  );
  return id;
}
const text = async (path: string) => (await app.request(path)).text();

const spot = { latitude: 30.4467, longitude: -91.189 };
const shop = await add('FULL SHOP', { ...spot, phone: '225-555-0100', street: '1 MAIN ST' });
const twin = await add('NEXT DOOR SHOP', { ...spot, street: '1 MAIN ST' });
const bare = await add('BARE SHOP');

test('a business page shows only the fields that have a value, then lists the empty ones that can be filled in', async () => {
  const html = await text(`/businesses/${shop}`);
  assert.match(html, /<th scope="row">Phone<\/th><td>225-555-0100<\/td>/);
  assert.doesNotMatch(html, /<th scope="row">(Website|Legal name|City|Closed|Home-based)<\/th>/);
  assert.match(
    html,
    /<p>Not known yet: Legal name, City, ZIP, Website, Industry, Home-based\.<\/p>/,
  );
  // Name, street and phone are known, so they are not in the line.
  assert.doesNotMatch(html, /Not known yet:[^<]*(Phone|Street|Name,)/);
});

test('a business with a point has a Map row that links to OpenStreetMap, and no latitude or longitude rows', async () => {
  const html = await text(`/businesses/${shop}`);
  assert.match(
    html,
    /<th scope="row">Map<\/th><td><a href="https:\/\/www\.openstreetmap\.org\/\?mlat=30\.4467&amp;mlon=-91\.189#map=18\/30\.4467\/-91\.189">/,
  );
  assert.doesNotMatch(html, /Latitude|Longitude/);
  assert.doesNotMatch(await text(`/businesses/${bare}`), /<th scope="row">Map<\/th>/);
});

test('a neighbour at the same spot is at the same address, not 0.00 miles', async () => {
  const html = await text(`/businesses/${shop}`);
  assert.match(
    html,
    new RegExp(`<a href="/businesses/${twin}">NEXT DOOR SHOP</a>, 1 MAIN ST \\(same address\\)`),
  );
  assert.doesNotMatch(html, /0\.00 miles/);
});

test('Nearby leaves out closed businesses, as the search it links to does', async () => {
  await db.query("update business set status = 'closed', closed_on = '2020-01-01' where id = $1", [
    twin,
  ]);
  assert.match(await text(`/businesses/${shop}`), /No other open businesses within 1 mile/);
  await db.query("update business set status = 'open', closed_on = null where id = $1", [twin]);
});

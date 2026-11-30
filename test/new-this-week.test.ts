import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { createApp } from '../src/app.tsx';
import { freshDb, signInAs } from './helpers.ts';

const db = await freshDb();
const app = createApp(db);
after(() => db.close());

/** Adds a business that opened this many days ago. A negative number is a date in the future. */
async function addBusiness(
  name: string,
  daysAgo: number | null,
  fields: Record<string, unknown> = {},
) {
  const b = { status: 'open', in_parish: true, merged_into_id: null, ...fields };
  const [{ id }] = await db.query<{ id: number }>(
    `insert into business (source_id, name, opened_on, status, in_parish, merged_into_id, address_id)
     values (1, $1, current_date - $2::int, $3, $4, $5, $1) returning id`,
    [name, daysAgo, b.status, b.in_parish, b.merged_into_id],
  );
  return id;
}

const today = await addBusiness('TODAY CAFE', 0);
await addBusiness('WEEK OLD BAKERY', 7);
await addBusiness('EIGHT DAYS GRILL', 8);
await addBusiness('FUTURE SHOP', -2);
await addBusiness('NO DATE STORE', null);
await addBusiness('CLOSED DINER', 1, { status: 'closed' });
await addBusiness('OUTSIDE GARAGE', 1, { in_parish: false });
await addBusiness('OLD CAFE', 1, { merged_into_id: today });

const seller = await signInAs(db, 'seller');
const page = async (cookie?: string) =>
  (await app.request('/new-this-week', { headers: cookie ? { cookie } : {} })).text();

test('the list shows open businesses that opened in the last 7 days, newest first', async () => {
  const list = await page();
  assert.match(list, new RegExp(`<a href="/businesses/${today}">TODAY CAFE</a>`));
  assert.match(list, /WEEK OLD BAKERY/);
  assert.ok(list.indexOf('TODAY CAFE') < list.indexOf('WEEK OLD BAKERY'));
  // Too old, in the future, no date, closed, outside the parish, and a merged duplicate.
  assert.doesNotMatch(
    list,
    /EIGHT DAYS GRILL|FUTURE SHOP|NO DATE STORE|CLOSED DINER|OUTSIDE GARAGE|OLD CAFE/,
  );
});

test('only a seller gets the Save as a lead button', async () => {
  assert.doesNotMatch(await page(), /Save as a lead/);
  assert.doesNotMatch(await page(await signInAs(db, 'curator')), /Save as a lead/);
  assert.match(await page(seller), /Save as a lead/);
});

test('the button saves the business as a lead, and the seller then picks among their own lists', async () => {
  const res = await app.request('/lead-lists/leads', {
    method: 'POST',
    body: new URLSearchParams({ business_id: String(today) }),
    headers: { origin: 'http://localhost', cookie: seller },
  });
  assert.equal(res.status, 303);
  const leads = await db.query('select business_id from lead');
  assert.deepEqual(leads, [{ business_id: today }]);

  // The first lead made the list "My leads". It is now a choice on every row, for this seller only.
  assert.match(await page(seller), /<select name="lead_list_id"><option value="\d+">My leads</);
  const [other] = await db.query<{ id: number }>(
    "insert into account (name, email, role) values ('Sue', 'sue@test.example', 'seller') returning id",
  );
  const sues = await page(`account=${other.id}`);
  assert.match(sues, /Save as a lead/);
  assert.doesNotMatch(sues, /My leads/);
});

test('with nothing new, the page says so', async () => {
  await db.exec('truncate business cascade');
  assert.match(await page(), /No open businesses opened in the last 7 days/);
});

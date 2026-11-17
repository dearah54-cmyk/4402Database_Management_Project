import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import type { Role } from '../src/account.tsx';
import { createApp } from '../src/app.tsx';
import { freshDb } from './helpers.ts';

const db = await freshDb();
const app = createApp(db);
after(() => db.close());

/** A new account, and the Cookie header that signs in as it. */
async function addAccount(role: Role, name: string) {
  const [{ id }] = await db.query<{ id: number }>(
    'insert into account (name, email, role) values ($1, $2, $3) returning id',
    [name, `${name}@test.example`, role],
  );
  return { id, cookie: `account=${id}` };
}
async function addBusiness(name: string, merged_into_id: number | null = null): Promise<number> {
  const [{ id }] = await db.query<{ id: number }>(
    "insert into business (source_id, name, status, in_parish, address_id, merged_into_id) values (1, $1, 'open', true, $1, $2) returning id",
    [name, merged_into_id],
  );
  return id;
}
/** A claim in the state a curator would have left it in. */
async function addClaim(owner: number, business: number, status: string) {
  const decided = status === 'pending' ? [null, null] : [curator.id, new Date()];
  const [{ id }] = await db.query<{ id: number }>(
    'insert into claim (account_id, business_id, evidence, status, decided_by_id, decided_at) values ($1, $2, $3, $4, $5, $6) returning id',
    [owner, business, 'my phone number', status, ...decided],
  );
  return id;
}

const curator = await addAccount('curator', 'Cora');
const olive = await addAccount('owner', 'Olive');
const otto = await addAccount('owner', 'Otto');
const seller = await addAccount('seller', 'Sal');
const bakery = await addBusiness('OLIVE BAKERY');
const garage = await addBusiness('OTTO GARAGE');
const gone = await addBusiness('OLD NAME', bakery);
await addClaim(olive.id, bakery, 'approved');
await addClaim(otto.id, garage, 'approved');

const get = (path: string, cookie?: string) =>
  app.request(path, { headers: cookie ? { cookie } : {} });
function post(
  path: string,
  fields: Record<string, string>,
  cookie = olive.cookie,
  origin = 'http://localhost',
) {
  return app.request(path, {
    method: 'POST',
    body: new URLSearchParams(fields),
    headers: { origin, cookie },
  });
}

const week = (open: string, close: string, days = [1, 2, 3, 4, 5]) =>
  Object.fromEntries(
    days.flatMap((d) => [
      [`opens_${d}`, open],
      [`closes_${d}`, close],
    ]),
  );
const hoursOf = (business: number) =>
  db.query(
    'select weekday, opens_at::text as opens, closes_at::text as closes from business_hours where business_id = $1 order by weekday',
    [business],
  );

test('every route sends a signed-out visitor to sign in and refuses a seller', async () => {
  const routes: [string, string][] = [
    ['GET', '/my-business'],
    ['GET', `/my-business/claim?business=${bakery}`],
    ['POST', '/my-business/claim'],
    ['GET', `/my-business/${bakery}`],
    ['POST', `/my-business/${bakery}/hours`],
    ['POST', `/my-business/${bakery}/services`],
    ['POST', `/my-business/${bakery}/services/1/delete`],
  ];
  for (const [method, path] of routes) {
    for (const cookie of [undefined, seller.cookie]) {
      const res = await app.request(path, {
        method,
        body: method === 'POST' ? new URLSearchParams({ business_id: String(garage) }) : undefined,
        headers: { origin: 'http://localhost', ...(cookie && { cookie }) },
      });
      if (cookie) assert.equal(res.status, 403, `${method} ${path} as a seller`);
      else {
        assert.equal(res.status, 303, `${method} ${path} signed out`);
        assert.equal(res.headers.get('location'), '/sign-in');
      }
    }
  }
  assert.deepEqual(await db.query("select id from claim where status = 'pending'"), []);
});

test('the menu shows My business to an owner and to nobody else', async () => {
  assert.match(await (await get('/businesses', olive.cookie)).text(), /href="\/my-business"/);
  assert.doesNotMatch(await (await get('/businesses', seller.cookie)).text(), /my-business"/);
  assert.doesNotMatch(await (await get('/businesses')).text(), /my-business"/);
});

test('the owner sees their own claims, and a link to manage only the approved ones', async () => {
  const waiting = await addBusiness('OLIVE SHOP');
  await addClaim(olive.id, waiting, 'pending');
  const page = await (await get('/my-business', olive.cookie)).text();
  assert.match(page, /OLIVE BAKERY/);
  assert.match(page, /OLIVE SHOP/);
  assert.match(page, new RegExp(`href="/my-business/${bakery}"`));
  assert.doesNotMatch(page, new RegExp(`href="/my-business/${waiting}"`));
  assert.doesNotMatch(page, /OTTO GARAGE/);
  await db.query('delete from claim where business_id = $1', [waiting]);
});

test('a claim form needs a business that exists and is not merged', async () => {
  for (const business of ['', 'abc', '99999999', '99999999999', String(gone)]) {
    assert.equal((await get(`/my-business/claim?business=${business}`, olive.cookie)).status, 404);
  }
  assert.equal((await get('/my-business/claim', olive.cookie)).status, 404);
  const open = await addBusiness('FREE CAFE');
  const page = await (await get(`/my-business/claim?business=${open}`, olive.cookie)).text();
  assert.match(page, /FREE CAFE/);
  assert.match(page, /<textarea name="evidence"/);
  assert.equal(
    (await post('/my-business/claim', { business_id: '99999999', evidence: 'x' })).status,
    404,
  );
  assert.equal(
    (await post('/my-business/claim', { business_id: String(gone), evidence: 'x' })).status,
    404,
  );
});

test('a claim is saved as pending, and a business with a live claim cannot be claimed again', async () => {
  const cafe = await addBusiness('CLAIM CAFE');
  const res = await post('/my-business/claim', {
    business_id: String(cafe),
    evidence: '  My phone is 225-555-0100  ',
  });
  assert.equal(res.status, 303);
  assert.equal(res.headers.get('location'), '/my-business');
  assert.deepEqual(
    await db.query(
      'select account_id, status, evidence, decided_by_id from claim where business_id = $1',
      [cafe],
    ),
    [
      {
        account_id: olive.id,
        status: 'pending',
        evidence: 'My phone is 225-555-0100',
        decided_by_id: null,
      },
    ],
  );

  // The form says so, instead of showing the form again.
  const page = await (await get(`/my-business/claim?business=${cafe}`, otto.cookie)).text();
  assert.match(page, /already has a claim that is pending/);
  assert.doesNotMatch(page, /<textarea/);
  // A second claim sent anyway is refused with the database's reason.
  const second = await post(
    '/my-business/claim',
    { business_id: String(cafe), evidence: 'mine' },
    otto.cookie,
  );
  assert.equal(second.status, 422);
  assert.match(await second.text(), /already has a claim that is waiting/);
  // An approved business says so too.
  assert.match(
    await (await get(`/my-business/claim?business=${garage}`, olive.cookie)).text(),
    /already has a claim that is approved/,
  );
  // After a curator rejects the claim, someone else may claim it.
  await db.query(
    "update claim set status = 'rejected', decided_by_id = $1, decided_at = now() where business_id = $2",
    [curator.id, cafe],
  );
  assert.equal(
    (await post('/my-business/claim', { business_id: String(cafe), evidence: 'mine' }, otto.cookie))
      .status,
    303,
  );
});

test('a claim with no evidence is refused and the form says why', async () => {
  const cafe = await addBusiness('NO EVIDENCE CAFE');
  for (const evidence of ['', '   ', 'x'.repeat(2001)]) {
    const res = await post('/my-business/claim', { business_id: String(cafe), evidence });
    assert.equal(res.status, 422);
    assert.match(await res.text(), /Evidence must be 1 to 2000 characters/);
  }
  assert.deepEqual(await db.query('select id from claim where business_id = $1', [cafe]), []);
});

test('only the owner with an approved claim may open or change a business', async () => {
  const waiting = await addBusiness('WAITING SHOP');
  const turnedDown = await addBusiness('TURNED DOWN SHOP');
  await addClaim(olive.id, waiting, 'pending');
  await addClaim(olive.id, turnedDown, 'rejected');
  for (const business of [garage, waiting, turnedDown, 99999999, gone]) {
    const path = `/my-business/${business}`;
    assert.equal((await get(path, olive.cookie)).status, 404, path);
    assert.equal((await post(`${path}/hours`, week('09:00', '17:00'))).status, 404, path);
    assert.equal((await post(`${path}/services`, { name: 'Sneaky' })).status, 404, path);
    assert.equal((await post(`${path}/services/1/delete`, {})).status, 404, path);
  }
  assert.equal((await get('/my-business/99999999999', olive.cookie)).status, 404);
  assert.deepEqual(await hoursOf(garage), []);
  assert.deepEqual(await db.query("select id from service where name = 'Sneaky'"), []);
  assert.equal((await get(`/my-business/${bakery}`, olive.cookie)).status, 200);
});

test('the hours form shows seven days, Sunday to Saturday', async () => {
  const page = await (await get(`/my-business/${bakery}`, olive.cookie)).text();
  const shown = [...page.matchAll(/<th scope="row">(\w+day)<\/th>/g)].map((m) => m[1]);
  assert.deepEqual(shown, [
    'Sunday',
    'Monday',
    'Tuesday',
    'Wednesday',
    'Thursday',
    'Friday',
    'Saturday',
  ]);
  assert.equal((page.match(/type="time"/g) ?? []).length, 14);
});

test('saving hours replaces all seven days, and an empty day is closed', async () => {
  let res = await post(`/my-business/${bakery}/hours`, week('08:00', '17:30'));
  assert.equal(res.status, 303);
  assert.equal(res.headers.get('location'), `/my-business/${bakery}`);
  assert.equal((await hoursOf(bakery)).length, 5);
  assert.deepEqual((await hoursOf(bakery))[0], {
    weekday: 1,
    opens: '08:00:00',
    closes: '17:30:00',
  });
  // The form shows them without seconds.
  const page = await (await get(`/my-business/${bakery}`, olive.cookie)).text();
  assert.match(page, /name="opens_1"[^>]*value="08:00"/);
  assert.match(page, /name="closes_1"[^>]*value="17:30"/);

  // Saving again replaces, not adds: Saturday only.
  res = await post(`/my-business/${bakery}/hours`, week('10:00', '14:00', [6]));
  assert.equal(res.status, 303);
  assert.deepEqual(await hoursOf(bakery), [{ weekday: 6, opens: '10:00:00', closes: '14:00:00' }]);
  // All empty: closed every day.
  await post(`/my-business/${bakery}/hours`, {});
  assert.deepEqual(await hoursOf(bakery), []);
});

test('bad hours are refused, nothing changes, and the form keeps what was typed', async () => {
  await post(`/my-business/${bakery}/hours`, week('09:00', '12:00', [0]));
  const bad: [Record<string, string>, RegExp][] = [
    [{ opens_2: '09:00' }, /Tuesday: give an opening and a closing time/],
    [{ closes_3: '09:00' }, /Wednesday: give an opening and a closing time/],
    [{ opens_4: 'soon', closes_4: '10:00' }, /Thursday: give an opening and a closing time/],
    [{ opens_5: '24:00', closes_5: '25:00' }, /Friday: give an opening and a closing time/],
    [{ opens_1: '17:00', closes_1: '09:00' }, /Monday: open before closing/],
    [{ opens_1: '09:00', closes_1: '09:00' }, /Monday: open before closing/],
  ];
  for (const [fields, reason] of bad) {
    const res = await post(`/my-business/${bakery}/hours`, fields);
    assert.equal(res.status, 422, JSON.stringify(fields));
    const page = await res.text();
    assert.match(page, reason);
    assert.match(page, /<p class="error">/);
    for (const [name, value] of Object.entries(fields)) {
      assert.match(page, new RegExp(`name="${name}"[^>]*value="${value}"`), name);
    }
  }
  assert.deepEqual(await hoursOf(bakery), [{ weekday: 0, opens: '09:00:00', closes: '12:00:00' }]);
  await post(`/my-business/${bakery}/hours`, {});
});

test('services: add one, refuse a duplicate or a blank name, delete one', async () => {
  let res = await post(`/my-business/${bakery}/services`, {
    name: ' Wedding cakes ',
    description: 'Made to order',
  });
  assert.equal(res.status, 303);
  const page = await (await get(`/my-business/${bakery}`, olive.cookie)).text();
  assert.match(page, /Wedding cakes/);
  assert.match(page, /Made to order/);

  res = await post(`/my-business/${bakery}/services`, { name: 'Wedding cakes' });
  assert.equal(res.status, 422);
  const again = await res.text();
  assert.match(again, /already has a service with that name/);
  assert.match(again, /name="name"[^>]*value="Wedding cakes"/);
  for (const name of ['', '  ', 'x'.repeat(101)]) {
    res = await post(`/my-business/${bakery}/services`, { name });
    assert.equal(res.status, 422);
    assert.match(await res.text(), /must be 1 to 100 characters/);
  }
  res = await post(`/my-business/${bakery}/services`, {
    name: 'Long',
    description: 'x'.repeat(2001),
  });
  assert.equal(res.status, 422);
  assert.match(await res.text(), /at most 2000 characters/);

  const [{ id }] = await db.query<{ id: number }>(
    "select id from service where name = 'Wedding cakes'",
  );
  assert.match(page, new RegExp(`action="/my-business/${bakery}/services/${id}/delete"`));
  res = await post(`/my-business/${bakery}/services/${id}/delete`, {});
  assert.equal(res.status, 303);
  assert.deepEqual(await db.query('select id from service where business_id = $1', [bakery]), []);
  // Deleting it twice finds nothing.
  assert.equal((await post(`/my-business/${bakery}/services/${id}/delete`, {})).status, 404);
});

test("two owners never see, change or delete each other's business", async () => {
  await post(`/my-business/${bakery}/services`, { name: 'Bread' }, olive.cookie);
  await post(`/my-business/${garage}/services`, { name: 'Oil change' }, otto.cookie);
  await post(`/my-business/${garage}/hours`, week('07:00', '18:00'), otto.cookie);
  const [{ id: breadId }] = await db.query<{ id: number }>(
    "select id from service where name = 'Bread'",
  );
  const [{ id: oilId }] = await db.query<{ id: number }>(
    "select id from service where name = 'Oil change'",
  );

  // Otto cannot read, change or delete Olive's business.
  assert.equal((await get(`/my-business/${bakery}`, otto.cookie)).status, 404);
  assert.equal(
    (await post(`/my-business/${bakery}/hours`, week('01:00', '02:00'), otto.cookie)).status,
    404,
  );
  assert.equal(
    (await post(`/my-business/${bakery}/services`, { name: 'Hack' }, otto.cookie)).status,
    404,
  );
  assert.equal(
    (await post(`/my-business/${bakery}/services/${breadId}/delete`, {}, otto.cookie)).status,
    404,
  );
  // Olive cannot delete Otto's service through her own business's address either.
  assert.equal(
    (await post(`/my-business/${bakery}/services/${oilId}/delete`, {}, olive.cookie)).status,
    404,
  );
  assert.deepEqual(
    (await db.query<{ name: string }>('select name from service order by name')).map((s) => s.name),
    ['Bread', 'Oil change'],
  );
  assert.equal((await hoursOf(garage)).length, 5);
  assert.deepEqual(await hoursOf(bakery), []);
  // And each only lists their own claims.
  assert.doesNotMatch(await (await get('/my-business', otto.cookie)).text(), /OLIVE BAKERY/);
  await db.exec('delete from service; delete from business_hours');
});

test('every post from another website is refused', async () => {
  const evil = 'https://evil.example';
  const cafe = await addBusiness('FORGED CAFE');
  const forged: [string, Record<string, string>][] = [
    ['/my-business/claim', { business_id: String(cafe), evidence: 'x' }],
    [`/my-business/${bakery}/hours`, week('09:00', '17:00')],
    [`/my-business/${bakery}/services`, { name: 'Forged' }],
    [`/my-business/${bakery}/services/1/delete`, {}],
  ];
  for (const [path, fields] of forged)
    assert.equal((await post(path, fields, olive.cookie, evil)).status, 403, path);
  assert.deepEqual(await db.query('select id from claim where business_id = $1', [cafe]), []);
  assert.deepEqual(await hoursOf(bakery), []);
  assert.deepEqual(await db.query("select id from service where name = 'Forged'"), []);
});

test('the public business page shows hours and services, and nothing when there are none', async () => {
  const shop = await addBusiness('PUBLIC SHOP');
  const bare = await (await get(`/businesses/${shop}`)).text();
  assert.doesNotMatch(bare, /Hours and services/);

  await db.query(
    "insert into business_hours (business_id, weekday, opens_at, closes_at) values ($1, 1, '08:00', '17:30'), ($1, 3, '00:00', '12:00'), ($1, 6, '12:00', '23:59')",
    [shop],
  );
  await db.query(
    "insert into service (business_id, name, description) values ($1, 'Repairs', 'Phones and laptops'), ($1, 'Delivery', '')",
    [shop],
  );
  const page = await (await get(`/businesses/${shop}`)).text();
  const fieldsEnd = page.indexOf('</table>');
  assert.ok(page.indexOf('<h2>Hours and services</h2>') > fieldsEnd);
  assert.match(page, /<th scope="row">Sunday<\/th><td>Closed<\/td>/);
  assert.match(page, /<th scope="row">Monday<\/th><td>8:00 AM to 5:30 PM<\/td>/);
  assert.match(page, /<th scope="row">Wednesday<\/th><td>12:00 AM to 12:00 PM<\/td>/);
  assert.match(page, /<th scope="row">Saturday<\/th><td>12:00 PM to 11:59 PM<\/td>/);
  assert.match(page, /<li>Repairs: Phones and laptops<\/li>/);
  assert.match(page, /<li>Delivery<\/li>/);
  // Another business keeps its own page bare.
  assert.doesNotMatch(await (await get(`/businesses/${garage}`)).text(), /Hours and services/);

  // Services alone show no hours table.
  await db.query('delete from business_hours where business_id = $1', [shop]);
  const onlyServices = await (await get(`/businesses/${shop}`)).text();
  assert.match(onlyServices, /Repairs/);
  assert.doesNotMatch(onlyServices, /Sunday/);
});

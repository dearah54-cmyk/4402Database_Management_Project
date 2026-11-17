import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { createApp } from '../src/app.tsx';
import { importParish, type ParishRow } from '../src/parish.ts';
import { freshDb } from './helpers.ts';

const db = await freshDb();
const app = createApp(db);
after(() => db.close());

function registration(fields: ParishRow): ParishRow {
  return {
    taccount: '00000001',
    tname: 'ACME',
    tlegalname: 'ACME LLC',
    location: 'Baton Rouge(EBR School Dist) 1701',
    topendate: '2015-03-02T00:00:00.000',
    tstatus: 'O',
    tnaic: '722000',
    naicname: 'Food Services & Drinking Places',
    naicgroupname: 'Accommodation and Food Services',
    tfilingstatus: '100',
    tphysicaladdress1: '1 MAIN ST',
    tphysicalcity: 'BATON ROUGE',
    tphysicalstate: 'LA',
    tphysicalzipcode5: '70802',
    geolocation: '1 MAIN ST\nBATON ROUGE, LA 70802\n(30.44, -91.18)',
    ...fields,
  };
}

function business(fields: ParishRow): ParishRow {
  return {
    business_name: 'ACME',
    full_address: '1 MAIN ST',
    city: 'BATON ROUGE',
    zip: '70802',
    business_naics_code: '',
    abc: 'No',
    address_id: '1',
    the_geom: 'POINT (-91.18 30.44)',
    home_based_business: 'No',
    ...fields,
  };
}

await importParish(
  db,
  [
    registration({ taccount: '00000001', tname: 'CAFE DU MONDE' }),
    registration({
      taccount: '00000002',
      tname: 'THE BIG CAFE AND GRILL',
      tphysicalzipcode5: '70809',
    }),
    registration({
      taccount: '00000003',
      tname: 'RABENHORST LIFE INS',
      tnaic: '524000',
      naicname: 'Insurance Carriers & Related Activities',
      naicgroupname: 'Finance and Insurance',
      tstatus: 'C',
      tclosedate: '2020-05-01T00:00:00.000',
    }),
    registration({
      taccount: '00000004',
      tname: 'CAFE IN CHICAGO',
      location: 'Outside Louisiana',
      tphysicalcity: 'CHICAGO',
      tphysicalstate: 'IL',
      tphysicalzipcode5: '60606',
    }),
    registration({ taccount: '00000006', tname: 'ABC CAFETERIA' }),
    registration({ taccount: '00000005', tname: "O'BRIEN 100% PURE_BEER \\ CO" }),
    ...Array.from({ length: 60 }, (_, n) =>
      registration({
        taccount: String(100 + n).padStart(8, '0'),
        tname: `BULK ${String(n).padStart(3, '0')}`,
        tphysicalzipcode5: '70815',
      }),
    ),
  ],
  [
    business({
      business_name: 'OLD STATE CAPITOL GIFT SHOP',
      address_id: '13',
      business_naics_code: '453000',
      phone_number: '225-272-9622',
      website: 'http://shop.example/',
    }),
    business({ business_name: 'CAFE NERO', address_id: '14', website: 'javascript:alert(1)' }),
  ],
);

const get = async (path: string) => (await app.request(path)).text();
const rows = (html: string) =>
  [...html.matchAll(/<a href="\/businesses\/\d+">([^<]*)<\/a>/g)].map((m) =>
    m[1].replaceAll('&#39;', "'"),
  );
const [{ id: insurance }] = await db.query<{ id: number }>(
  "select id from industry where naics_code = '524000'",
);

test('anyone may open the list, and the menu leads to it; the home page is Numbers', async () => {
  const res = await app.request('/businesses');
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.match(html, /<a href="\/businesses">Businesses<\/a>/);
  assert.match(html, /ABC CAFETERIA/);
  const home = await app.request('/');
  assert.equal(home.status, 302);
  assert.equal(home.headers.get('location'), '/numbers');
});

test('the list is by name, open parish businesses only', async () => {
  const names = [
    ...rows(await get('/businesses?q=&industry=&zip=')),
    ...rows(await get('/businesses?page=2')),
  ];
  // 60 + 5 + 2, less the one closed business.
  assert.equal(names.length, 60 + 5 + 2 - 1);
  assert.deepEqual(names, [...names].sort());
  assert.ok(!names.includes('CAFE IN CHICAGO'));
});

test('the search finds by name, best match first, and ignores case', async () => {
  assert.deepEqual(rows(await get('/businesses?q=cafe')), [
    'CAFE DU MONDE',
    'CAFE NERO',
    'THE BIG CAFE AND GRILL',
    'ABC CAFETERIA', // by name it comes first, but it only contains the word in part
  ]);
  assert.deepEqual(rows(await get('/businesses?q=zzzz')), []);
  assert.match(await get('/businesses?q=zzzz'), /No businesses found/);
});

test('the industry filter', async () => {
  const html = await get(`/businesses?industry=${insurance}&closed=on`);
  assert.deepEqual(rows(html), ['RABENHORST LIFE INS']);
  assert.match(html, new RegExp(`<option value="${insurance}" selected`));
  assert.match(html, /<optgroup label="Finance and Insurance">/);
});

test('a code with no name is in the industry list too, and filters', async () => {
  const [{ id, group_name }] = await db.query<{ id: number; group_name: string | null }>(
    "select id, group_name from industry where naics_code = '453000'",
  );
  const html = await get(`/businesses?industry=${id}`);
  assert.deepEqual(rows(html), ['OLD STATE CAPITOL GIFT SHOP']);
  assert.match(html, new RegExp(`<optgroup label="${group_name ?? 'Other'}">`));
  assert.match(html, new RegExp(`<option value="${id}" selected(="")?>NAICS 453000</option>`));
});

test('closed businesses show only when asked, and an industry with no name shows its group or its NAICS code', async () => {
  assert.deepEqual(rows(await get(`/businesses?industry=${insurance}`)), []);
  const html = await get(`/businesses?industry=${insurance}&closed=on`);
  assert.deepEqual(rows(html), ['RABENHORST LIFE INS']);
  assert.match(html, /name="closed" type="checkbox" checked/);
  assert.doesNotMatch(await get('/businesses'), /name="closed" type="checkbox" checked/);
  assert.match(await get('/businesses?q=capitol'), /<td>NAICS 453000<\/td>/);
  // A code with no name but a group shows the group.
  await db.query("update industry set group_name = 'Retail Trade' where naics_code = '453000'");
  assert.match(await get('/businesses?q=capitol'), /<td>Retail Trade<\/td>/);
  // In the dropdown the group is already the <optgroup> label, so the option says NAICS.
  assert.match(
    await get('/businesses'),
    /<optgroup label="Retail Trade"><option value="\d+">NAICS 453000<\/option>/,
  );
  await db.query("update industry set group_name = null where naics_code = '453000'");
});

test('the status word carries its meaning in a colour hook, and the filter form can lay out in a row', async () => {
  const html = await get('/businesses?q=capitol');
  assert.match(html, /<span data-status="open">open<\/span>/);
  assert.match(await get('/businesses'), /<form method="get" data-form="filters">/);
});

test('the search form is not a one-row group, so its fields stack', async () => {
  assert.doesNotMatch(await get('/businesses'), /<main>[^]*<form method="get" role="search">/);
});

test('the ZIP filter', async () => {
  assert.deepEqual(rows(await get('/businesses?zip=70809')), ['THE BIG CAFE AND GRILL']);
  assert.equal(rows(await get('/businesses?zip=70815')).length, 50);
  // Typing the start of a ZIP works too; letters are ignored.
  assert.equal(rows(await get('/businesses?zip=7081')).length, 50);
  assert.deepEqual(rows(await get('/businesses?zip=70809abc')), ['THE BIG CAFE AND GRILL']);
});

test('the filters work together', async () => {
  assert.deepEqual(rows(await get('/businesses?q=cafe&zip=70809')), ['THE BIG CAFE AND GRILL']);
  assert.deepEqual(rows(await get(`/businesses?q=cafe&industry=${insurance}`)), []);
});

test('businesses outside the parish show only when asked', async () => {
  assert.deepEqual(rows(await get('/businesses?q=chicago')), []);
  const html = await get('/businesses?q=chicago&outside=on');
  assert.deepEqual(rows(html), ['CAFE IN CHICAGO']);
  assert.match(html, /name="outside" type="checkbox" checked/);
  assert.doesNotMatch(await get('/businesses'), /name="outside" type="checkbox" checked/);
});

test('a long list shows 50 a page, and Next and Previous keep every filter', async () => {
  const first = await get('/businesses?q=bulk&zip=70815&outside=on');
  assert.equal(rows(first).length, 50);
  assert.match(first, /BULK 000/);
  assert.doesNotMatch(first, /BULK 050/);
  const next = /href="(\?[^"]*)">Next/.exec(first)?.[1].replaceAll('&amp;', '&') ?? '';
  const params = new URLSearchParams(next);
  assert.equal(params.get('q'), 'bulk');
  assert.equal(params.get('zip'), '70815');
  assert.equal(params.get('outside'), 'on');
  assert.equal(params.get('page'), '2');
  assert.doesNotMatch(first, />Previous</);

  const second = await get(`/businesses${next}`);
  assert.deepEqual(rows(second).length, 10);
  assert.match(second, /BULK 050/);
  assert.doesNotMatch(second, />Next</);
  const prev = new URLSearchParams(
    /href="(\?[^"]*)">Previous/.exec(second)?.[1].replaceAll('&amp;', '&'),
  );
  assert.equal(prev.get('zip'), '70815');
  assert.equal(prev.get('page'), '1');
});

test('a business page shows what we hold, its industry and its source credit', async () => {
  const [gift] = await db.query<{ id: number }>(
    "select id from business where name like 'OLD STATE%'",
  );
  const res = await app.request(`/businesses/${gift.id}`);
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.match(html, /<h1>OLD STATE CAPITOL GIFT SHOP<\/h1>/);
  assert.match(html, /225-272-9622/);
  assert.match(html, /<a href="http:\/\/shop\.example\/">/);
  assert.match(html, /453000/);
  assert.match(html, /1 MAIN ST/);
  assert.match(html, /City of Baton Rouge and Parish of East Baton Rouge, Open Data BR/);
  assert.match(html, /<a href="https:\/\/data\.brla\.gov\/d\/nx5f-3fxd">Business<\/a>/);

  const [reg] = await db.query<{ id: number }>(
    "select id from business where name = 'RABENHORST LIFE INS'",
  );
  const closed = await get(`/businesses/${reg.id}`);
  assert.match(closed, /closed/);
  assert.match(closed, /2020-05-01/);
  assert.match(
    closed,
    /524000, Insurance Carriers &amp; Related Activities, Finance and Insurance/,
  );
  assert.match(closed, /00000003/);
});

test('a website that is not http(s) is shown but never linked', async () => {
  const [nero] = await db.query<{ id: number }>("select id from business where name = 'CAFE NERO'");
  const html = await get(`/businesses/${nero.id}`);
  assert.match(html, /javascript:alert\(1\)/);
  assert.doesNotMatch(html, /href="javascript/);
});

test('a merged business links to the one it was merged into', async () => {
  const [from] = await db.query<{ id: number }>(
    "select id from business where name = 'CAFE DU MONDE'",
  );
  const [into] = await db.query<{ id: number }>("select id from business where name = 'CAFE NERO'");
  await db.query('update business set merged_into_id = $1 where id = $2', [into.id, from.id]);
  const html = await get(`/businesses/${from.id}`);
  assert.match(html, new RegExp(`Merged into <a href="/businesses/${into.id}">CAFE NERO</a>`));
  assert.doesNotMatch(
    await get('/businesses?q=cafe'),
    /CAFE DU MONDE/,
    'a duplicate leaves the search',
  );
  await db.query('update business set merged_into_id = null where id = $1', [from.id]);
});

test('a business that does not exist is a 404', async () => {
  assert.equal((await app.request('/businesses/999999')).status, 404);
  assert.equal((await app.request('/businesses/99999999999')).status, 404);
  assert.equal((await app.request('/businesses/abc')).status, 404);
});

test('odd input is harmless', async () => {
  // % and _ are plain characters in the search, not wildcards.
  assert.deepEqual(rows(await get('/businesses?q=%25')), ["O'BRIEN 100% PURE_BEER \\ CO"]);
  assert.deepEqual(rows(await get('/businesses?q=_')), ["O'BRIEN 100% PURE_BEER \\ CO"]);
  assert.deepEqual(rows(await get('/businesses?q=%5C')), ["O'BRIEN 100% PURE_BEER \\ CO"]);
  assert.deepEqual(rows(await get("/businesses?q=o'brien")), ["O'BRIEN 100% PURE_BEER \\ CO"]);
  for (const path of [
    "/businesses?q='; drop table business; --",
    '/businesses?q=%00',
    '/businesses?page=abc',
    '/businesses?page=-3',
    '/businesses?page=1e20',
    '/businesses?page=99999999999999999999',
    '/businesses?industry=abc',
    '/businesses?industry=99999999999',
    '/businesses?zip=%00%27',
    '/businesses?q=' + 'x'.repeat(5000),
    '/businesses?q=a&q=b&page=2&page=3&outside=yes',
  ]) {
    assert.equal((await app.request(path)).status, 200, path);
  }
  const [{ n }] = await db.query<{ n: number }>('select count(*) as n from business');
  assert.ok(n > 0, 'the table is still there');
  assert.deepEqual(
    rows(await get('/businesses?page=99999999999999999999')).length,
    50,
    'a huge page is page 1',
  );
});

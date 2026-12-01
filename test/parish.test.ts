import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { after, test } from 'node:test';
import { loadSamples } from '../src/migrate.ts';
import { importParish, parseCsv, type ParishRow } from '../src/parish.ts';
import { freshDb } from './helpers.ts';

const db = await freshDb();
after(() => db.close());

const sample = (name: string) => readFile(new URL(`../db/sample/${name}`, import.meta.url), 'utf8');

/** A registration as the API sends it, with every field the importer reads. */
function registration(fields: ParishRow = {}): ParishRow {
  return {
    taccount: '00000001',
    tname: 'ACME  SUPPLY ',
    tlegalname: 'ACME SUPPLY LLC',
    tacctlocation: '0001',
    location: 'Baton Rouge(EBR School Dist) 1701',
    topendate: '2015-03-02T00:00:00.000',
    tstatus: 'O',
    tclosedate: '',
    tnaic: '524000',
    naicname: 'Insurance Carriers & Related Activities',
    naicgroupname: 'Finance and Insurance',
    tfilingstatus: '121575',
    tphysicaladdress1: '2350 EMPIRE  AVE',
    tphysicalcity: 'BATON ROUGE',
    tphysicalstate: 'LA',
    tphysicalzipcode5: '70802',
    address_id: 'L',
    geolocation: '2350 EMPIRE AVE\nBATON ROUGE, LA 70802\n(30.44349, -91.18176)',
    ...fields,
  };
}

function business(fields: ParishRow = {}): ParishRow {
  return {
    business_name: 'OLD STATE CAPITOL GIFT SHOP',
    full_address: '100 NORTH BLVD',
    city: 'BATON ROUGE',
    zip: '70802',
    business_naics_code: '453000',
    phone_number: '',
    website: '',
    abc: 'No',
    address_id: '13',
    the_geom: 'POINT (-91.189033248821 30.446726128765)',
    home_based_business: 'Yes',
    ...fields,
  };
}

async function businesses() {
  return db.query<Record<string, unknown>>(
    'select b.*, i.naics_code, i.name as industry from business b left join industry i on i.id = b.industry_id order by b.id',
  );
}

test('the CSV reader reads quotes, doubled quotes and line breaks inside quotes', () => {
  const rows = parseCsv('﻿a,b,c\r\n"x, y","say ""hi""","one\r\ntwo"\r\n\r\n1,,3');
  assert.deepEqual(rows, [
    { a: 'x, y', b: 'say "hi"', c: 'one\r\ntwo' },
    { a: '1', b: '', c: '3' },
  ]);
  assert.deepEqual(parseCsv('a\n1'), [{ a: '1' }]);
  assert.deepEqual(parseCsv(''), []);
  assert.throws(() => parseCsv('a,b\n1'), /record 2 has 1 fields/);
  assert.throws(() => parseCsv('a\n"1'), /never ends/);
});

test('the CSV reader reads both sample files', async () => {
  const regs = parseCsv(await sample('registrations.csv'));
  const biz = parseCsv(await sample('businesses.csv'));
  assert.equal(regs.length, 2000);
  assert.equal(biz.length, 2000);
  assert.equal(Object.keys(regs[0]).length, 29);
  assert.equal(Object.keys(biz[0]).length, 12);
  // geolocation spans three lines on the first row.
  assert.equal(regs[0].geolocation, '2350 EMPIRE AVE\nBURBANK, CA 91504\n(34.1908, -118.33608)');
  assert.equal(new Set(regs.map((r) => r.taccount)).size, 2000);
  assert.equal(new Set(biz.map((r) => r.address_id)).size, 2000);
});

test('a registration is cleaned and loaded', async () => {
  const result = await importParish(db, [registration()], []);
  assert.deepEqual(result, { registrations: 1, businesses: 0, industries: 1 });
  const [b] = await businesses();
  assert.equal(b.account_number, '00000001');
  assert.equal(b.name, 'ACME SUPPLY');
  assert.equal(b.legal_name, 'ACME SUPPLY LLC');
  assert.equal(b.status, 'open');
  assert.equal(b.opened_on, '2015-03-02');
  assert.equal(b.closed_on, null);
  assert.equal(b.street, '2350 EMPIRE AVE');
  assert.equal(b.zip, '70802');
  assert.equal(b.address_id, '121575');
  assert.equal(b.latitude, 30.44349);
  assert.equal(b.longitude, -91.18176);
  assert.equal(b.in_parish, true);
  assert.equal(b.home_based, null);
  assert.equal(b.phone, null);
  assert.equal(b.naics_code, '524000');
  assert.equal(b.industry, 'Insurance Carriers & Related Activities');
});

test('a Business row is cleaned and loaded', async () => {
  await importParish(
    db,
    [],
    [business({ phone_number: ' 225-272-9622 ', website: 'http://x.org/' })],
  );
  const rows = await businesses();
  const b = rows[rows.length - 1];
  assert.equal(b.account_number, null);
  assert.equal(b.status, 'open');
  assert.equal(b.address_id, '13');
  assert.equal(b.latitude, 30.446726128765);
  assert.equal(b.longitude, -91.189033248821);
  assert.equal(b.phone, '225-272-9622');
  assert.equal(b.home_based, true);
  assert.equal(b.has_alcohol_licence, false);
  assert.equal(b.in_parish, true);
  assert.equal(b.industry, null, 'a code only the Business dataset uses has no name');
  assert.equal(b.naics_code, '453000');
});

test('the odd cases: closed, outside the parish, no point, bad code, filing number, ZIP+4', async () => {
  await importParish(
    db,
    [
      registration({
        taccount: '00000002',
        tstatus: 'C',
        tclosedate: '2007-12-31T00:00:00.000',
        location: 'Outside EBR Parish',
        geolocation: '1 MAIN ST\nBATON ROUGE, LA 70802',
        tnaic: '52400',
        tfilingstatus: 'N-25238',
        tphysicalzipcode5: '70802-1234',
      }),
      registration({
        taccount: '00000003',
        location: 'Outside Louisiana',
        geolocation: '(95, -91)',
      }),
      registration({ taccount: '00000004', tname: '', topendate: '2015-02-31T00:00:00.000' }),
    ],
    [business({ address_id: '14', business_naics_code: '5610003', home_based_business: '' })],
  );
  const by = Object.fromEntries(
    (await businesses()).map((b) => [b.account_number ?? b.address_id, b]),
  );
  assert.equal(by['00000002'].status, 'closed');
  assert.equal(by['00000002'].closed_on, '2007-12-31');
  assert.equal(by['00000002'].in_parish, false);
  assert.equal(by['00000002'].latitude, null);
  assert.equal(by['00000002'].industry_id, null);
  assert.equal(by['00000002'].address_id, 'N-25238');
  assert.equal(by['00000002'].zip, '70802');
  assert.equal(by['00000003'].in_parish, false);
  assert.equal(by['00000003'].latitude, null, 'a latitude over 90 is no point');
  assert.equal(
    by['00000004'].name,
    'ACME SUPPLY LLC',
    'the legal name stands in for a missing trade name',
  );
  assert.equal(by['00000004'].opened_on, null, 'February 31 is no day');
  assert.equal(by['14'].industry_id, null);
  assert.equal(by['14'].home_based, null);
});

test('the API JSON form: the_geom as GeoJSON', async () => {
  await importParish(
    db,
    [],
    [business({ address_id: '15', the_geom: { type: 'Point', coordinates: [-91.1, 30.4] } })],
  );
  const b = (await businesses()).find((row) => row.address_id === '15');
  assert.equal(b?.latitude, 30.4);
  assert.equal(b?.longitude, -91.1);
});

test('a row the database or the cleaner cannot take stops the whole import', async () => {
  const before = (await businesses()).length;
  await assert.rejects(
    importParish(
      db,
      [
        registration({ taccount: '00000010' }),
        registration({ taccount: '00000011', tstatus: 'X' }),
      ],
      [],
    ),
    /tstatus must be O or C/,
  );
  await assert.rejects(
    importParish(
      db,
      [registration({ taccount: '00000012' }), registration({ taccount: 'abc' })],
      [],
    ),
    /business_account_number_check/,
  );
  assert.equal((await businesses()).length, before, 'nothing was added');
});

test('running the import again adds nothing and updates what changed', async () => {
  const regs = [registration({ taccount: '00000020' })];
  const biz = [business({ address_id: '20' })];
  await importParish(db, regs, biz);
  const [{ n }] = await db.query<{ n: number }>('select count(*) as n from business');
  await db.query(
    "update business set merged_into_id = (select min(id) from business) where account_number = '00000020'",
  );
  regs[0] = registration({
    taccount: '00000020',
    tname: 'RENAMED',
    tstatus: 'C',
    tclosedate: '2020-01-01',
  });
  biz[0] = business({ address_id: '20', business_name: 'NEW NAME' });
  await importParish(db, regs, biz);
  const [{ after: n2 }] = await db.query<{ after: number }>(
    'select count(*) as after from business',
  );
  assert.equal(n2, n);
  const rows = await db.query<{ name: string; status: string; merged: boolean }>(
    "select name, status, merged_into_id is not null as merged from business where account_number = '00000020' or address_id = '20' order by name",
  );
  assert.deepEqual(rows, [
    { name: 'NEW NAME', status: 'open', merged: false },
    { name: 'RENAMED', status: 'closed', merged: true },
  ]);
  const [{ industries }] = await db.query<{ industries: number }>(
    "select count(*) as industries from industry where naics_code = '524000'",
  );
  assert.equal(industries, 1);
});

test('an industry keeps its name when the Business dataset later uses the code', async () => {
  await importParish(db, [], [business({ address_id: '30', business_naics_code: '524000' })]);
  const [row] = await db.query<{ name: string }>(
    "select name from industry where naics_code = '524000'",
  );
  assert.equal(row.name, 'Insurance Carriers & Related Activities');
});

test('the sample files load into a new database once, and are recorded', async () => {
  const fresh = await freshDb();
  const applied = await loadSamples(fresh);
  assert.deepEqual(applied.slice(-3), [
    'sample/registrations.csv',
    'sample/businesses.csv',
    'sample/generated',
  ]);
  const count = (sql: string) => fresh.query<{ n: number }>(sql).then(([r]) => r.n);
  assert.equal(await count('select count(*) as n from business'), 4000);
  assert.equal(
    await count('select count(*) as n from business where account_number is null'),
    2000,
  );
  assert.equal(await count('select count(*) as n from business where not in_parish'), 160);
  assert.equal(await count("select count(*) as n from business where status = 'closed'"), 1004);
  assert.equal(
    await count("select count(*) as n from schema_migrations where name like 'sample/%.csv'"),
    2,
  );
  assert.deepEqual(await loadSamples(fresh), [], 'a second run loads nothing');
  assert.equal(await count('select count(*) as n from business'), 4000);
  await fresh.close();
});

test('a code with no name takes the group of a named code in its 2-digit sector', async () => {
  const db = await freshDb();
  await importParish(
    db,
    [
      {
        taccount: '00000001',
        tname: 'A STORE',
        tstatus: 'O',
        tnaic: '452000',
        naicname: 'General Merchandise Stores',
        naicgroupname: 'Retail Trade',
      },
    ],
    [{ business_name: 'A SHOP', address_id: '7', business_naics_code: '453000' }],
  );
  const [row] = await db.query<{ group_name: string }>(
    "select group_name from industry where naics_code = '453000'",
  );
  assert.equal(row.group_name, 'Retail Trade');
  await db.close();
});

// Rows copied from what data.brla.gov really sent on 2026-11-17 (curl, $limit=3&$order=:id).
const apiRegistration = {
  taccount: '00338953',
  tname: 'GLASS ARTISTRY',
  tlegalname: 'KRISTY M KELLER',
  tacctlocation: '0009',
  location: 'Outside EBR Parish',
  tcontactperson: 'KELLER KRISTY M',
  topendate: '2017-12-31T00:00:00.000',
  tstatus: 'C',
  tclosedate: '2019-04-30T00:00:00.000',
  taccttype: '9999',
  typename: 'No Occupational License',
  tquickopen: 'False',
  tnaic: '444000',
  naicname: 'Building Material & Garden Equip & Supplies Dealer',
  naicgroupname: 'Retail Trade',
  tfilingstatus: '105257',
  tphysicaladdress1: '529 BURBRIDGE',
  tphysicalcity: 'PORT ALLEN',
  tphysicalstate: 'LA',
  tphysicalzipcode5: '70767',
  address_id: 'M',
  geolocation: {
    latitude: '30.46218',
    longitude: '-91.20642',
    human_address:
      '{"address": "529 BURBRIDGE", "city": "PORT ALLEN", "state": "LA", "zip": "70767"}',
  },
};
const apiRegistrationNoPoint = {
  taccount: '00001778',
  tname: 'AMERICAN MODERN HOME INSURANCE',
  tlegalname: 'AMERICAN MODERN HOME INSURANCE',
  location: 'Outside Louisiana',
  topendate: '1995-01-01T00:00:00.000',
  tstatus: 'O',
  tnaic: '524000',
  naicname: 'Insurance Carriers & Related Activities',
  naicgroupname: 'Finance and Insurance',
  tphysicaladdress1: 'P.O. BOX 5323',
  tphysicalcity: 'CINCINNATI',
  tphysicalstate: 'OH',
  tphysicalzipcode5: '45201',
  address_id: 'L',
  geolocation: {
    human_address:
      '{"address": "P.O. BOX 5323", "city": "CINCINNATI", "state": "OH", "zip": "45201"}',
  },
};
const apiBusiness = {
  business_name: '100 BLACK MEN OF METROPOLITAN BATON ROUGE',
  full_address: '2050 N FOSTER DR',
  city: 'BATON ROUGE',
  zip: '70806',
  business_naics_code: '813410',
  phone_number: '225-356-9444',
  website: 'http://100blackmenbr.org',
  abc: 'No',
  address_authority: 'BATON ROUGE',
  address_id: '52422',
  the_geom: { type: 'Point', coordinates: [-91.139358595984, 30.467363564781] },
  home_based_business: 'No',
};

test('rows as the API sends them: the point is an object in JSON, and may be missing', async () => {
  const api = await freshDb();
  await importParish(api, [apiRegistration, apiRegistrationNoPoint], [apiBusiness]);
  const rows = await api.query<Record<string, unknown>>(
    'select account_number, address_id, latitude, longitude, in_parish, phone, website from business order by id',
  );
  assert.deepEqual(rows, [
    {
      account_number: '00338953',
      address_id: '105257',
      latitude: 30.46218,
      longitude: -91.20642,
      in_parish: false,
      phone: null,
      website: null,
    },
    {
      account_number: '00001778',
      address_id: null,
      latitude: null,
      longitude: null,
      in_parish: false,
      phone: null,
      website: null,
    },
    {
      account_number: null,
      address_id: '52422',
      latitude: 30.467363564781,
      longitude: -91.139358595984,
      in_parish: true,
      phone: '225-356-9444',
      website: 'http://100blackmenbr.org',
    },
  ]);
  await api.close();
});

const history = (d: Awaited<ReturnType<typeof freshDb>>) =>
  d.query<{
    account_number: string;
    status: string;
    changed_on: string;
    account_id: number | null;
  }>(
    `select b.account_number, s.status, s.changed_on, s.account_id
     from status_change s join business b on b.id = s.business_id
     order by b.account_number, s.id`,
  );

test('the first load gives a registration an open row and, when closed, a closed row', async () => {
  const h = await freshDb();
  await importParish(h, [apiRegistration, apiRegistrationNoPoint, registration()], []);
  assert.deepEqual(await history(h), [
    { account_number: '00000001', status: 'open', changed_on: '2015-03-02', account_id: null },
    { account_number: '00001778', status: 'open', changed_on: '1995-01-01', account_id: null },
    { account_number: '00338953', status: 'open', changed_on: '2017-12-31', account_id: null },
    { account_number: '00338953', status: 'closed', changed_on: '2019-04-30', account_id: null },
  ]);
  await h.close();
});

test('an open date that is not known gives no open row, and the Business dataset gives no history', async () => {
  const h = await freshDb();
  await importParish(h, [registration({ topendate: '' })], [business()]);
  assert.deepEqual(await history(h), []);
  await h.close();
});

test('running the import again adds no status rows, and a changed status adds one', async () => {
  const h = await freshDb();
  const open = registration({ taccount: '00000007' });
  await importParish(h, [open], []);
  await importParish(h, [open], []);
  assert.equal((await history(h)).length, 1);

  // It closes: the row is dated the day the data says.
  const closed = registration({
    taccount: '00000007',
    tstatus: 'C',
    tclosedate: '2024-06-30T00:00:00.000',
  });
  await importParish(h, [closed], []);
  await importParish(h, [closed], []);
  assert.deepEqual(
    (await history(h)).map((r) => [r.status, r.changed_on]),
    [
      ['open', '2015-03-02'],
      ['closed', '2024-06-30'],
    ],
  );

  // It opens again: the data has no day for that, so the row is dated today.
  await importParish(h, [open], []);
  const today = new Date().toLocaleDateString('en-CA');
  assert.deepEqual(
    (await history(h)).map((r) => [r.status, r.changed_on]),
    [
      ['open', '2015-03-02'],
      ['closed', '2024-06-30'],
      ['open', today],
    ],
  );
  await h.close();
});

test('a registration stored before history existed gets its history on the next import', async () => {
  const h = await freshDb();
  await importParish(h, [registration({ taccount: '00000008' })], []);
  await h.exec('delete from status_change');
  await importParish(h, [registration({ taccount: '00000008' })], []);
  assert.equal((await history(h)).length, 1);
  await h.close();
});

test('what a curator changed survives a re-import, except the status', async () => {
  const h = await freshDb();
  await importParish(h, [registration({ taccount: '00000009' })], [business({ address_id: '9' })]);
  await h.exec(`update business set name = 'CURATOR NAME', legal_name = 'CURATOR LEGAL', home_based = true, street = '1 NEW ST', zip = '70801',
    phone = '225-000-0000', website = 'http://curator.example', industry_id = null,
    edited_at = now() where account_number = '00000009' or address_id = '9'`);
  await importParish(
    h,
    [
      registration({
        taccount: '00000009',
        tstatus: 'C',
        tclosedate: '2023-01-31T00:00:00.000',
        tname: 'IMPORT NAME',
        legal_name: 'x',
        tlegalname: 'NEW LEGAL NAME',
      }),
    ],
    [business({ address_id: '9', business_name: 'IMPORT NAME', phone_number: '225-111-1111' })],
  );
  const rows = await h.query<Record<string, unknown>>(
    `select name, legal_name, home_based, street, zip, phone, website, industry_id, status, closed_on
     from business where account_number = '00000009' or address_id = '9' order by id`,
  );
  assert.deepEqual(rows[0], {
    name: 'CURATOR NAME',
    legal_name: 'CURATOR LEGAL',
    home_based: true,
    street: '1 NEW ST',
    zip: '70801',
    phone: '225-000-0000',
    website: 'http://curator.example',
    industry_id: null,
    status: 'closed',
    closed_on: '2023-01-31',
  });
  assert.equal(rows[1].name, 'CURATOR NAME');
  assert.equal(rows[1].phone, '225-000-0000');
  assert.equal((await history(h)).at(-1)?.status, 'closed');
  await h.close();
});

test('a re-import keeps an opening date a curator corrected, but not one nobody edited', async () => {
  const h = await freshDb();
  const rows = [registration({ taccount: '00000010' }), registration({ taccount: '00000011' })];
  await importParish(h, rows, []);
  await h.exec(
    `update business set opened_on = '2016-04-05', edited_at = now() where account_number = '00000010'`,
  );
  await h.exec(`update business set opened_on = '2016-04-05' where account_number = '00000011'`);
  await importParish(h, rows, []);
  const got = await h.query<{ account_number: string; opened_on: string }>(
    `select account_number, opened_on from business
     where account_number in ('00000010', '00000011') order by account_number`,
  );
  assert.deepEqual(
    got.map((r) => r.opened_on),
    ['2016-04-05', '2015-03-02'],
  );
  await h.close();
});

test('more rows than one batch load fully, and a key that repeats keeps its last row', async () => {
  const h = await freshDb();
  // Each row has its own address and ZIP, so no pair of them looks like a duplicate.
  const many = Array.from({ length: 2500 }, (_, i) =>
    registration({
      taccount: String(i + 1).padStart(8, '0'),
      tname: `SHOP ${i + 1}`,
      tfilingstatus: String(i + 1),
      tphysicalzipcode5: String(10000 + i),
    }),
  );
  many.push(registration({ taccount: '00000001', tname: 'SHOP ONE AGAIN' }));
  const result = await importParish(h, many, []);
  assert.equal(result.registrations, 2501, 'counts every row it was given');
  const [{ n }] = await h.query<{ n: number }>('select count(*) as n from business');
  assert.equal(n, 2500);
  const [{ name }] = await h.query<{ name: string }>(
    "select name from business where account_number = '00000001'",
  );
  assert.equal(name, 'SHOP ONE AGAIN');
  assert.equal((await history(h)).length, 2500);
  await h.close();
});

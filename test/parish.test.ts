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

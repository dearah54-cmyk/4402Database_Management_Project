import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { importFromApi } from '../src/import.ts';
import { freshDb } from './helpers.ts';

const db = await freshDb();
after(() => db.close());

// Rows shaped as data.brla.gov sends them (compare test/parish.test.ts, which has whole real rows).
const registrations = Array.from({ length: 5 }, (_, i) => ({
  taccount: String(i + 1).padStart(8, '0'),
  tname: `REGISTERED SHOP ${i + 1}`,
  tlegalname: `REGISTERED SHOP ${i + 1} LLC`,
  location: 'Baton Rouge(EBR School Dist) 1701',
  topendate: '2015-03-02T00:00:00.000',
  tstatus: i === 4 ? 'C' : 'O',
  ...(i === 4 && { tclosedate: '2020-05-31T00:00:00.000' }),
  tnaic: '524000',
  naicname: 'Insurance Carriers & Related Activities',
  naicgroupname: 'Finance and Insurance',
  tfilingstatus: String(1000 + i),
  tphysicaladdress1: `${i + 1} EMPIRE AVE`,
  tphysicalcity: 'BATON ROUGE',
  tphysicalstate: 'LA',
  tphysicalzipcode5: '70802',
  geolocation: { latitude: '30.44349', longitude: '-91.18176', human_address: '{}' },
}));
const businesses = Array.from({ length: 3 }, (_, i) => ({
  business_name: `LISTED SHOP ${i + 1}`,
  full_address: `${i + 1} NORTH BLVD`,
  city: 'BATON ROUGE',
  zip: '70802',
  business_naics_code: '453000',
  address_id: String(2000 + i),
  the_geom: { type: 'Point', coordinates: [-91.189, 30.446] },
  home_based_business: 'No',
}));

/** A stand-in for fetch that serves the two lists a page at a time, like the API, and remembers every address it was asked for. */
function fakeApi(asked: string[] = []) {
  const fake = async (input: string | URL | Request) => {
    const url = String(input);
    asked.push(url);
    const rows = url.includes('/xw6s-bcqm.json') ? registrations : businesses;
    const { searchParams } = new URL(url);
    const offset = Number(searchParams.get('$offset'));
    const limit = Number(searchParams.get('$limit'));
    return new Response(JSON.stringify(rows.slice(offset, offset + limit)));
  };
  return fake as typeof fetch;
}

const count = async (sql: string) =>
  (await db.query<{ n: number }>(sql).then(([row]) => row.n)) as number;

test('it reads every page of both datasets and saves them', async () => {
  const asked: string[] = [];
  const lines: string[] = [];
  const totals = await importFromApi(db, {
    fetch: fakeApi(asked),
    log: (line) => lines.push(line),
    pageSize: 2,
  });
  assert.deepEqual(totals, { registrations: 5, businesses: 3, industries: 2, statusChanges: 6 });
  // 5 registrations: pages of 2, 2 and 1 (short, so the last). 3 businesses: pages of 2 and 1.
  assert.deepEqual(
    asked.map((a) => a.replace('https://data.brla.gov/resource/', '')),
    [
      'xw6s-bcqm.json?$limit=2&$offset=0&$order=:id',
      'xw6s-bcqm.json?$limit=2&$offset=2&$order=:id',
      'xw6s-bcqm.json?$limit=2&$offset=4&$order=:id',
      'nx5f-3fxd.json?$limit=2&$offset=0&$order=:id',
      'nx5f-3fxd.json?$limit=2&$offset=2&$order=:id',
    ],
  );
  assert.equal(lines.length, 7, 'a line per page, then Saving and the totals');
  assert.match(lines[2], /registrations: page 3, 1 rows \(5 so far\)/);
  assert.match(lines.at(-1) ?? '', /Saved 5 registrations and 3 businesses/);
  assert.equal(await count('select count(*) as n from business'), 8);
  assert.equal(await count("select count(*) as n from business where status = 'closed'"), 1);
  assert.equal(await count('select count(*) as n from business where latitude is not null'), 8);
});

test('a dataset that ends exactly on a full page ends on the empty page after it', async () => {
  const asked: string[] = [];
  await importFromApi(db, { fetch: fakeApi(asked), log: () => {}, pageSize: 3 });
  assert.equal(asked.filter((a) => a.includes('nx5f-3fxd')).length, 2);
});

test('running it again changes nothing', async () => {
  const before = [
    await count('select count(*) as n from business'),
    await count('select count(*) as n from status_change'),
    await count('select count(*) as n from industry'),
  ];
  const totals = await importFromApi(db, { fetch: fakeApi(), log: () => {} });
  assert.equal(totals.statusChanges, 0);
  assert.deepEqual(
    [
      await count('select count(*) as n from business'),
      await count('select count(*) as n from status_change'),
      await count('select count(*) as n from industry'),
    ],
    before,
  );
});

test('a registration that closes in the API closes here, with a status row', async () => {
  const was = registrations[0].tstatus;
  registrations[0] = { ...registrations[0], tstatus: 'C', tclosedate: '2026-01-15T00:00:00.000' };
  const totals = await importFromApi(db, { fetch: fakeApi(), log: () => {} });
  assert.equal(totals.statusChanges, 1);
  const [row] = await db.query<{ status: string; changed_on: string }>(
    `select s.status, s.changed_on from status_change s join business b on b.id = s.business_id
     where b.account_number = '00000001' order by s.id desc limit 1`,
  );
  assert.deepEqual(row, { status: 'closed', changed_on: '2026-01-15' });
  assert.equal(was, 'O');
});

test('a network that is down gives a plain sentence and saves nothing', async () => {
  const before = await count('select count(*) as n from business');
  const down = (async () => {
    throw new TypeError('fetch failed');
  }) as typeof fetch;
  await assert.rejects(
    importFromApi(db, { fetch: down, log: () => {} }),
    /Could not read the registrations from the parish API \(fetch failed\)\. Check the network and try again\. Nothing was saved\./,
  );
  assert.equal(await count('select count(*) as n from business'), before);
});

test('an API that answers with an error, or with something that is not a list, is refused', async () => {
  const busy = (async () => new Response('busy', { status: 503 })) as typeof fetch;
  await assert.rejects(importFromApi(db, { fetch: busy, log: () => {} }), /the API answered 503/);
  const odd = (async () => new Response('{"error": true}')) as typeof fetch;
  await assert.rejects(
    importFromApi(db, { fetch: odd, log: () => {} }),
    /did not send a list of registrations/,
  );
  // The second dataset can fail too, and the first one's rows are still not saved.
  const second = (async (input: string | URL | Request) =>
    String(input).includes('nx5f')
      ? new Response('nope', { status: 500 })
      : fakeApi()(input)) as typeof fetch;
  await assert.rejects(importFromApi(db, { fetch: second, log: () => {} }), /businesses.*500/);
});

test('a business from the Business dataset that a curator closed stays closed after a re-import', async () => {
  await db.exec(
    `update business set status = 'closed', closed_on = '2026-11-02', edited_at = now()
     where address_id = '2000' and account_number is null`,
  );
  await importFromApi(db, { fetch: fakeApi(), log: () => {} });
  const [row] = await db.query<{ status: string; closed_on: string }>(
    "select status, closed_on from business where address_id = '2000' and account_number is null",
  );
  assert.deepEqual(row, { status: 'closed', closed_on: '2026-11-02' });
});

test('a re-import after a curator reopens a registration adds no repeated status row', async () => {
  // Registration 5 is closed in the data, so the import closes it again.
  await db.exec(
    `update business set status = 'open', closed_on = null, edited_at = now()
     where account_number = '00000005'`,
  );
  await db.exec(
    `insert into status_change (business_id, status, changed_on)
     select id, 'open', '2026-11-17' from business where account_number = '00000005'`,
  );
  await importFromApi(db, { fetch: fakeApi(), log: () => {} });
  const repeated = await db.query(
    `select business_id from status_change group by business_id, status, changed_on having count(*) > 1`,
  );
  assert.equal(repeated.length, 0);
  // The import closed it again, so its history must end on closed, dated no earlier than the reopening.
  const [newest] = await db.query<{ status: string; changed_on: string }>(
    `select s.status, s.changed_on::text as changed_on from status_change s
     join business b on b.id = s.business_id
     where b.account_number = '00000005' order by s.changed_on desc, s.id desc limit 1`,
  );
  assert.equal(newest.status, 'closed');
  assert.ok(newest.changed_on >= '2026-11-17', newest.changed_on);
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { asUser, type Db } from '../src/db.ts';
import { generateData } from '../src/generate.ts';
import { freshDb } from './helpers.ts';

const TABLES = [
  'account',
  'suggestion',
  'claim',
  'business_hours',
  'service',
  'workspace',
  'lead_list',
  'lead',
  'note',
  'api_key',
  'api_request',
];

/** A database with the five sample people and 200 businesses, ready for generateData. */
async function database(): Promise<Db> {
  const db = await freshDb();
  await db.exec(`
    insert into account (name, email, role) values
      ('Cora Lee', 'cora@example.com', 'curator'),
      ('Cam Boudreaux', 'cam@example.com', 'contributor'),
      ('Olive Landry', 'olive@example.com', 'owner'),
      ('Sam Thibodeaux', 'sam@example.com', 'seller'),
      ('Devin Fontenot', 'devin@example.com', 'developer');
    insert into business (source_id, account_number, name, status, in_parish)
      select (select min(id) from source), n::text, 'Shop ' || n, 'open', true
      from generate_series(1, 200) n;`);
  return db;
}

/** Every generated row of every table as text, so two runs can be compared byte for byte. */
async function everyRow(db: Db): Promise<string> {
  const rows: Record<string, unknown[]> = {};
  for (const table of TABLES) rows[table] = await db.query(`select * from ${table} order by id`);
  return JSON.stringify(rows);
}

const count = async (db: Db, sql: string) =>
  (await db.query<{ n: number }>(`select count(*) as n from ${sql}`))[0].n;

test('the same seed writes exactly the same rows, a different seed does not', async () => {
  const runs: string[] = [];
  for (const seed of [7, 7, 8]) {
    const db = await database();
    await generateData(db, { seed });
    runs.push(await everyRow(db));
    await db.close();
  }
  assert.equal(runs[0], runs[1]);
  assert.notEqual(runs[0], runs[2]);
});

test('the default seed is 4402', async () => {
  const runs: string[] = [];
  for (const options of [undefined, { seed: 4402 }]) {
    const db = await database();
    await generateData(db, options);
    runs.push(await everyRow(db));
    await db.close();
  }
  assert.equal(runs[0], runs[1]);
});

test('every table gets rows, with about six more people of each role', async () => {
  const db = await database();
  await generateData(db);
  for (const table of TABLES) assert.ok((await count(db, table)) > 0, table);
  const roles = await db.query<{ role: string; n: number }>(
    'select role, count(*) as n from account group by role order by role',
  );
  assert.deepEqual(
    roles.map((r) => [r.role, r.n]),
    [
      ['contributor', 7],
      ['curator', 7],
      ['developer', 7],
      ['owner', 7],
      ['seller', 7],
    ],
  );
  assert.equal(await count(db, "account where email not like '%@example.com'"), 0);
  await db.close();
});

test('suggestions and claims have every status, and are decided by a curator', async () => {
  const db = await database();
  await generateData(db);
  for (const table of ['suggestion', 'claim']) {
    const statuses = await db.query<{ status: string }>(
      `select distinct status from ${table} order by status`,
    );
    assert.deepEqual(
      statuses.map((s) => s.status),
      ['approved', 'pending', 'rejected'],
      table,
    );
    assert.equal(
      await count(
        db,
        `${table} t left join account a on a.id = t.decided_by_id
         where t.decided_by_id is not null and a.role <> 'curator'`,
      ),
      0,
    );
  }
  // Every third suggestion is a new business.
  assert.ok((await count(db, 'suggestion where business_id is null')) > 0);
  await db.close();
});

test('each approved claim has hours on most weekdays and two or three services', async () => {
  const db = await database();
  await generateData(db);
  const approved = await db.query<{ business_id: number; days: number; services: number }>(
    `select c.business_id,
            (select count(*) from business_hours h where h.business_id = c.business_id) as days,
            (select count(*) from service s where s.business_id = c.business_id) as services
     from claim c where c.status = 'approved'`,
  );
  assert.ok(approved.length >= 7, 'every owner has one');
  for (const row of approved) {
    assert.ok(row.days === 5 || row.days === 6, `hours for business ${row.business_id}`);
    assert.ok(row.services === 2 || row.services === 3, `services for business ${row.business_id}`);
  }
  // Only approved claims make hours.
  assert.equal(
    await count(db, 'business_hours'),
    approved.reduce((sum, r) => sum + r.days, 0),
  );
  await db.close();
});

test('every seller has a workspace, lists, and leads at every stage', async () => {
  const db = await database();
  await generateData(db);
  const sellers = await db.query<{ id: number }>("select id from account where role = 'seller'");
  assert.equal(sellers.length, 7);
  for (const { id } of sellers) {
    const [lists, stages, workspaces] = await asUser(db, id, async (tx) => [
      await tx.query<{ n: number }>('select count(*) as n from lead_list'),
      await tx.query<{ stage: string }>('select distinct stage from lead order by stage'),
      await tx.query<{ n: number }>('select count(*) as n from workspace'),
    ]);
    assert.equal(workspaces[0].n, 1);
    assert.ok(lists[0].n === 2 || lists[0].n === 3);
    assert.deepEqual(
      stages.map((s) => s.stage),
      ['contacted', 'lost', 'new', 'proposal', 'qualified', 'won'],
    );
  }
  assert.ok((await count(db, 'note')) > 0);
  await db.close();
});

test('every developer has one or two keys in the br_ format, one key is revoked, and calls fall in November 2026', async () => {
  const db = await database();
  await generateData(db);
  const keys = await db.query<{
    account_id: number;
    key_hash: string;
    key_prefix: string;
    revoked_at: string | null;
  }>('select account_id, key_hash, key_prefix, revoked_at from api_key order by id');
  assert.equal(new Set(keys.map((k) => k.account_id)).size, 7);
  assert.ok(keys.length > 7 && keys.length <= 14);
  for (const key of keys) {
    assert.match(key.key_hash, /^[0-9a-f]{64}$/);
    assert.match(key.key_prefix, /^br_[0-9a-f]{5}$/);
  }
  assert.equal(keys.filter((k) => k.revoked_at).length, 1);
  assert.equal(
    await count(
      db,
      `api_request where requested_at < '2026-11-01T00:00:00Z' or requested_at >= '2026-12-01T00:00:00Z'`,
    ),
    0,
  );
  // A revoked key makes no call after it was revoked, and none before it was made.
  assert.equal(
    await count(
      db,
      `api_request r join api_key k on k.id = r.api_key_id
       where r.requested_at >= coalesce(k.revoked_at, 'infinity') or r.requested_at < k.created_at`,
    ),
    0,
  );
  // Some calls fail, most work.
  assert.ok((await count(db, 'api_request where status >= 400')) > 0);
  // A path goes with a status the API really gives it: page 0 is a 400, no such business a 404.
  assert.equal(
    await count(
      db,
      `api_request where (status = 400) <> (path = '/api/businesses?page=0')
         or (status = 404) <> (path = '/api/businesses/999999999')`,
    ),
    0,
  );
  assert.ok(
    (await count(db, 'api_request where status = 200')) > (await count(db, 'api_request')) / 2,
  );
  await db.close();
});

test('each sample person has something to see', async () => {
  const db = await database();
  await generateData(db);
  const id = async (email: string) =>
    (await db.query<{ id: number }>('select id from account where email = $1', [email]))[0].id;
  const [cam, olive, sam, devin, cora] = await Promise.all(
    ['cam', 'olive', 'sam', 'devin', 'cora'].map((name) => id(`${name}@example.com`)),
  );
  assert.ok((await count(db, `suggestion where account_id = ${cam}`)) > 0);
  assert.equal(await count(db, `claim where account_id = ${olive} and status = 'approved'`), 1);
  assert.ok(
    (await count(
      db,
      `business_hours where business_id in (select business_id from claim where account_id = ${olive})`,
    )) > 0,
  );
  assert.ok(
    (await count(
      db,
      `service where business_id in (select business_id from claim where account_id = ${olive})`,
    )) > 0,
  );
  const decided = `decided_by_id = ${cora}`;
  assert.ok(
    (await count(db, `suggestion where ${decided}`)) + (await count(db, `claim where ${decided}`)) >
      0,
  );
  // The seller and the developer see their rows the way the screens will: through asUser.
  const seen = (account: number, table: string) =>
    asUser(
      db,
      account,
      async (tx) => (await tx.query<{ n: number }>(`select count(*) as n from ${table}`))[0].n,
    );
  assert.ok((await seen(sam, 'lead_list')) >= 2);
  assert.ok((await seen(sam, 'lead')) > 0);
  assert.ok((await seen(sam, 'note')) > 0);
  assert.ok((await seen(devin, 'api_key')) > 0);
  assert.ok((await seen(devin, 'api_request')) > 0);
  await db.close();
});

test('scale makes a smaller or larger set', async () => {
  const sizes: number[] = [];
  for (const scale of [0.2, 1, 2]) {
    const db = await database();
    await generateData(db, { scale });
    sizes.push(await count(db, 'lead'));
    if (scale === 0.2) assert.equal(await count(db, 'account'), 10);
    await db.close();
  }
  assert.ok(sizes[0] < sizes[1] && sizes[1] < sizes[2], sizes.join(', '));
});

test('with no businesses there is nothing to build on, and nothing is written', async () => {
  const db = await freshDb();
  await assert.rejects(generateData(db), /There are no businesses/);
  assert.equal(await count(db, 'account'), 0);
  await db.close();
});

test('an approved suggestion is applied to its business', async () => {
  const db = await database();
  await generateData(db);
  // Every approved fix is on its business, and the business shows it was edited.
  assert.equal(
    await count(
      db,
      `suggestion s join business b on b.id = s.business_id
       where s.status = 'approved'
         and (b.edited_at is null
           or (s.proposed ? 'phone' and b.phone is distinct from s.proposed->>'phone')
           or (s.proposed ? 'website' and b.website is distinct from s.proposed->>'website')
           or (s.proposed ? 'street' and b.street is distinct from s.proposed->>'street'))`,
    ),
    0,
  );
  assert.ok(
    (await count(db, "suggestion where status = 'approved' and business_id is not null")) > 0,
  );
  // Approving a new business would add a row, and the sample data keeps the parish's rows only.
  assert.equal(await count(db, "suggestion where status = 'approved' and business_id is null"), 0);
  await db.close();
});

test('the API calls use only paths and statuses the API can log', async () => {
  const db = await database();
  await generateData(db);
  const statuses = await db.query<{ status: number }>(
    'select distinct status from api_request order by status',
  );
  assert.deepEqual(
    statuses.map((s) => s.status),
    [200, 400, 404, 500],
  );
  assert.equal(await count(db, "api_request where path like '/api/industries%'"), 0);
  await db.close();
});

test('every note is dated after its lead', async () => {
  const db = await database();
  await generateData(db);
  assert.equal(
    await count(db, 'note n join lead l on l.id = n.lead_id where n.created_at < l.created_at'),
    0,
  );
  await db.close();
});

test('a scale with too many people for the list of names is refused', async () => {
  const db = await database();
  await assert.rejects(generateData(db, { scale: 11 }), /scale is too big/);
  assert.equal(await count(db, 'account'), 5);
  await db.close();
});

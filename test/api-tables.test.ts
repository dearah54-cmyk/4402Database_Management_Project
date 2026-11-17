import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { asUser, brokenConstraint } from '../src/db.ts';
import { hashApiKey, newApiKey } from '../src/keys.ts';
import { freshDb } from './helpers.ts';

const db = await freshDb();
after(() => db.close());

async function addDeveloper(name: string): Promise<number> {
  const [row] = await db.query<{ id: number }>(
    "insert into account (name, email, role) values ($1, $2, 'developer') returning id",
    [name, `${name}@test.example`],
  );
  return row.id;
}
const [dana, dave] = [await addDeveloper('Dana'), await addDeveloper('Dave')];

/** Makes a key for a developer through asUser, as the developer's own screen does. Returns the whole key and its row id. */
async function makeKey(developer: number, name: string) {
  const made = newApiKey();
  const [row] = await asUser(db, developer, (tx) =>
    tx.query<{ id: number }>(
      'insert into api_key (account_id, name, key_hash, key_prefix) values ($1, $2, $3, $4) returning id',
      [developer, name, made.hash, made.prefix],
    ),
  );
  return { ...made, id: row.id };
}
const danaKey = await makeKey(dana, 'laptop');
const daveKey = await makeKey(dave, 'server');

const refusedBy = (sql: string, params: unknown[]) =>
  db.query(sql, params).then(
    () => 'none',
    (err) => brokenConstraint(err) ?? String(err),
  );

test('a developer sees, renames and revokes only their own keys through asUser', async () => {
  const names = (id: number) =>
    asUser(db, id, (tx) => tx.query('select name from api_key order by id'));
  assert.deepEqual(await names(dana), [{ name: 'laptop' }]);
  assert.deepEqual(await names(dave), [{ name: 'server' }]);

  // Dave cannot touch Dana's key.
  const touched = await asUser(db, dave, async (tx) => [
    await tx.query('update api_key set revoked_at = now() where id = $1 returning id', [
      danaKey.id,
    ]),
    await tx.query("update api_key set name = 'mine' where id = $1 returning id", [danaKey.id]),
    await tx.query('delete from api_key where id = $1 returning id', [danaKey.id]),
  ]);
  assert.deepEqual(touched, [[], [], []]);
  // Nor can he make a key for her.
  await assert.rejects(
    asUser(db, dave, (tx) =>
      tx.query(
        "insert into api_key (account_id, name, key_hash, key_prefix) values ($1, 'forged', $2, 'br_12345')",
        [dana, hashApiKey('forged')],
      ),
    ),
    /row-level security/,
  );

  // Dana revokes her own: the row stays, with its time.
  const [revoked] = await asUser(db, dana, (tx) =>
    tx.query<{ revoked: boolean }>(
      'update api_key set revoked_at = now() where id = $1 returning revoked_at is not null as revoked',
      [danaKey.id],
    ),
  );
  assert.equal(revoked.revoked, true);
  assert.deepEqual(await names(dana), [{ name: 'laptop' }], 'a revoked key is still listed');
  await db.query('update api_key set revoked_at = null where id = $1', [danaKey.id]);
});

test('the API finds a key by its hash with the plain connection, which sees every key', async () => {
  const [found] = await db.query<{ id: number; account_id: number; revoked_at: string | null }>(
    'select id, account_id, revoked_at from api_key where key_hash = $1',
    [hashApiKey(daveKey.key)],
  );
  assert.deepEqual(found, { id: daveKey.id, account_id: dave, revoked_at: null });
  assert.equal((await db.query('select id from api_key')).length, 2);
  assert.deepEqual(
    await db.query('select id from api_key where key_hash = $1', [hashApiKey('br_wrong')]),
    [],
  );
});

test('a key row holds a hash and an 8-character prefix, and the hash is unique', async () => {
  const row = {
    account_id: dana,
    name: 'another',
    key_hash: hashApiKey('x'),
    key_prefix: 'br_abcde',
  };
  const insert = (r: typeof row) =>
    refusedBy(
      'insert into api_key (account_id, name, key_hash, key_prefix) values ($1, $2, $3, $4)',
      [r.account_id, r.name, r.key_hash, r.key_prefix],
    );
  assert.equal(await insert(row), 'none');
  assert.equal(await insert(row), 'api_key_key_hash_key', 'the same hash twice');
  const fresh = { ...row, key_hash: hashApiKey('y') };
  assert.equal(await insert({ ...fresh, key_hash: 'not a hash' }), 'api_key_key_hash_check');
  assert.equal(
    await insert({ ...fresh, key_hash: 'ABCDEF'.repeat(11).slice(0, 64) }),
    'api_key_key_hash_check',
    'lowercase hex only',
  );
  assert.equal(await insert({ ...fresh, key_prefix: 'br_' }), 'api_key_key_prefix_check');
  assert.equal(await insert({ ...fresh, name: '' }), 'api_key_name_check');
  assert.equal(await insert({ ...fresh, account_id: 999999 }), 'api_key_account_id_fkey');
});

test("every call is a row, and a key's usage is a count by its id and time", async () => {
  const log = (id: number, path: string, status: number, at = '2026-11-01T12:00:00Z') =>
    refusedBy(
      'insert into api_request (api_key_id, path, status, requested_at) values ($1, $2, $3, $4)',
      [id, path, status, at],
    );
  assert.equal(await log(danaKey.id, '/api/businesses/1', 200), 'none');
  assert.equal(await log(danaKey.id, '/api/businesses/2', 404, '2026-11-02T12:00:00Z'), 'none');
  assert.equal(await log(daveKey.id, '/api/businesses', 200), 'none');
  assert.equal(await log(danaKey.id, '/api/businesses', 99), 'api_request_status_check');
  assert.equal(await log(danaKey.id, '/api/businesses', 600), 'api_request_status_check');
  assert.equal(await log(999999, '/api/businesses', 200), 'api_request_api_key_id_fkey');
  assert.equal(
    await refusedBy('insert into api_request (api_key_id, status) values ($1, 200)', [danaKey.id]),
    'api_request_path_not_null',
  );

  const [usage] = await db.query<{ calls: number }>(
    "select count(*) as calls from api_request where api_key_id = $1 and requested_at >= '2026-11-01' and requested_at < '2026-11-02'",
    [danaKey.id],
  );
  assert.equal(usage.calls, 1);
  // The time defaults to now.
  await db.query("insert into api_request (api_key_id, path, status) values ($1, '/api/x', 200)", [
    danaKey.id,
  ]);
  const [recent] = await db.query<{ n: number }>(
    "select count(*) as n from api_request where api_key_id = $1 and requested_at > now() - interval '1 minute'",
    [danaKey.id],
  );
  assert.equal(recent.n, 1);
});

test('a developer counts calls through their own keys only', async () => {
  const [mine] = await asUser(db, dave, (tx) =>
    tx.query<{ calls: number }>(
      'select count(*) as calls from api_request r join api_key k on k.id = r.api_key_id',
    ),
  );
  assert.equal(mine.calls, 1, "Dave sees his one call, not the calls on Dana's key");
});

test('a developer sees, adds and deletes only the calls on their own keys through asUser', async () => {
  const calls = (key: number) =>
    db.query<{ n: number }>('select count(*) as n from api_request where api_key_id = $1', [key]);
  const [{ n: before }] = await calls(danaKey.id);
  assert.ok(before > 0);
  await db.query(
    "insert into api_request (api_key_id, path, status) values ($1, '/api/secret?q=Dana', 200)",
    [danaKey.id],
  );

  const daves = await asUser(db, dave, (tx) => tx.query('select path from api_request'));
  assert.deepEqual(daves, [{ path: '/api/businesses' }], "Dave sees his own call, not Dana's");
  await assert.rejects(
    asUser(db, dave, (tx) =>
      tx.query(
        "insert into api_request (api_key_id, path, status) values ($1, '/api/forged', 200)",
        [danaKey.id],
      ),
    ),
    /row-level security/,
  );
  assert.deepEqual(
    await asUser(db, dave, (tx) =>
      tx.query('delete from api_request where api_key_id = $1 returning id', [danaKey.id]),
    ),
    [],
  );
  assert.deepEqual(
    await calls(danaKey.id),
    [{ n: before + 1 }],
    "Dana's calls are all still there",
  );
  // Dana sees her own call.
  const danas = await asUser(db, dana, (tx) =>
    tx.query('select path from api_request where path like $1', ['%Dana%']),
  );
  assert.deepEqual(danas, [{ path: '/api/secret?q=Dana' }]);
  await db.query("delete from api_request where path like '%Dana%'");
});

test('the usage count has an index on the key and the time', async () => {
  const [index] = await db.query<{ indexdef: string }>(
    "select indexdef from pg_indexes where indexname = 'api_request_key_time'",
  );
  assert.match(index.indexdef, /\(api_key_id, requested_at\)/);
});

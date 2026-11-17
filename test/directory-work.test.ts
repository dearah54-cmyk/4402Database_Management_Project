import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { brokenConstraint } from '../src/db.ts';
import { freshDb } from './helpers.ts';

const db = await freshDb();
after(() => db.close());

async function addAccount(name: string, role: string): Promise<number> {
  const [row] = await db.query<{ id: number }>(
    'insert into account (name, email, role) values ($1, $2, $3) returning id',
    [name, `${name}@test.example`, role],
  );
  return row.id;
}
async function addBusiness(name: string): Promise<number> {
  const [row] = await db.query<{ id: number }>(
    "insert into business (source_id, name, status, in_parish, address_id) values (1, $1, 'open', true, $1) returning id",
    [name],
  );
  return row.id;
}
const curator = await addAccount('Cora', 'curator');
const contributor = await addAccount('Cam', 'contributor');
const owner = await addAccount('Olive', 'owner');
const cafe = await addBusiness('CAFE');
const bakery = await addBusiness('BAKERY');

/** The name of the rule that refuses this insert, or 'none' when the row goes in. */
async function refusedBy(table: string, row: Record<string, unknown>): Promise<string> {
  const names = Object.keys(row);
  try {
    await db.query(
      `insert into ${table} (${names.join(', ')}) values (${names.map((_, i) => `$${i + 1}`).join(', ')})`,
      Object.values(row),
    );
    return 'none';
  } catch (err) {
    return brokenConstraint(err) ?? String(err);
  }
}

test('a status change needs a business and a real status; the import leaves the account empty', async () => {
  const change = { business_id: cafe, status: 'closed', changed_on: '2026-01-15' };
  assert.equal(await refusedBy('status_change', change), 'none');
  assert.equal(await refusedBy('status_change', { ...change, account_id: curator }), 'none');
  assert.equal(
    await refusedBy('status_change', { ...change, status: 'gone' }),
    'status_change_status_check',
  );
  assert.equal(
    await refusedBy('status_change', { ...change, business_id: 999999 }),
    'status_change_business_id_fkey',
  );
  assert.equal(
    await refusedBy('status_change', { ...change, changed_on: null }),
    'status_change_changed_on_not_null',
  );
});

test('a suggestion starts pending and holds its changes as a JSON object', async () => {
  const fix = {
    account_id: contributor,
    business_id: cafe,
    proposed: JSON.stringify({ phone: '225-555-0100' }),
  };
  assert.equal(await refusedBy('suggestion', fix), 'none');
  const [saved] = await db.query<{ status: string; decided_at: string | null }>(
    'select status, decided_at from suggestion',
  );
  assert.deepEqual(saved, { status: 'pending', decided_at: null });
  // A suggestion for a new business has no business yet.
  assert.equal(await refusedBy('suggestion', { ...fix, business_id: null }), 'none');
  assert.equal(await refusedBy('suggestion', { ...fix, note: 'The sign says so' }), 'none');
  // A list, a text, a number and an object with no change are no fix.
  for (const notAFix of ['[1]', '"text"', '5', '{}']) {
    assert.equal(
      await refusedBy('suggestion', { ...fix, proposed: notAFix }),
      'suggestion_proposed_check',
      notAFix,
    );
  }
  // A proposal is at most 4000 characters of JSON.
  assert.equal(
    await refusedBy('suggestion', { ...fix, proposed: JSON.stringify({ name: 'x'.repeat(4000) }) }),
    'suggestion_proposed_size',
  );
  // A note is at most 2000 characters.
  assert.equal(
    await refusedBy('suggestion', { ...fix, note: 'x'.repeat(2001) }),
    'suggestion_note_check',
  );
  assert.equal(await refusedBy('suggestion', { ...fix, note: 'x'.repeat(2000) }), 'none');
  // With its decision filled in, so only the status itself is wrong.
  const decided = { decided_by_id: curator, decided_at: '2026-02-01T10:00:00Z' };
  assert.equal(
    await refusedBy('suggestion', { ...fix, status: 'maybe', ...decided }),
    'suggestion_status_check',
  );
  assert.equal(
    await refusedBy('suggestion', { ...fix, account_id: 999999 }),
    'suggestion_account_id_fkey',
  );
});

test('a suggestion or a claim is decided by a curator at a time, or by nobody', async () => {
  const rows = {
    suggestion: {
      account_id: contributor,
      business_id: cafe,
      proposed: JSON.stringify({ phone: '225-555-0100' }),
    },
    claim: { account_id: owner, business_id: bakery, evidence: 'my phone number' },
  };
  const decision = { decided_by_id: curator, decided_at: '2026-02-01T10:00:00Z' };
  for (const [table, row] of Object.entries(rows)) {
    const broken = `${table}_decided_with_status`;
    // The two decided fields go together, with a status that is not pending.
    assert.equal(await refusedBy(table, { ...row, status: 'rejected', ...decision }), 'none');
    assert.equal(await refusedBy(table, { ...row, status: 'pending', ...decision }), broken);
    assert.equal(await refusedBy(table, { ...row, status: 'approved' }), broken);
    assert.equal(
      await refusedBy(table, { ...row, status: 'approved', decided_by_id: curator }),
      broken,
    );
    assert.equal(
      await refusedBy(table, { ...row, status: 'approved', decided_at: decision.decided_at }),
      broken,
    );
    assert.equal(await refusedBy(table, { ...row, decided_by_id: curator }), broken);
    await db.exec(`delete from ${table}`);
  }
});

test('a claim needs its evidence, and a business has one live claim at a time', async () => {
  const claim = { account_id: owner, business_id: bakery, evidence: 'my phone number' };
  assert.equal(await refusedBy('claim', { ...claim, evidence: '' }), 'claim_evidence_check');
  assert.equal(await refusedBy('claim', { ...claim, evidence: null }), 'claim_evidence_not_null');
  assert.equal(
    await refusedBy('claim', { ...claim, evidence: 'x'.repeat(2001) }),
    'claim_evidence_check',
    'at most 2000 characters',
  );

  const decision = { decided_by_id: curator, decided_at: '2026-02-01T10:00:00Z' };
  // A rejected claim blocks nobody.
  assert.equal(await refusedBy('claim', { ...claim, status: 'rejected', ...decision }), 'none');
  const longest = { ...claim, evidence: 'x'.repeat(2000), status: 'rejected', ...decision };
  assert.equal(await refusedBy('claim', longest), 'none', '2000 characters fit');
  assert.equal(await refusedBy('claim', claim), 'none');
  assert.equal(await refusedBy('claim', claim), 'claim_one_live_per_business', 'one pending');
  assert.equal(
    await refusedBy('claim', { ...claim, status: 'approved', ...decision }),
    'claim_one_live_per_business',
    'a pending claim blocks an approved one',
  );
  // Another business is free, and so is the same one once its claim is rejected.
  assert.equal(await refusedBy('claim', { ...claim, business_id: cafe }), 'none');
  await db.query(
    "update claim set status = 'rejected', decided_by_id = $1, decided_at = now() where business_id = $2",
    [curator, bakery],
  );
  assert.equal(await refusedBy('claim', { ...claim, status: 'approved', ...decision }), 'none');
  assert.equal(await refusedBy('claim', claim), 'claim_one_live_per_business', 'one approved');
});

test('business hours: a day from 0 (Sunday) to 6, opening before closing, once a day', async () => {
  const hours = { business_id: cafe, weekday: 1, opens_at: '09:00', closes_at: '17:30' };
  assert.equal(await refusedBy('business_hours', hours), 'none');
  const [saved] = await db.query('select opens_at, closes_at from business_hours');
  assert.deepEqual(
    saved,
    { opens_at: '09:00:00', closes_at: '17:30:00' },
    'the same on both drivers',
  );
  assert.equal(
    await refusedBy('business_hours', { ...hours, closes_at: '18:00' }),
    'business_hours_one_per_day',
  );
  assert.equal(await refusedBy('business_hours', { ...hours, business_id: bakery }), 'none');
  assert.equal(await refusedBy('business_hours', { ...hours, weekday: 0 }), 'none');
  assert.equal(await refusedBy('business_hours', { ...hours, weekday: 6 }), 'none');
  for (const weekday of [-1, 7]) {
    assert.equal(
      await refusedBy('business_hours', { ...hours, weekday }),
      'business_hours_weekday_check',
    );
  }
  for (const [opens_at, closes_at] of [
    ['17:00', '09:00'],
    ['09:00', '09:00'],
  ]) {
    assert.equal(
      await refusedBy('business_hours', { ...hours, weekday: 3, opens_at, closes_at }),
      'business_hours_opens_before_closes',
    );
  }
  assert.equal(
    await refusedBy('business_hours', { ...hours, weekday: 3, closes_at: null }),
    'business_hours_closes_at_not_null',
  );
});

test('a service has a name of 1 to 100 characters, once per business', async () => {
  const service = { business_id: cafe, name: 'Catering' };
  assert.equal(await refusedBy('service', service), 'none');
  const [saved] = await db.query('select description from service');
  assert.deepEqual(saved, { description: '' });
  assert.equal(await refusedBy('service', service), 'service_name_once');
  assert.equal(await refusedBy('service', { ...service, business_id: bakery }), 'none');
  assert.equal(await refusedBy('service', { ...service, name: '' }), 'service_name_check');
  assert.equal(
    await refusedBy('service', { ...service, name: 'x'.repeat(101) }),
    'service_name_check',
  );
  assert.equal(await refusedBy('service', { ...service, name: 'x'.repeat(100) }), 'none');
  const described = { ...service, name: 'Delivery' };
  assert.equal(
    await refusedBy('service', { ...described, description: 'x'.repeat(2001) }),
    'service_description_check',
  );
  assert.equal(await refusedBy('service', { ...described, description: 'x'.repeat(2000) }), 'none');
});

test('the indexes the screens and the duplicates work need are there', async () => {
  const indexes = await db.query<{ indexname: string }>(
    "select indexname from pg_indexes where schemaname = 'public'",
  );
  const names = new Set(indexes.map((i) => i.indexname));
  for (const wanted of [
    'business_address_id',
    'business_phone',
    'business_earth',
    'status_change_business_id',
    'suggestion_account_id',
    'suggestion_business_id',
    'suggestion_status',
    'claim_account_id',
    'claim_business_id',
    'claim_status',
  ]) {
    assert.ok(names.has(wanted), wanted);
  }
});

test('a business a curator edited by hand may go without an account number or address id', async () => {
  const [source] = await db.query<{ id: number; may_store: boolean }>(
    "select id, may_store from source where name = 'Biz-Radar contributors'",
  );
  assert.equal(source.may_store, true);
  const fromContributor = {
    source_id: source.id,
    name: 'NEW FROM A CONTRIBUTOR',
    status: 'open',
    in_parish: true,
  };
  // Without edited_at it needs a key, as every other business does.
  assert.equal(await refusedBy('business', fromContributor), 'business_has_key');
  const edited = { ...fromContributor, edited_at: '2026-02-01T10:00:00Z' };
  assert.equal(await refusedBy('business', edited), 'none');
  assert.equal(await refusedBy('business', { ...fromContributor, address_id: 'A-1' }), 'none');
  const [saved] = await db.query<{ edited_at: string | null }>(
    "select edited_at from business where name = 'NEW FROM A CONTRIBUTOR' and address_id is null",
  );
  assert.ok(saved.edited_at, 'the time is kept');
});

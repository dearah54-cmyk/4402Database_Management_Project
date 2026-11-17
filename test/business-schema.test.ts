import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { brokenConstraint } from '../src/db.ts';
import { freshDb } from './helpers.ts';

const db = await freshDb();
after(() => db.close());

/** The name of the constraint that refuses this insert, or 'none'. */
async function refusedBy(fields: Record<string, unknown>): Promise<string> {
  const row = { source_id: 1, name: 'Test', status: 'open', in_parish: true, ...fields };
  const names = Object.keys(row);
  try {
    await db.query(
      `insert into business (${names.join(', ')}) values (${names.map((_, i) => `$${i + 1}`).join(', ')})`,
      Object.values(row),
    );
    return 'none';
  } catch (err) {
    return brokenConstraint(err) ?? String(err);
  }
}

test('the database refuses a business that breaks its rules', async () => {
  assert.equal(await refusedBy({ address_id: 'A-1' }), 'none');
  assert.equal(await refusedBy({}), 'business_has_key', 'needs an account number or an address id');
  assert.equal(await refusedBy({ address_id: '1', status: 'gone' }), 'business_status_check');
  assert.equal(
    await refusedBy({ address_id: '1', closed_on: '2020-01-01' }),
    'business_closed_only',
    'only a closed business has a close date',
  );
  assert.equal(
    await refusedBy({ address_id: '1', latitude: 91, longitude: 0 }),
    'business_latitude_check',
  );
  assert.equal(
    await refusedBy({ address_id: '1', latitude: 1, longitude: 181 }),
    'business_longitude_check',
  );
  assert.equal(
    await refusedBy({ address_id: '1', latitude: 1 }),
    'business_point_whole',
    'a point needs both numbers',
  );
  assert.equal(await refusedBy({ address_id: '1', source_id: 99 }), 'business_source_id_fkey');
});

test('an account number is unique, and so is a Business row by source and address id', async () => {
  assert.equal(await refusedBy({ account_number: '00000001' }), 'none');
  assert.equal(await refusedBy({ account_number: '00000001' }), 'business_account_number_key');
  // Many registrations share an address id, but a Business row (no account number) does not.
  assert.equal(await refusedBy({ account_number: '00000002', address_id: '7' }), 'none');
  assert.equal(await refusedBy({ account_number: '00000003', address_id: '7' }), 'none');
  assert.equal(await refusedBy({ address_id: '7' }), 'none');
  assert.equal(await refusedBy({ address_id: '7' }), 'business_source_address_key');
});

test('an industry code is 6 digits and unique', async () => {
  await db.query("insert into industry (naics_code) values ('524000')");
  for (const code of ['52400', '5240000', 'abcdef', '524000']) {
    await assert.rejects(db.query('insert into industry (naics_code) values ($1)', [code]));
  }
});

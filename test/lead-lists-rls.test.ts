import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { asUser, brokenConstraint, type Queryable } from '../src/db.ts';
import { freshDb } from './helpers.ts';

const db = await freshDb();
after(() => db.close());

async function addSeller(name: string): Promise<number> {
  const [row] = await db.query<{ id: number }>(
    "insert into account (name, email, role) values ($1, $2, 'seller') returning id",
    [name, `${name}@test.example`],
  );
  return row.id;
}
const [sam, sue] = [await addSeller('Sam'), await addSeller('Sue')];
const [{ id: cafe }, { id: bakery }] = await Promise.all(
  ['CAFE', 'BAKERY'].map(async (name) => {
    const [row] = await db.query<{ id: number }>(
      "insert into business (source_id, name, status, in_parish, address_id) values (1, $1, 'open', true, $1) returning id",
      [name],
    );
    return row;
  }),
);

type Mine = { workspace: number; list: number; lead: number; note: number };

/** A seller's whole chain of rows, made through asUser the way a screen makes them. */
async function addChain(seller: number, name: string): Promise<Mine> {
  return asUser(db, seller, async (tx) => {
    const id = async (sql: string, params: unknown[]) =>
      (await tx.query<{ id: number }>(sql, params))[0].id;
    const workspace = await id(
      'insert into workspace (account_id, name) values ($1, $2) returning id',
      [seller, `${name} workspace`],
    );
    const list = await id(
      'insert into lead_list (account_id, workspace_id, name) values ($1, $2, $3) returning id',
      [seller, workspace, `${name} list`],
    );
    const lead = await id(
      'insert into lead (account_id, lead_list_id, business_id) values ($1, $2, $3) returning id',
      [seller, list, cafe],
    );
    const note = await id(
      'insert into note (account_id, lead_id, body) values ($1, $2, $3) returning id',
      [seller, lead, `${name} note`],
    );
    return { workspace, list, lead, note };
  });
}
const mine = { sam: await addChain(sam, 'Sam'), sue: await addChain(sue, 'Sue') };

const counts = (tx: Queryable) =>
  tx.query<{ n: number }>(
    `select (select count(*) from workspace) + (select count(*) from lead_list)
          + (select count(*) from lead) + (select count(*) from note) as n`,
  );

test('a seller can add, read, change and delete their own rows through asUser', async () => {
  const own = await addChain(sam, 'Extra');
  await asUser(db, sam, async (tx) => {
    assert.equal((await tx.query('select id from lead where id = $1', [own.lead])).length, 1);
    const [lead] = await tx.query<{ stage: string }>(
      "update lead set stage = 'won', updated_at = now() where id = $1 returning stage",
      [own.lead],
    );
    assert.equal(lead.stage, 'won');
    await tx.query("update note set body = 'changed' where id = $1", [own.note]);
    await tx.query("update workspace set name = 'renamed' where id = $1", [own.workspace]);
    await tx.query("update lead_list set name = 'renamed' where id = $1", [own.list]);
    // Deleting a workspace takes its lists, leads and notes with it.
    await tx.query('delete from workspace where id = $1', [own.workspace]);
    assert.deepEqual(await counts(tx), [{ n: 4 }], 'only the first chain is left');
  });
});

test("neither seller can read, change or delete the other one's rows", async () => {
  for (const [who, other] of [
    [sam, mine.sue],
    [sue, mine.sam],
  ] as const) {
    await asUser(db, who, async (tx) => {
      // Reading finds nothing.
      for (const [table, id] of [
        ['workspace', other.workspace],
        ['lead_list', other.list],
        ['lead', other.lead],
        ['note', other.note],
      ] as const) {
        assert.deepEqual(await tx.query(`select id from ${table} where id = $1`, [id]), [], table);
      }
      // Changing and deleting find nothing to change or delete.
      assert.deepEqual(
        await tx.query("update workspace set name = 'x' where id = $1 returning id", [
          other.workspace,
        ]),
        [],
      );
      assert.deepEqual(
        await tx.query("update lead_list set name = 'x' where id = $1 returning id", [other.list]),
        [],
      );
      assert.deepEqual(
        await tx.query("update lead set stage = 'lost' where id = $1 returning id", [other.lead]),
        [],
      );
      assert.deepEqual(
        await tx.query("update note set body = 'x' where id = $1 returning id", [other.note]),
        [],
      );
      assert.deepEqual(
        await tx.query('delete from note where id = $1 returning id', [other.note]),
        [],
      );
      assert.deepEqual(
        await tx.query('delete from lead where id = $1 returning id', [other.lead]),
        [],
      );
      assert.deepEqual(
        await tx.query('delete from lead_list where id = $1 returning id', [other.list]),
        [],
      );
      assert.deepEqual(
        await tx.query('delete from workspace where id = $1 returning id', [other.workspace]),
        [],
      );
      assert.deepEqual(await counts(tx), [{ n: 4 }], 'sees only its own four rows');
    });
  }
  // Nothing of theirs was changed or deleted.
  const [lead] = await db.query('select stage, updated_at <= now() as ok from lead where id = $1', [
    mine.sue.lead,
  ]);
  assert.deepEqual(lead, { stage: 'new', ok: true });
  assert.equal((await db.query('select id from note')).length, 2);
});

test('a seller cannot write a row that belongs to someone else', async () => {
  const forged = (sql: string, params: unknown[]) =>
    asUser(db, sam, (tx) => tx.query(sql, params)).then(
      () => 'none',
      (err) => (/row-level security/.test(String(err)) ? 'refused' : String(err)),
    );
  assert.equal(
    await forged('insert into workspace (account_id, name) values ($1, $2)', [sue, 'forged']),
    'refused',
  );
  assert.equal(
    await forged('insert into lead_list (account_id, workspace_id, name) values ($1, $2, $3)', [
      sue,
      mine.sue.workspace,
      'forged',
    ]),
    'refused',
  );
  assert.equal(
    await forged('insert into lead (account_id, lead_list_id, business_id) values ($1, $2, $3)', [
      sue,
      mine.sue.list,
      bakery,
    ]),
    'refused',
  );
  assert.equal(
    await forged('insert into note (account_id, lead_id, body) values ($1, $2, $3)', [
      sue,
      mine.sue.lead,
      'forged',
    ]),
    'refused',
  );
  // Handing a row of your own to someone else is refused too.
  assert.equal(
    await forged('update workspace set account_id = $1 where id = $2', [sue, mine.sam.workspace]),
    'refused',
  );
});

test("a lead cannot sit in someone else's list, and a note cannot hang on someone else's lead", async () => {
  const refusedBy = (seller: number, sql: string, params: unknown[]) =>
    asUser(db, seller, (tx) => tx.query(sql, params)).then(
      () => 'none',
      (err) => brokenConstraint(err) ?? String(err),
    );
  // Sue names her own account but Sam's list: no such pair of list and account.
  assert.equal(
    await refusedBy(
      sue,
      'insert into lead (account_id, lead_list_id, business_id) values ($1, $2, $3)',
      [sue, mine.sam.list, bakery],
    ),
    'lead_lead_list_id_account_id_fkey',
  );
  assert.equal(
    await refusedBy(sue, 'insert into note (account_id, lead_id, body) values ($1, $2, $3)', [
      sue,
      mine.sam.lead,
      'sneaky',
    ]),
    'note_lead_id_account_id_fkey',
  );
  assert.equal(
    await refusedBy(
      sue,
      'insert into lead_list (account_id, workspace_id, name) values ($1, $2, $3)',
      [sue, mine.sam.workspace, 'sneaky'],
    ),
    'lead_list_workspace_id_account_id_fkey',
  );
  // The database owner, who skips row-level security, hits the same wall: it is in the table's keys, not only in the policy.
  const refusedAsOwner = (sql: string, params: unknown[]) =>
    db.query(sql, params).then(
      () => 'none',
      (err) => brokenConstraint(err) ?? String(err),
    );
  assert.equal(
    await refusedAsOwner(
      'insert into lead (account_id, lead_list_id, business_id) values ($1, $2, $3)',
      [sue, mine.sam.list, bakery],
    ),
    'lead_lead_list_id_account_id_fkey',
  );
  // And a lead cannot be moved to another account's list, even an empty one.
  const [empty] = await asUser(db, sue, (tx) =>
    tx.query<{ id: number }>(
      "insert into lead_list (account_id, workspace_id, name) values ($1, $2, 'Empty') returning id",
      [sue, mine.sue.workspace],
    ),
  );
  assert.equal(
    await refusedAsOwner('update lead set lead_list_id = $1 where id = $2', [
      empty.id,
      mine.sam.lead,
    ]),
    'lead_lead_list_id_account_id_fkey',
  );
  await db.query('delete from lead_list where id = $1', [empty.id]);
});

test('the rules of each table', async () => {
  const refusedBy = (sql: string, params: unknown[]) =>
    asUser(db, sam, (tx) => tx.query(sql, params)).then(
      () => 'none',
      (err) => brokenConstraint(err) ?? String(err),
    );
  const { workspace, list, lead } = mine.sam;
  assert.equal(
    await refusedBy('insert into workspace (account_id, name) values ($1, $2)', [sam, '']),
    'workspace_name_check',
  );
  assert.equal(
    await refusedBy('insert into lead_list (account_id, workspace_id, name) values ($1, $2, $3)', [
      sam,
      workspace,
      'Sam list',
    ]),
    'lead_list_name_once',
  );
  assert.equal(
    await refusedBy(
      'insert into lead (account_id, lead_list_id, business_id) values ($1, $2, $3)',
      [sam, list, cafe],
    ),
    'lead_once_per_list',
  );
  assert.equal(
    await refusedBy(
      'insert into lead (account_id, lead_list_id, business_id) values ($1, $2, $3)',
      [sam, list, 999999],
    ),
    'lead_business_id_fkey',
  );
  assert.equal(
    await refusedBy('insert into note (account_id, lead_id, body) values ($1, $2, $3)', [
      sam,
      lead,
      '',
    ]),
    'note_body_check',
  );
  assert.equal(
    await refusedBy('insert into note (account_id, lead_id, body) values ($1, $2, $3)', [
      sam,
      lead,
      'x'.repeat(2001),
    ]),
    'note_body_check',
  );
  assert.equal(
    await refusedBy('insert into note (account_id, lead_id, body) values ($1, $2, $3)', [
      sam,
      lead,
      'x'.repeat(2000),
    ]),
    'none',
  );
  for (const stage of ['new', 'contacted', 'qualified', 'proposal', 'won', 'lost']) {
    assert.equal(
      await refusedBy('update lead set stage = $1 where id = $2', [stage, lead]),
      'none',
      stage,
    );
  }
  assert.equal(
    await refusedBy('update lead set stage = $1 where id = $2', ['maybe', lead]),
    'lead_stage_check',
  );
  // The same business may sit in two lists, and a list name may repeat in another workspace.
  const other = await asUser(db, sam, async (tx) => {
    const [w] = await tx.query<{ id: number }>(
      "insert into workspace (account_id, name) values ($1, 'Second') returning id",
      [sam],
    );
    await tx.query(
      "insert into lead_list (account_id, workspace_id, name) values ($1, $2, 'Sam list')",
      [sam, w.id],
    );
    return w.id;
  });
  assert.ok(other > 0);
});

test('deleting a lead takes its notes, and deleting a list takes its leads', async () => {
  const chain = await addChain(sue, 'Doomed');
  await asUser(db, sue, async (tx) => {
    await tx.query('delete from lead where id = $1', [chain.lead]);
    assert.deepEqual(await tx.query('select id from note where id = $1', [chain.note]), []);
    await tx.query('insert into lead (account_id, lead_list_id, business_id) values ($1, $2, $3)', [
      sue,
      chain.list,
      bakery,
    ]);
    await tx.query('delete from lead_list where id = $1', [chain.list]);
    assert.deepEqual(
      await tx.query('select id from lead where lead_list_id = $1', [chain.list]),
      [],
    );
  });
});

test('a seller has one workspace of each name, and two sellers may use the same name', async () => {
  const make = (seller: number, sql = 'insert into workspace (account_id, name) values ($1, $2)') =>
    asUser(db, seller, (tx) => tx.query(sql, [seller, 'My workspace'])).then(
      (rows) => rows,
      (err) => brokenConstraint(err) ?? String(err),
    );
  assert.deepEqual(await make(sam), []);
  assert.equal(await make(sam), 'workspace_name_once');
  assert.deepEqual(await make(sue), []);
  // The first visit makes the workspace only when it is not there yet.
  const again = await make(
    sam,
    'insert into workspace (account_id, name) values ($1, $2) on conflict (account_id, name) do nothing returning id',
  );
  assert.deepEqual(again, []);
  const [{ n }] = await db.query<{ n: number }>(
    "select count(*) as n from workspace where name = 'My workspace'",
  );
  assert.equal(n, 2);
  await db.exec("delete from workspace where name = 'My workspace'");
});

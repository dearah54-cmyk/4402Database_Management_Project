import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import type { Role } from '../src/account.tsx';
import { createApp } from '../src/app.tsx';
import { freshDb } from './helpers.ts';

const db = await freshDb();
const app = createApp(db);
after(() => db.close());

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

const sam = await addAccount('seller', 'Sam');
const sue = await addAccount('seller', 'Sue');
const owner = await addAccount('owner', 'Olive');
const cafe = await addBusiness('CAFE ONE');
const bakery = await addBusiness('BAKERY TWO');
const merged = await addBusiness('OLD CAFE', cafe);

const get = (path: string, cookie?: string) =>
  app.request(path, { headers: cookie ? { cookie } : {} });
function post(
  path: string,
  fields: Record<string, string>,
  cookie = sam.cookie,
  origin = 'http://localhost',
) {
  return app.request(path, {
    method: 'POST',
    body: new URLSearchParams(fields),
    headers: { origin, cookie },
  });
}
/** Every row the plain connection sees, by table: the owner of the database sees all sellers' rows. */
const count = async (table: string, account?: number) =>
  (
    await db.query<{ n: number }>(
      `select count(*) as n from ${table} ${account ? 'where account_id = $1' : ''}`,
      account ? [account] : [],
    )
  )[0].n;
const idOf = async (sql: string, params: unknown[] = []) =>
  (await db.query<{ id: number }>(sql, params))[0].id;
const location = (res: Response) => res.headers.get('location');

test('every route sends a signed-out visitor to sign in and refuses another role', async () => {
  const routes: [string, string][] = [
    ['GET', '/lead-lists'],
    ['POST', '/lead-lists'],
    ['GET', '/lead-lists/1'],
    ['POST', '/lead-lists/leads'],
    ['GET', '/lead-lists/leads/1'],
    ['POST', '/lead-lists/leads/1/stage'],
    ['POST', '/lead-lists/leads/1/delete'],
    ['POST', '/lead-lists/leads/1/notes'],
    ['POST', '/lead-lists/notes/1'],
    ['POST', '/lead-lists/notes/1/delete'],
  ];
  for (const [method, path] of routes) {
    for (const cookie of [undefined, owner.cookie]) {
      const res = await app.request(path, {
        method,
        body:
          method === 'POST'
            ? new URLSearchParams({ name: 'x', business_id: String(cafe) })
            : undefined,
        headers: { origin: 'http://localhost', ...(cookie && { cookie }) },
      });
      if (cookie) assert.equal(res.status, 403, `${method} ${path} as an owner`);
      else {
        assert.equal(res.status, 303, `${method} ${path} signed out`);
        assert.equal(location(res), '/sign-in');
      }
    }
  }
  assert.equal(await count('workspace'), 0);
  assert.equal(await count('lead_list'), 0);
});

test('the menu shows Lead lists to a seller and to nobody else', async () => {
  assert.match(await (await get('/businesses', sam.cookie)).text(), /href="\/lead-lists"/);
  assert.doesNotMatch(await (await get('/businesses', owner.cookie)).text(), /lead-lists"/);
  assert.doesNotMatch(await (await get('/businesses')).text(), /lead-lists"/);
});

test('the first visit makes the workspace "My workspace", once', async () => {
  assert.equal((await get('/lead-lists', sam.cookie)).status, 200);
  await get('/lead-lists', sam.cookie);
  assert.deepEqual(await db.query('select name from workspace where account_id = $1', [sam.id]), [
    { name: 'My workspace' },
  ]);
  assert.match(await (await get('/lead-lists', sam.cookie)).text(), /You have no lists yet/);
});

test('a seller makes lists, and a bad name is refused with its reason', async () => {
  let res = await post('/lead-lists', { name: ' Hot leads ' });
  assert.equal(res.status, 303);
  assert.equal(location(res), '/lead-lists');
  assert.deepEqual(await db.query('select name from lead_list where account_id = $1', [sam.id]), [
    { name: 'Hot leads' },
  ]);
  res = await post('/lead-lists', { name: 'Hot leads' });
  assert.equal(res.status, 422);
  assert.match(await res.text(), /already have a list with that name/);
  for (const name of ['', '   ', 'x'.repeat(101)]) {
    res = await post('/lead-lists', { name });
    assert.equal(res.status, 422);
    assert.match(await res.text(), /1 to 100 characters/);
  }
  assert.equal(await count('lead_list', sam.id), 1);
  assert.equal(await count('workspace', sam.id), 1);
  await db.exec('delete from workspace');
});

test('"Save as a lead" with no list makes "My leads", then uses the newest list', async () => {
  let res = await post('/lead-lists/leads', { business_id: String(cafe) });
  assert.equal(res.status, 303);
  const mine = await idOf("select id from lead_list where name = 'My leads' and account_id = $1", [
    sam.id,
  ]);
  assert.equal(location(res), `/lead-lists/${mine}`);
  assert.equal(await count('workspace', sam.id), 1);

  // A newer list takes the next lead.
  await post('/lead-lists', { name: 'Newer' });
  const newer = await idOf("select id from lead_list where name = 'Newer'");
  res = await post('/lead-lists/leads', { business_id: String(bakery) });
  assert.equal(location(res), `/lead-lists/${newer}`);
  assert.equal(await count('lead_list', sam.id), 2);
  // A list asked for by id wins.
  res = await post('/lead-lists/leads', {
    business_id: String(bakery),
    lead_list_id: String(mine),
  });
  assert.equal(location(res), `/lead-lists/${mine}`);
  assert.equal(await count('lead', sam.id), 3);
});

test('a business already in the list is not added twice, and the page says so', async () => {
  const list = await idOf("select id from lead_list where name = 'My leads'");
  const res = await post('/lead-lists/leads', {
    business_id: String(cafe),
    lead_list_id: String(list),
  });
  assert.equal(res.status, 200);
  assert.match(await res.text(), /That business is already in this list/);
  assert.equal(await count('lead', sam.id), 3);
});

test('a lead needs a business that exists, is not merged, and a list that is yours', async () => {
  for (const business_id of ['', 'abc', '99999999', '99999999999', String(merged)]) {
    assert.equal((await post('/lead-lists/leads', { business_id })).status, 404, business_id);
  }
  const list = await idOf("select id from lead_list where name = 'My leads'");
  for (const lead_list_id of ['99999999', 'abc', '99999999999']) {
    const res = await post('/lead-lists/leads', { business_id: String(cafe), lead_list_id });
    assert.equal(res.status, 404, lead_list_id);
  }
  // Sue's own first save makes her own list. Sam's list id is a 404 for her.
  assert.equal(
    (
      await post(
        '/lead-lists/leads',
        { business_id: String(cafe), lead_list_id: String(list) },
        sue.cookie,
      )
    ).status,
    404,
  );
  assert.equal(await count('lead', sue.id), 0);
  assert.equal(await count('lead', sam.id), 3);
});

test('the lists page counts leads by stage, and a list shows its leads', async () => {
  const mine = await idOf("select id from lead_list where name = 'My leads'");
  const lead = await idOf('select id from lead where lead_list_id = $1 and business_id = $2', [
    mine,
    cafe,
  ]);
  await post(`/lead-lists/leads/${lead}/stage`, { stage: 'won' });
  const page = await (await get('/lead-lists', sam.cookie)).text();
  const row = /<a href="\/lead-lists\/\d+">My leads<\/a><\/td>((?:<td>\d+<\/td>)+)/.exec(page);
  // new, contacted, qualified, proposal, won, lost
  assert.deepEqual(
    [...row![1].matchAll(/<td>(\d+)<\/td>/g)].map((m) => m[1]),
    ['1', '0', '0', '0', '1', '0'],
  );
  assert.match(page, /<th>proposal<\/th>/);

  const list = await (await get(`/lead-lists/${mine}`, sam.cookie)).text();
  assert.match(list, new RegExp(`<a href="/businesses/${cafe}">CAFE ONE</a>`));
  assert.match(list, new RegExp(`action="/lead-lists/leads/${lead}/stage"`));
  assert.match(list, new RegExp(`action="/lead-lists/leads/${lead}/delete"`));
  assert.match(list, /<option value="won" selected/);
  assert.equal((list.match(/<option /g) ?? []).length, 12, 'two leads, six stages each');
});

test('every stage can be set, and a made-up one is refused', async () => {
  const mine = await idOf("select id from lead_list where name = 'My leads'");
  const lead = await idOf('select id from lead where lead_list_id = $1 and business_id = $2', [
    mine,
    cafe,
  ]);
  for (const stage of ['new', 'contacted', 'qualified', 'proposal', 'won', 'lost']) {
    const res = await post(`/lead-lists/leads/${lead}/stage`, { stage });
    assert.equal(res.status, 303, stage);
    assert.equal(location(res), `/lead-lists/${mine}`);
    assert.deepEqual(await db.query('select stage from lead where id = $1', [lead]), [{ stage }]);
  }
  for (const stage of ['', 'WON', 'maybe']) {
    const res = await post(`/lead-lists/leads/${lead}/stage`, { stage });
    assert.equal(res.status, 422, stage);
    assert.match(await res.text(), /The stage must be one of: new, contacted/);
  }
  assert.deepEqual(await db.query('select stage from lead where id = $1', [lead]), [
    { stage: 'lost' },
  ]);
  assert.equal((await post('/lead-lists/leads/99999999/stage', { stage: 'won' })).status, 404);
  assert.equal((await post('/lead-lists/leads/99999999/stage', { stage: 'nope' })).status, 404);
});

test('notes: add, list newest first, change, delete', async () => {
  const lead = await idOf(
    'select id from lead where business_id = $1 and account_id = $2 order by id limit 1',
    [cafe, sam.id],
  );
  let res = await post(`/lead-lists/leads/${lead}/notes`, { body: ' Called, no answer ' });
  assert.equal(res.status, 303);
  assert.equal(location(res), `/lead-lists/leads/${lead}`);
  await post(`/lead-lists/leads/${lead}/notes`, { body: 'Second call went well' });

  let page = await (await get(`/lead-lists/leads/${lead}`, sam.cookie)).text();
  assert.match(page, /CAFE ONE/);
  assert.ok(
    page.indexOf('Second call went well') < page.indexOf('Called, no answer'),
    'newest first',
  );
  // The list shows the newest note.
  const list = await (
    await get(
      `/lead-lists/${await idOf('select lead_list_id as id from lead where id = $1', [lead])}`,
      sam.cookie,
    )
  ).text();
  assert.match(list, /<td>Second call went well<\/td>/);

  const first = await idOf("select id from note where body = 'Called, no answer'");
  res = await post(`/lead-lists/notes/${first}`, { body: 'Called, left a message' });
  assert.equal(res.status, 303);
  assert.equal(location(res), `/lead-lists/leads/${lead}`);
  assert.deepEqual(await db.query('select body from note where id = $1', [first]), [
    { body: 'Called, left a message' },
  ]);

  for (const body of ['', '  ', 'x'.repeat(2001)]) {
    res = await post(`/lead-lists/leads/${lead}/notes`, { body });
    assert.equal(res.status, 422);
    assert.match(await res.text(), /A note must be 1 to 2000 characters/);
    res = await post(`/lead-lists/notes/${first}`, { body });
    assert.equal(res.status, 422);
    // The error sits in that note's own form, not the Add a note form.
    const refused = await res.text();
    assert.match(refused, /notes\/\d+">\s*<p class="error">A note must be/);
    // What the seller typed stays in the box, so it is not lost.
    if (body.trim()) assert.ok(refused.includes(`>${body}</textarea>`));
  }
  assert.deepEqual(await db.query('select body from note where id = $1', [first]), [
    { body: 'Called, left a message' },
  ]);

  res = await post(`/lead-lists/notes/${first}/delete`, {});
  assert.equal(res.status, 303);
  assert.equal(location(res), `/lead-lists/leads/${lead}`);
  page = await (await get(`/lead-lists/leads/${lead}`, sam.cookie)).text();
  assert.doesNotMatch(page, /left a message/);
  assert.equal((await post(`/lead-lists/notes/${first}/delete`, {})).status, 404);
  assert.equal((await post('/lead-lists/notes/99999999', { body: 'x' })).status, 404);
});

test("Sam and Sue never see, change or delete each other's rows, through any route", async () => {
  // Sue makes a full chain of her own.
  await post('/lead-lists', { name: 'Sue list' }, sue.cookie);
  const sueList = await idOf('select id from lead_list where account_id = $1', [sue.id]);
  await post(
    '/lead-lists/leads',
    { business_id: String(bakery), lead_list_id: String(sueList) },
    sue.cookie,
  );
  const sueLead = await idOf('select id from lead where account_id = $1', [sue.id]);
  await post(`/lead-lists/leads/${sueLead}/notes`, { body: 'Sue private note' }, sue.cookie);
  const sueNote = await idOf('select id from note where account_id = $1', [sue.id]);

  const samList = await idOf("select id from lead_list where name = 'My leads'");
  const samLead = await idOf(
    'select id from lead where account_id = $1 and lead_list_id = $2 limit 1',
    [sam.id, samList],
  );
  const samNote = await idOf('select id from note where account_id = $1 limit 1', [sam.id]).catch(
    () => 0,
  );
  const before = [await count('lead_list'), await count('lead'), await count('note')];

  // Sam reads Sue's list, lead and note: all 404.
  assert.equal((await get(`/lead-lists/${sueList}`, sam.cookie)).status, 404);
  assert.equal((await get(`/lead-lists/leads/${sueLead}`, sam.cookie)).status, 404);
  const lists = await (await get('/lead-lists', sam.cookie)).text();
  assert.doesNotMatch(lists, /Sue list/);
  // Sam changes and deletes Sue's rows: all 404, nothing changes.
  assert.equal((await post(`/lead-lists/leads/${sueLead}/stage`, { stage: 'lost' })).status, 404);
  assert.equal(
    (await post(`/lead-lists/leads/${sueLead}/notes`, { body: 'Sam wrote this' })).status,
    404,
  );
  assert.equal(
    (await post(`/lead-lists/notes/${sueNote}`, { body: 'Sam edited this' })).status,
    404,
  );
  assert.equal((await post(`/lead-lists/notes/${sueNote}/delete`, {})).status, 404);
  assert.equal((await post(`/lead-lists/leads/${sueLead}/delete`, {})).status, 404);
  // Sam cannot drop a lead into Sue's list.
  assert.equal(
    (await post('/lead-lists/leads', { business_id: String(cafe), lead_list_id: String(sueList) }))
      .status,
    404,
  );

  // Sue does the same to Sam.
  assert.equal((await get(`/lead-lists/${samList}`, sue.cookie)).status, 404);
  assert.equal((await get(`/lead-lists/leads/${samLead}`, sue.cookie)).status, 404);
  assert.equal(
    (await post(`/lead-lists/leads/${samLead}/stage`, { stage: 'lost' }, sue.cookie)).status,
    404,
  );
  assert.equal((await post(`/lead-lists/leads/${samLead}/delete`, {}, sue.cookie)).status, 404);
  assert.equal(
    (await post(`/lead-lists/leads/${samLead}/notes`, { body: 'Sue wrote this' }, sue.cookie))
      .status,
    404,
  );
  if (samNote) {
    assert.equal(
      (await post(`/lead-lists/notes/${samNote}`, { body: 'x' }, sue.cookie)).status,
      404,
    );
    assert.equal((await post(`/lead-lists/notes/${samNote}/delete`, {}, sue.cookie)).status, 404);
  }

  assert.deepEqual([await count('lead_list'), await count('lead'), await count('note')], before);
  assert.deepEqual(await db.query('select body from note where id = $1', [sueNote]), [
    { body: 'Sue private note' },
  ]);
  assert.deepEqual(await db.query('select stage from lead where id = $1', [sueLead]), [
    { stage: 'new' },
  ]);
  // Each seller only ever sees their own rows on the pages.
  assert.doesNotMatch(await (await get('/lead-lists', sue.cookie)).text(), /My leads/);
  assert.match(
    await (await get(`/lead-lists/leads/${sueLead}`, sue.cookie)).text(),
    /Sue private note/,
  );
});

test('deleting a lead deletes its notes, and the list stays', async () => {
  const lead = await idOf('select id from lead where account_id = $1', [sue.id]);
  const list = await idOf('select lead_list_id as id from lead where id = $1', [lead]);
  const res = await post(`/lead-lists/leads/${lead}/delete`, {}, sue.cookie);
  assert.equal(res.status, 303);
  assert.equal(location(res), `/lead-lists/${list}`);
  assert.equal(await count('lead', sue.id), 0);
  assert.equal(await count('note', sue.id), 0);
  assert.equal(await count('lead_list', sue.id), 1);
  assert.equal((await post(`/lead-lists/leads/${lead}/delete`, {}, sue.cookie)).status, 404);
});

test('every post from another website is refused', async () => {
  const evil = 'https://evil.example';
  const lead = await idOf('select id from lead where account_id = $1 limit 1', [sam.id]);
  const before = [await count('lead_list'), await count('lead'), await count('note')];
  const forged: [string, Record<string, string>][] = [
    ['/lead-lists', { name: 'Forged' }],
    ['/lead-lists/leads', { business_id: String(bakery) }],
    [`/lead-lists/leads/${lead}/stage`, { stage: 'lost' }],
    [`/lead-lists/leads/${lead}/delete`, {}],
    [`/lead-lists/leads/${lead}/notes`, { body: 'Forged' }],
    ['/lead-lists/notes/1', { body: 'Forged' }],
    ['/lead-lists/notes/1/delete', {}],
  ];
  for (const [path, fields] of forged)
    assert.equal((await post(path, fields, sam.cookie, evil)).status, 403, path);
  assert.deepEqual([await count('lead_list'), await count('lead'), await count('note')], before);
  assert.deepEqual(await db.query("select id from lead_list where name = 'Forged'"), []);
});

test("the business page's Save as a lead button works for a seller", async () => {
  const page = await (await get(`/businesses/${bakery}`, sue.cookie)).text();
  const form = /<form method="post" action="\/lead-lists\/leads">.*?<\/form>/s.exec(page)![0];
  assert.match(form, new RegExp(`name="business_id" value="${bakery}"`));
  // Sue's list is the only one she has: an old lead was deleted, so the save works again.
  const res = await post('/lead-lists/leads', { business_id: String(bakery) }, sue.cookie);
  assert.equal(res.status, 303);
  assert.equal(await count('lead', sue.id), 1);
});

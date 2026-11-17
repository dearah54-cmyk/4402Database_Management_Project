import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { createApp } from '../src/app.tsx';
import { asUser } from '../src/db.ts';
import { freshDb, signInAs } from './helpers.ts';

const db = await freshDb();
const app = createApp(db);
after(() => db.close());

/** Presses a form button the way a browser does, from one of our own pages. */
function post(
  path: string,
  fields: Record<string, string>,
  cookie = '',
  origin = 'http://localhost',
) {
  return app.request(path, {
    method: 'POST',
    body: new URLSearchParams(fields),
    headers: { origin, cookie },
  });
}

test('choosing an account signs you in, and the menu shows who you are', async () => {
  const [{ id }] = await db.query<{ id: number }>(
    "insert into account (name, email, role) values ('Pat Seller', 'pat@test.example', 'seller') returning id",
  );
  const res = await post('/sign-in', { account: String(id) });
  assert.equal(res.status, 303);
  assert.equal(res.headers.get('location'), '/');
  const cookie = res.headers.get('set-cookie') ?? '';
  assert.match(cookie, new RegExp(`^account=${id};`));
  assert.match(cookie, /HttpOnly/i);
  assert.match(cookie, /SameSite=Lax/i);
  assert.match(cookie, /Path=\//);

  const page = await (
    await app.request('/sources', { headers: { cookie: `account=${id}` } })
  ).text();
  assert.match(page, /Pat Seller \(seller\)/);
  assert.match(page, />Sign out</);
  assert.doesNotMatch(page, />Sign in</);
  assert.match(await (await app.request('/sources')).text(), />Sign in</);
});

test('signing out clears the cookie', async () => {
  const out = await post('/sign-in/out', {}, 'account=1');
  assert.equal(out.status, 303);
  assert.equal(out.headers.get('location'), '/sign-in');
  assert.match(out.headers.get('set-cookie') ?? '', /^account=;.*Max-Age=0/i);
});

test('an unknown account id is refused, and a bad cookie means nobody', async () => {
  for (const account of ['9999', 'abc', '', '1e3', '99999999999']) {
    const res = await post('/sign-in', { account });
    assert.equal(res.status, 422, account);
    assert.equal(res.headers.get('set-cookie'), null);
    assert.match(await res.text(), /There is no such account/);
  }
  const page = await (await app.request('/sources', { headers: { cookie: 'account=abc' } })).text();
  assert.match(page, />Sign in</);
});

test('the sign-in page lists every account', async () => {
  await signInAs(db, 'developer');
  const page = await (await app.request('/sign-in')).text();
  assert.match(page, /Test developer \(developer\)/);
  assert.match(page, /Nobody is signed in/);
});

test('the sign-in page groups people by role, the oldest account of each role first', async () => {
  const names = {
    curator: 'Cura',
    contributor: 'Cona',
    owner: 'Owna',
    seller: 'Sella',
    developer: 'Deva',
  };
  // Added newest role first, and two of each, to show the page does not just follow the ids.
  for (const [role, name] of Object.entries(names).reverse()) {
    for (const x of ['1', '2']) {
      await db.query('insert into account (name, email, role) values ($1, $2, $3)', [
        `${name} ${x}`,
        `${name.toLowerCase()}${x}@group.example`,
        role,
      ]);
    }
  }
  const page = await (await app.request('/sign-in')).text();
  const at = (text: string) => page.indexOf(text);
  const headings = ['Curators', 'Contributors', 'Owners', 'Sellers', 'Developers'];
  for (const heading of headings) assert.match(page, new RegExp(`<h2>${heading}</h2>`));
  const order = headings.map((heading) => at(`<h2>${heading}</h2>`));
  assert.deepEqual(
    order,
    order.toSorted((a, b) => a - b),
    'headings run curator to developer',
  );
  assert.ok(at('Cura 1 (curator)') < at('Cura 2 (curator)'));
  assert.ok(at('Cura 2 (curator)') < at('<h2>Contributors</h2>'));
  assert.ok(
    at('<h2>Sellers</h2>') < at('Sella 1 (seller)') &&
      at('Sella 2 (seller)') < at('<h2>Developers</h2>'),
  );
  // Each button is in a paragraph of its own.
  const everyone = await db.query('select id from account');
  assert.equal(page.match(/<p><button name="account"/g)?.length, everyone.length);
});

test('a form posted to /sign-in from another website is refused', async () => {
  const res = await post('/sign-in', { account: '1' }, '', 'https://evil.example');
  assert.equal(res.status, 403);
  assert.equal(res.headers.get('set-cookie'), null);
});

test('only a curator may change sources: signed out goes to sign-in, a seller gets 403', async () => {
  const fields = { name: 'Gate test', homepage: 'https://example.com' };
  const signedOut = await post('/sources', fields);
  assert.equal(signedOut.status, 303);
  assert.equal(signedOut.headers.get('location'), '/sign-in');

  const seller = await signInAs(db, 'seller');
  const [source] = await db.query<{ id: number }>('select id from source limit 1');
  for (const [path, method] of [
    ['/sources', 'POST'],
    [`/sources/${source.id}`, 'GET'],
    [`/sources/${source.id}`, 'POST'],
    [`/sources/${source.id}/delete`, 'POST'],
  ]) {
    const res = await app.request(path, {
      method,
      body: method === 'POST' ? new URLSearchParams(fields) : undefined,
      headers: { origin: 'http://localhost', cookie: seller },
    });
    assert.equal(res.status, 403, `${method} ${path}`);
  }
  const page = await (await post('/sources', fields, seller)).text();
  assert.match(page, /signed in as Test seller \(seller\)/);
  assert.match(page, /This page is for: curator/);
  assert.match(page, /href="\/sign-in"/);
  assert.deepEqual(await db.query("select id from source where name = 'Gate test'"), []);

  const curator = await signInAs(db, 'curator');
  assert.equal((await post('/sources', fields, curator)).status, 303);
  assert.equal(
    (await app.request(`/sources/${source.id}`, { headers: { cookie: curator } })).status,
    200,
  );
  await db.exec("delete from source where name = 'Gate test'");
  // Only a curator is shown the add form and the edit links.
  const listAs = async (cookie: string) =>
    (await app.request('/sources', { headers: { cookie } })).text();
  assert.match(await listAs(curator), /Add a source/);
  assert.match(await listAs(curator), /href="\/sources\/\d+"/);
  assert.doesNotMatch(await listAs(seller), /Add a source|href="\/sources\/\d+"/);
  // Everyone may still read the list.
  assert.equal((await app.request('/sources')).status, 200);
});

test('the signed-in person shows on a page that fails too, and two requests never mix', async (t) => {
  t.mock.method(console, 'error', () => {}); // the app logs the error it shows
  const failing = createApp(db);
  failing.get('/boom', () => {
    throw new Error('boom');
  });
  const res = await failing.request('/boom', { headers: { cookie: await signInAs(db, 'owner') } });
  assert.equal(res.status, 500);
  assert.match(await res.text(), /Test owner \(owner\)/);

  const [curator, seller] = [await signInAs(db, 'curator'), await signInAs(db, 'seller')];
  const pages = await Promise.all(
    [curator, seller, curator, seller].map(async (cookie) =>
      (await app.request('/sign-in', { headers: { cookie } })).text(),
    ),
  );
  assert.deepEqual(
    pages.map((page) => /signed in as Test (\w+)/.exec(page)?.[1]),
    ['curator', 'seller', 'curator', 'seller'],
  );
});

test('asUser shows each account only its own private rows', async () => {
  const ids: number[] = [];
  for (const x of ['a', 'b']) {
    const [row] = await db.query<{ id: number }>(
      "insert into account (name, email, role) values ($1, $2, 'seller') returning id",
      [`Private ${x}`, `private-${x}@test.example`],
    );
    ids.push(row.id);
  }
  const [a, b] = ids;
  await db.exec(`
    create table secret (id integer generated always as identity primary key, account_id integer not null references account, body text not null);
    alter table secret enable row level security;
    create policy secret_owner on secret using (account_id = current_setting('app.user_id')::integer);`);
  await db.query(
    "insert into secret (account_id, body) values ($1, 'a one'), ($1, 'a two'), ($2, 'b one')",
    [a, b],
  );
  const bodies = (id: number) =>
    asUser(db, id, (tx) => tx.query('select body from secret order by id'));

  assert.deepEqual(await bodies(a), [{ body: 'a one' }, { body: 'a two' }]);
  assert.deepEqual(await bodies(b), [{ body: 'b one' }]);

  // Inserting a row for someone else is refused.
  await assert.rejects(
    asUser(db, a, (tx) =>
      tx.query("insert into secret (account_id, body) values ($1, 'forged')", [b]),
    ),
    /row-level security/,
  );
  // Changing or deleting someone else's rows finds nothing to change.
  const touched = await asUser(db, b, async (tx) => [
    await tx.query("update secret set body = 'x' where account_id = $1 returning id", [a]),
    await tx.query('delete from secret where account_id = $1 returning id', [a]),
  ]);
  assert.deepEqual(touched, [[], []]);

  // Afterwards the plain connection is the owner again and sees every row.
  assert.equal((await db.query('select id from secret')).length, 3);
  assert.deepEqual(await db.query("select current_setting('app.user_id', true) as id"), [
    { id: '' },
  ]);

  // A plain view runs with its owner's rights and skips the policy. security_invoker keeps it.
  await db.exec(`
    create view secret_plain as select body from secret;
    create view secret_safe with (security_invoker = true) as select body from secret;`);
  assert.equal((await asUser(db, b, (tx) => tx.query('select body from secret_plain'))).length, 3);
  assert.deepEqual(await asUser(db, b, (tx) => tx.query('select body from secret_safe')), [
    { body: 'b one' },
  ]);
  await db.exec('drop view secret_plain, secret_safe; drop table secret');
});

test('asUser cannot touch schema_migrations or change the schema', async () => {
  const [{ id }] = await db.query<{ id: number }>('select id from account limit 1');
  const as = (sql: string) => asUser(db, id, (tx) => tx.exec(sql));
  await assert.rejects(as('delete from schema_migrations'), /permission denied/);
  await assert.rejects(as('select * from schema_migrations'), /permission denied/);
  await assert.rejects(as('create table hack (x int)'), /permission denied/);
});

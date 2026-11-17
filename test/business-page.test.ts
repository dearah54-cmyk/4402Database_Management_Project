import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import type { Role } from '../src/account.tsx';
import { createApp } from '../src/app.tsx';
import { freshDb, signInAs } from './helpers.ts';

const db = await freshDb();
const app = createApp(db);
after(() => db.close());

// The Old State Capitol. A degree of latitude is about 69 miles, so 0.0145 degrees is about a mile.
const capitol = { latitude: 30.4467, longitude: -91.189 };
const mile = 0.0145;

async function add(name: string, fields: Record<string, unknown> = {}): Promise<number> {
  const row = { source_id: 1, status: 'open', in_parish: true, address_id: name, ...fields, name };
  const names = Object.keys(row);
  const [{ id }] = await db.query<{ id: number }>(
    `insert into business (${names.join(', ')}) values (${names.map((_, i) => `$${i + 1}`).join(', ')}) returning id`,
    Object.values(row),
  );
  return id;
}
/** A point this many miles north of the Capitol. */
const north = (miles: number) => ({ ...capitol, latitude: capitol.latitude + miles * mile });

const centre = await add('OLD STATE CAPITOL GIFT SHOP', { ...north(0), street: '100 NORTH BLVD' });
const near = await add('CAFE NERO', { ...north(0.25), street: '2 MAIN ST' });
const nearer = await add('CAFE DU MONDE', { ...north(0.1), street: '1 MAIN ST' });
const mileAndAHalf = await add('FAR CAFE', north(1.5));
await add('CHICAGO CAFE', { ...north(0.05), in_parish: false });
const nowhere = await add('NO POINT AT ALL');

const get = (path: string, cookie?: string) =>
  app.request(path, { headers: cookie ? { cookie } : {} });
const text = async (path: string, cookie?: string) => (await get(path, cookie)).text();
/** The names that link to a business page, in the order the page shows them. */
const linked = (html: string) =>
  [...html.matchAll(/<a href="\/businesses\/\d+">([^<]*)<\/a>/g)].map((m) => m[1]);

// What each role is shown on a business page, as the spec lists it.
const section: Record<Role, RegExp> = {
  curator: new RegExp(`<a href="/curator/businesses/${centre}">Edit, close or merge</a>`),
  contributor: new RegExp(`<a href="/suggest/new\\?business=${centre}">Suggest a fix</a>`),
  owner: new RegExp(`<a href="/my-business/claim\\?business=${centre}">Claim this business</a>`),
  seller:
    /<form method="post" action="\/lead-lists\/leads">.*<button>Save as a lead<\/button>.*<\/form>/,
  developer: new RegExp(
    `From the API: <code>GET /api/businesses/${centre}</code> with your key \\(see <a href="/api-keys">API keys</a>\\)`,
  ),
};

test('a signed-in role sees its own line under "What you can do", and no other role\'s', async () => {
  for (const role of Object.keys(section) as Role[]) {
    const html = await text(`/businesses/${centre}`, await signInAs(db, role));
    assert.match(html, /<h2>What you can do<\/h2>/, role);
    assert.match(html, section[role], role);
    for (const other of Object.keys(section) as Role[]) {
      if (other !== role)
        assert.doesNotMatch(html, section[other], `${role} must not see ${other}`);
    }
  }
});

test("the seller's button is a form that posts the business id", async () => {
  const html = await text(`/businesses/${centre}`, await signInAs(db, 'seller'));
  const form =
    /<form method="post" action="\/lead-lists\/leads">(.*?)<\/form>/.exec(html)?.[1] ?? '';
  assert.match(form, new RegExp(`<input type="hidden" name="business_id" value="${centre}"`));
  assert.match(form, /<p><button>Save as a lead<\/button><\/p>/);
  // Everyone else's lines are links, not forms.
  const curatorHtml = await text(`/businesses/${centre}`, await signInAs(db, 'curator'));
  assert.doesNotMatch(curatorHtml, /action="\/lead-lists\/leads"/);
});

test('a visitor who is not signed in sees no "What you can do"', async () => {
  const html = await text(`/businesses/${centre}`);
  assert.doesNotMatch(html, /What you can do/);
  assert.doesNotMatch(
    html,
    /Edit, close or merge|Suggest a fix|Claim this business|Save as a lead|From the API/,
  );
  assert.match(html, /OLD STATE CAPITOL GIFT SHOP/);
});

test('the business page lists the 10 closest other businesses within a mile, nearest first', async () => {
  const html = await text(`/businesses/${centre}`);
  assert.match(html, /<h2>Nearby<\/h2>/);
  // Not itself, not the one 1.5 miles away, not the one outside the parish, not the one with no point.
  assert.deepEqual(linked(html), ['CAFE DU MONDE', 'CAFE NERO']);
  assert.match(
    html,
    new RegExp(`<a href="/businesses/${nearer}">CAFE DU MONDE</a>, 1 MAIN ST \\(0\\.10 miles\\)`),
  );
  assert.match(
    html,
    new RegExp(`<a href="/businesses/${near}">CAFE NERO</a>, 2 MAIN ST \\(0\\.25 miles\\)`),
  );
  assert.match(
    html,
    new RegExp(`<a href="/businesses\\?near=${centre}&amp;miles=1">See all nearby</a>`),
  );
  assert.ok(mileAndAHalf > 0 && nowhere > 0);
});

test('Nearby shows at most 10, even when more are as close, and never the business itself', async () => {
  // 14 neighbours at the very same spot, and two businesses there that sort before and after them.
  const spot = north(40);
  await db.exec(
    `insert into business (source_id, name, status, in_parish, address_id, latitude, longitude)
     select 1, 'NEIGHBOUR ' || lpad(n::text, 2, '0'), 'open', true, 'n' || n, ${spot.latitude}, ${spot.longitude}
     from generate_series(1, 14) n`,
  );
  const first = await add('CROWDED SHOP', spot);
  const last = await add('ZZ LAST SHOP', spot);
  for (const [id, name] of [
    [first, 'CROWDED SHOP'],
    [last, 'ZZ LAST SHOP'],
  ] as const) {
    const names = linked(await text(`/businesses/${id}`));
    assert.equal(names.length, 10, name);
    assert.ok(!names.includes(name), name);
  }
});

test('a business with no point has no Nearby section; one with no neighbours says so', async () => {
  const html = await text(`/businesses/${nowhere}`);
  assert.doesNotMatch(html, /Nearby/);
  assert.doesNotMatch(html, /See all nearby/);
  const lonely = await add('LONELY SHOP', { latitude: 30.9, longitude: -91.9 });
  const alone = await text(`/businesses/${lonely}`);
  assert.match(alone, /<h2>Nearby<\/h2>/);
  assert.match(alone, /No other open businesses within 1 mile/);
});

test('a business outside the parish looks for neighbours outside it too', async () => {
  const [outside] = await db.query<{ id: number }>(
    "select id from business where name = 'CHICAGO CAFE'",
  );
  const names = linked(await text(`/businesses/${outside.id}`));
  assert.deepEqual(names.toSorted(), ['CAFE DU MONDE', 'CAFE NERO', 'OLD STATE CAPITOL GIFT SHOP']);
  // And a parish business does not list it.
  assert.ok(!linked(await text(`/businesses/${centre}`)).includes('CHICAGO CAFE'));
  // "See all nearby" asks for outside businesses too, so it lists the same neighbours (and itself).
  const seeAll =
    /href="(\/businesses\?near=[^"]*)">See all nearby/
      .exec(await text(`/businesses/${outside.id}`))?.[1]
      .replaceAll('&amp;', '&') ?? '';
  assert.match(seeAll, /&outside=on$/);
  assert.deepEqual(linked(await text(seeAll)).toSorted(), [
    'CAFE DU MONDE',
    'CAFE NERO',
    'CHICAGO CAFE',
    'OLD STATE CAPITOL GIFT SHOP',
  ]);
});

test('?near= lists the businesses within that many miles, nearest first, with a miles column', async () => {
  const html = await text(`/businesses?near=${centre}&miles=1`);
  assert.deepEqual(linked(html), ['OLD STATE CAPITOL GIFT SHOP', 'CAFE DU MONDE', 'CAFE NERO']);
  assert.match(html, /<th>Miles<\/th>/);
  assert.match(html, /<td>0\.00<\/td>/);
  assert.match(html, /<td>0\.10<\/td>/);
  assert.match(html, /<td>0\.25<\/td>/);
  assert.match(html, /OLD STATE CAPITOL GIFT SHOP/);
  // Two miles takes in the one 1.5 miles away, last.
  assert.deepEqual(linked(await text(`/businesses?near=${centre}&miles=2`)).slice(-1), [
    'FAR CAFE',
  ]);
  // The form keeps the point and the distance when it searches again.
  assert.match(html, new RegExp(`<input type="hidden" name="near" value="${centre}"`));
  assert.match(html, /name="miles" type="number" min="1" max="25" value="1"/);
  assert.match(html, /Miles from OLD STATE CAPITOL GIFT SHOP/);
});

test('the other filters still work with ?near=', async () => {
  assert.deepEqual(linked(await text(`/businesses?near=${centre}&miles=2&q=cafe`)), [
    'CAFE DU MONDE',
    'CAFE NERO',
    'FAR CAFE',
  ]);
  assert.deepEqual(linked(await text(`/businesses?near=${centre}&miles=2&q=nero`)), ['CAFE NERO']);
  assert.deepEqual(linked(await text(`/businesses?near=${centre}&miles=2&q=chicago`)), []);
  assert.deepEqual(linked(await text(`/businesses?near=${centre}&miles=1&q=chicago&outside=on`)), [
    'CHICAGO CAFE',
  ]);
});

test('?miles= is a whole number from 1 to 25, and 1 when it is missing or odd', async () => {
  const miles = async (value: string) =>
    /name="miles" type="number" min="1" max="25" value="(\d+)"/.exec(
      await text(`/businesses?near=${centre}${value}`),
    )?.[1];
  assert.equal(await miles(''), '1');
  assert.equal(await miles('&miles=abc'), '1');
  assert.equal(await miles('&miles=0'), '1');
  assert.equal(await miles('&miles=-5'), '1');
  assert.equal(await miles('&miles=2.7'), '2');
  assert.equal(await miles('&miles=7'), '7');
  assert.equal(await miles('&miles=25'), '25');
  assert.equal(await miles('&miles=26'), '25');
  assert.equal(await miles('&miles=1e20'), '25');
  assert.equal(await miles('&miles=99999999999999999999'), '25');
});

test('a near that is no business, or has no point, is no filter', async () => {
  const everyone = linked(await text('/businesses')).length;
  assert.ok(everyone > 4);
  for (const value of ['999999', 'abc', '', '99999999999', `${nowhere}`, '-1', '1e3']) {
    const html = await text(`/businesses?near=${value}`);
    assert.equal(linked(html).length, everyone, `near=${value}`);
    assert.doesNotMatch(html, /<th>Miles<\/th>/, `near=${value}`);
  }
});

test('Next and Previous keep near and miles', async () => {
  const crowd = await add('CROWD CENTRE', north(80));
  await db.exec(
    `insert into business (source_id, name, status, in_parish, address_id, latitude, longitude)
     select 1, 'CROWD ' || lpad(n::text, 2, '0'), 'open', true, 'c' || n, 30.4467 + 80 * 0.0145, -91.189
     from generate_series(1, 60) n`,
  );
  const first = await text(`/businesses?near=${crowd}&miles=3`);
  assert.equal(linked(first).length, 50);
  const next = /href="(\?[^"]*)">Next/.exec(first)?.[1].replaceAll('&amp;', '&') ?? '';
  const params = new URLSearchParams(next);
  assert.equal(params.get('near'), String(crowd));
  assert.equal(params.get('miles'), '3');
  assert.equal(params.get('page'), '2');
  const second = await text(`/businesses${next}`);
  assert.equal(linked(second).length, 11, '61 businesses in all: 50, then 11');
  assert.match(second, />Previous</);
  // The way back to a search anywhere keeps the other filters and drops the distance.
  const away =
    /href="(\?[^"]*)">Search everywhere again/.exec(second)?.[1].replaceAll('&amp;', '&') ?? '';
  assert.equal(away, '?');
  const withQ = await text(`/businesses?near=${crowd}&miles=3&q=crowd&page=2`);
  const awayQ =
    /href="(\?[^"]*)">Search everywhere again/.exec(withQ)?.[1].replaceAll('&amp;', '&') ?? '';
  assert.equal(awayQ, '?q=crowd');
});

test('every filter, link and heading the list had before is still there', async () => {
  const html = await text('/businesses');
  for (const label of ['Name', 'Industry', 'ZIP code', 'Include businesses outside the parish']) {
    assert.match(html, new RegExp(label));
  }
  assert.doesNotMatch(html, /<th>Miles<\/th>/);
  assert.doesNotMatch(html, /name="near"/);
  assert.match(html, /<th>Street and ZIP<\/th>/);
});

test("the developer's line shows the API address as text, because a link cannot send a key", async () => {
  const html = await text(`/businesses/${centre}`, await signInAs(db, 'developer'));
  assert.doesNotMatch(html, /href="\/api\/businesses/);
  assert.match(html, /<a href="\/api-keys">API keys<\/a>/);
});

test('a merged business shows no role links, since the screens they lead to answer 404 for it', async () => {
  const old = await add('OLD SHOP');
  await db.query('update business set merged_into_id = $1 where id = $2', [centre, old]);
  for (const role of Object.keys(section) as Role[]) {
    const html = await text(`/businesses/${old}`, await signInAs(db, role));
    assert.match(
      html,
      /Merged into <a href="\/businesses\/\d+">OLD STATE CAPITOL GIFT SHOP<\/a>/,
      role,
    );
    assert.doesNotMatch(html, /What you can do/, role);
    assert.doesNotMatch(
      html,
      /Edit, close or merge|Suggest a fix|Claim this business|Save as a lead|From the API/,
      role,
    );
  }
});

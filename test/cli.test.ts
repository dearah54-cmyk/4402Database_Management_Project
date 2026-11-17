import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { runCommand, searchCommand, UsageError, USAGE } from '../src/cli.ts';
import { importParish } from '../src/parish.ts';
import { freshDb } from './helpers.ts';

const db = await freshDb();
after(() => db.close());

// Sixty cafes in the parish (a page holds fifty), one outside it, and two shops with no "cafe" in the name.
const cafe = (i: number, fields: Record<string, unknown> = {}) => ({
  taccount: String(i).padStart(8, '0'),
  tname: `CAFE ${String(i).padStart(2, '0')}`,
  location: 'Baton Rouge(EBR School Dist) 1701',
  topendate: '2015-03-02T00:00:00.000',
  tstatus: 'O',
  tnaic: '722000',
  naicname: 'Food Services & Drinking Places',
  naicgroupname: 'Accommodation and Food Services',
  tfilingstatus: String(5000 + i),
  tphysicaladdress1: `${i} MAIN ST`,
  tphysicalcity: 'BATON ROUGE',
  tphysicalzipcode5: '70808',
  geolocation: { latitude: '30.40', longitude: '-91.15' },
  ...fields,
});
await importParish(
  db,
  [
    ...Array.from({ length: 60 }, (_, i) => cafe(i + 1)),
    cafe(61, {
      tname: 'CAFE FAR AWAY',
      location: 'Outside EBR Parish',
      tphysicalzipcode5: '70767',
      geolocation: { latitude: '30.462', longitude: '-91.206' },
    }),
    cafe(62, {
      tname: 'BOOKSHOP',
      tnaic: '451000',
      naicname: 'Sporting Goods, Hobby, Book Stores',
      tphysicalzipcode5: '70802',
      geolocation: { latitude: '30.60', longitude: '-91.15' },
    }),
    cafe(63, { tname: 'CAFE WITHOUT A POINT', geolocation: { human_address: '{}' } }),
  ],
  [],
);

const lines = (text: string) => text.split('\n');

test('search prints a plain text table of what the website would show', async () => {
  const out = lines(await searchCommand(db, ['cafe', '--zip', '70808']));
  assert.match(out[0], /^id +name +street +zip +status +industry$/);
  assert.match(out[1], /^-+ +-+ +-+ +-+ +-+ +-+$/);
  assert.match(out[2], /^\d+ +CAFE 01 +1 MAIN ST +70808 +open +Food Services & Drinking Places$/);
  // Fifty rows on a page, then a line about the pages.
  assert.equal(out.length, 2 + 50 + 2);
  assert.equal(out.at(-1), 'Rows 1 to 50. More: add --page 2.');
});

test('search shows other pages, and says when there are none', async () => {
  const out = lines(await searchCommand(db, ['cafe', '--page', '2']));
  assert.equal(out.length, 2 + 11 + 2, 'the 11 cafes after the first 50, then the last lines');
  assert.equal(out.at(-1), 'Rows 51 to 61.');
  assert.equal(await searchCommand(db, ['cafe', '--page', '9']), 'No page 9.');
  assert.equal(await searchCommand(db, ['nothing', 'like', 'this']), 'No businesses found.');
});

test('search leaves out businesses outside the parish unless asked', async () => {
  assert.doesNotMatch(await searchCommand(db, ['far', 'away']), /FAR AWAY/);
  assert.match(await searchCommand(db, ['far', 'away', '--outside']), /CAFE FAR AWAY.*70767/);
});

test('search filters by industry id', async () => {
  const [{ id }] = await db.query<{ id: number }>(
    "select id from industry where naics_code = '451000'",
  );
  const out = await searchCommand(db, ['--industry', String(id)]);
  assert.match(out, /BOOKSHOP/);
  assert.doesNotMatch(out, /CAFE/);
});

test('search --near lists the closest first with a miles column', async () => {
  const [{ id }] = await db.query<{ id: number }>("select id from business where name = 'CAFE 01'");
  const out = lines(await searchCommand(db, ['--near', String(id), '--miles', '2']));
  assert.match(out[0], /status +industry +miles$/);
  assert.match(out[2], /CAFE 01 .* 0\.00$/, 'the business itself is at 0 miles');
  // All 60 cafes are at the same spot, so the bookshop (about 14 miles north) can only be on page 2.
  const second = await searchCommand(db, ['--near', String(id), '--miles', '2', '--page', '2']);
  assert.doesNotMatch(second, /BOOKSHOP|WITHOUT A POINT/);
  const far = await searchCommand(db, ['--near', String(id), '--miles', '25', '--page', '2']);
  assert.match(
    far,
    /BOOKSHOP +62 MAIN ST +70802 +open +Sporting Goods, Hobby, Book Stores +1\d\.\d\d$/m,
  );
  assert.doesNotMatch(far, /WITHOUT A POINT/, 'a business with no point never matches');
});

test('search refuses what it cannot use, and says why', async () => {
  const bad = (args: string[], message: RegExp) =>
    assert.rejects(
      searchCommand(db, args),
      (err) => err instanceof UsageError && message.test(err.message),
    );
  await bad(['--page', '0'], /--page must be a whole number from 1/);
  await bad(['--page', 'two'], /--page/);
  await bad(['--industry', 'food'], /--industry must be an industry id/);
  await bad(['--near', 'cafe'], /--near must be a business id/);
  await bad(['--near', '999999'], /does not exist or has no place on the map/);
  await bad(['--miles', '3'], /--miles needs --near/);
  await bad(['--wat'], /Unknown option '--wat'/);
  const [{ id }] = await db.query<{ id: number }>(
    "select id from business where name = 'CAFE WITHOUT A POINT'",
  );
  await bad(['--near', String(id)], /no place on the map/);
});

test('queries prints every test query with its answer', async () => {
  const out: string[] = [];
  await runCommand(db, 'queries', [], (text) => out.push(text));
  assert.match(out[0], /^# Test queries/);
  assert.match(out[0], /## 5\. /);
});

test('a missing or unknown command is a usage error', async () => {
  await assert.rejects(runCommand(db, undefined, []), UsageError);
  await assert.rejects(runCommand(db, 'dance', []), /Unknown command: dance/);
  await assert.rejects(runCommand(db, 'import', ['--now']), /import takes no options/);
});

test('npm run cli with no command prints the usage and exits with 2', () => {
  const root = join(import.meta.dirname, '..');
  // DATABASE_URL points nowhere: a usage mistake must not open any database.
  const run = spawnSync(process.execPath, ['--import', 'tsx', 'src/cli.ts'], {
    cwd: root,
    encoding: 'utf8',
    env: { ...process.env, DATABASE_URL: 'postgres://nobody@127.0.0.1:1/none' },
  });
  assert.equal(run.status, 2);
  assert.ok(run.stderr.includes('Say what to do.'));
  assert.ok(run.stderr.includes(USAGE));
  assert.equal(run.stdout, '');
});

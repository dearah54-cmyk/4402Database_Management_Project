import assert from 'node:assert/strict';
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { createApp } from '../src/app.tsx';
import { Chart } from '../src/chart.tsx';
import { loadMetrics, parseMetric } from '../src/metrics.ts';
import { loadSamples } from '../src/migrate.ts';
import { freshDb } from './helpers.ts';

const db = await freshDb();
await loadSamples(db);
const folders: string[] = [];
after(async () => {
  await db.close();
  await Promise.all(folders.map((dir) => rm(dir, { recursive: true, force: true })));
});

async function folderWith(files: Record<string, string>): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'metrics-'));
  folders.push(dir);
  for (const [name, text] of Object.entries(files)) await writeFile(join(dir, name), text);
  return dir;
}

test('every file in db/metrics parses, runs on the sample rows and draws without an error box', async () => {
  const files = (await readdir(new URL('../db/metrics', import.meta.url))).filter((f) =>
    f.endsWith('.sql'),
  );
  const metrics = await loadMetrics(db);
  assert.deepEqual(
    metrics.map((m) => m.file),
    files.toSorted(),
  );
  for (const m of metrics) {
    assert.equal(m.error, undefined, `${m.file}: ${m.error}`);
    assert.ok(m.title, m.file);
    const html = String(Chart({ m }));
    assert.match(html, /<figcaption>/, m.file);
    assert.doesNotMatch(html, /class="error"|NaN|undefined/, m.file);
  }
});

test('the header gives the title, the chart and the notes; the rest is the SQL', () => {
  const m = parseMetric(
    'a.sql',
    '-- Title\n-- chart: bar\n-- note: one\n-- note: two\nselect 1 as "x";\n',
  );
  assert.deepEqual(
    [m.title, m.chart, m.notes, m.sql],
    ['Title', 'bar', ['one', 'two'], 'select 1 as "x";'],
  );
});

test('a bad header is refused with a sentence that names the file', () => {
  assert.throws(
    () => parseMetric('09_odd.sql', '-- Title\n-- chart: pie\nselect 1;'),
    /db\/metrics\/09_odd\.sql: the second line must be -- chart: followed by one of line, bar, tiles, table, dots/,
  );
  assert.throws(
    () => parseMetric('a.sql', 'select 1;'),
    /db\/metrics\/a\.sql: the first line must be the title/,
  );
  assert.throws(
    () => parseMetric('a.sql', '-- T\n-- chart: bar\n'),
    /db\/metrics\/a\.sql has a header but no SQL/,
  );
});

test('one broken metric shows its error and the others still draw', async () => {
  const dir = await folderWith({
    '1_ok.sql': '-- Fine\n-- chart: tiles\nselect 5 as "Five";',
    '2_sql.sql': '-- Bad SQL\n-- chart: bar\nselect from nowhere_at_all;',
    '3_head.sql': '-- Bad header\n-- chart: pie\nselect 1;',
  });
  const [ok, sql, head] = await loadMetrics(db, dir);
  assert.equal(ok.error, undefined);
  assert.match(sql.error ?? '', /nowhere_at_all/);
  assert.match(head.error ?? '', /^db\/metrics\/3_head\.sql: the second line/);
  assert.match(
    String(Chart({ m: sql })),
    /<p class="error">db\/metrics\/2_sql\.sql: [^<]*nowhere_at_all/,
  );
  assert.match(String(Chart({ m: ok })), />5</);
});

test('a result is cached for the same database and file, and an edited file runs again', async () => {
  const dir = await folderWith({ '1_a.sql': '-- A\n-- chart: tiles\nselect random() as "r";' });
  const [first] = await loadMetrics(db, dir);
  assert.equal((await loadMetrics(db, dir))[0], first);
  await writeFile(join(dir, '1_a.sql'), '-- A\n-- chart: tiles\nselect random() as "r", 1 as "s";');
  assert.deepEqual((await loadMetrics(db, dir))[0].columns, ['r', 's']);
});

test('/numbers answers 200 signed out, with a search box and every metric', async () => {
  const res = await createApp(db).request('/numbers');
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.match(html, /<h1>Numbers<\/h1>/);
  assert.match(
    html,
    /<form method="get" action="\/businesses" role="search"><input type="search" name="q"/,
  );
  for (const m of await loadMetrics(db)) assert.ok(html.includes(m.title), m.title);
  assert.doesNotMatch(html, /class="error"/);
  // Numbers is the first link in the menu.
  assert.match(
    html,
    /<nav><ul><li><a href="\/numbers"><strong>Biz-Radar<\/strong><\/a><\/li><li><a href="\/numbers">Numbers<\/a>/,
  );
});

test('/ goes to /numbers', async () => {
  const res = await createApp(db).request('/');
  assert.equal(res.status, 302);
  assert.equal(res.headers.get('location'), '/numbers');
});

test('a failed metric is not cached, so it runs again once it is fixed', async () => {
  await db.exec('drop table if exists metric_probe');
  const dir = await folderWith({
    '1_p.sql': '-- Probe\n-- chart: tiles\nselect n as "N" from metric_probe;',
  });
  assert.match(
    (await loadMetrics(db, dir))[0].error ?? '',
    /^db\/metrics\/1_p\.sql: .*metric_probe/,
  );
  await db.exec('create table metric_probe as select 7 as n');
  const [again] = await loadMetrics(db, dir);
  assert.equal(again.error, undefined);
  assert.deepEqual(again.rows, [{ N: 7 }]);
  await db.exec('drop table metric_probe');
});

test('an edited file replaces its cache entry, and a hit needs the same text', async () => {
  const dir = await folderWith({ '1_e.sql': '-- E\n-- chart: tiles\nselect 1 as "one";' });
  const [first] = await loadMetrics(db, dir);
  await writeFile(join(dir, '1_e.sql'), '-- E\n-- chart: tiles\nselect 2 as "two";');
  const [second] = await loadMetrics(db, dir);
  assert.deepEqual(second.columns, ['two']);
  assert.notEqual(second, first);
  assert.equal((await loadMetrics(db, dir))[0], second);
});

test('a blank line in the header does not drop the notes', () => {
  const m = parseMetric('a.sql', '-- T\n-- chart: bar\n\n-- note: one\n\n-- note: two\nselect 1;');
  assert.deepEqual(m.notes, ['one', 'two']);
  assert.equal(m.sql, 'select 1;');
});

test('two statements are refused, with a sentence on PostgreSQL and the driver error on PGlite', async () => {
  const dir = await folderWith({
    '1_two.sql': '-- Two\n-- chart: tiles\nselect 1 as a; select 2 as b;',
  });
  const [m] = await loadMetrics(db, dir);
  assert.ok(m.error, 'two statements must be an error');
  if (process.env.TEST_DATABASE_URL)
    assert.match(m.error, /db\/metrics\/1_two\.sql: write one SQL statement/);
});

test('"Open now" says it counts both datasets', async () => {
  const [glance] = await loadMetrics(db);
  assert.match(glance.notes.join(' '), /both city datasets.*appear twice/);
});

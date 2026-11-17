import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Chart } from '../src/chart.tsx';
import type { Metric } from '../src/metrics.ts';

function draw(chart: Metric['chart'], rows: Record<string, unknown>[]): string {
  const m: Metric = {
    file: 'x.sql',
    title: 'T',
    chart,
    notes: ['a note'],
    sql: '',
    columns: rows[0] ? Object.keys(rows[0]) : [],
    rows,
  };
  return String(Chart({ m }));
}

test('an empty result says so, whatever the chart', () => {
  for (const chart of ['line', 'bar', 'tiles', 'table', 'dots'] as const) {
    const html = draw(chart, []);
    assert.match(html, /<figcaption>T<\/figcaption>/, chart);
    assert.match(html, /<p>No rows\.<\/p>/, chart);
    assert.doesNotMatch(html, /<svg|NaN/, chart);
  }
});

test('the title, the notes and the data table come with every chart', () => {
  const html = draw('bar', [{ Name: 'a', N: 3 }]);
  assert.match(html, /<figcaption>T<\/figcaption><p><small>a note<\/small><\/p>/);
  assert.match(html, /<details><summary>Data<\/summary><table>/);
});

test('a negative bar points left from the zero line in the warn colour, with its number', () => {
  const html = draw('bar', [
    { Name: 'up', Change: 10 },
    { Name: 'down', Change: -5 },
  ]);
  const [up, down] = [
    ...html.matchAll(/<rect x="([\d.]+)" y="[\d.]+" width="([\d.]+)"[^>]*style="fill:([^"]+)"/g),
  ];
  const zero = Number(/<line x1="([\d.]+)"/.exec(html)![1]);
  assert.equal(up[3], 'var(--accent)');
  assert.equal(down[3], 'var(--warn)');
  assert.equal(Number(up[1]), zero);
  assert.ok(
    Number(down[1]) + Number(down[2]) - zero < 0.11,
    'the negative bar ends at the zero line',
  );
  assert.ok(Number(down[1]) < zero);
  assert.match(html, /-5<\/text>/);
});

test('a one-row line is a dot with a hover text, not a broken line', () => {
  const html = draw('line', [{ Year: '2024', Opened: 1092, Closed: 2371 }]);
  assert.equal(html.match(/<circle/g)?.length, 2);
  assert.match(html, /<title>2024, Closed: 2,371<\/title>/);
  assert.doesNotMatch(html, /NaN|Infinity/);
});

test('a line has a series per numeric column and a legend; numbers are text from PostgreSQL too', () => {
  const html = draw('line', [
    { Year: '1', All: '75.3', Name: 'text', Other: 3 },
    { Year: '2', All: '64.6', Name: 'text', Other: 4 },
  ]);
  assert.equal(html.match(/<polyline/g)?.length, 2);
  assert.match(html, /■<\/span> All /);
  assert.doesNotMatch(html, /Name <|■<\/span> Name/);
});

test('tiles show the number big with its name under it, and a % column gets a %', () => {
  const html = draw('tiles', [{ 'Open now': 31985, 'Have a phone %': '1.3' }]);
  assert.match(html, /<strong>31,985<\/strong><small>Open now<\/small>/);
  assert.match(html, /<strong>1\.3%<\/strong><small>Have a phone %<\/small>/);
});

test('a table right-aligns numbers and leaves text, such as a ZIP, alone', () => {
  const html = draw('table', [{ ZIP: '70816', Open: 3970 }]);
  assert.match(html, /<td>70816<\/td><td style="text-align:right">3,970<\/td>/);
});

test('dots: one colour per kind with a legend, and a missing column is an error in the box', () => {
  const html = draw('dots', [
    { latitude: 30.4, longitude: -91.1, value: 5, kind: 'Open' },
    { latitude: 30.5, longitude: -91.2, value: 1, kind: 'New' },
  ]);
  assert.equal(html.match(/<circle/g)?.length, 2);
  assert.match(html, /■<\/span> Open /);
  assert.match(html, /■<\/span> New /);
  assert.match(
    draw('dots', [{ x: 1 }]),
    /class="error">x\.sql: A dots chart needs columns named latitude and longitude/,
  );
});

test('a kind in the dots is escaped too', () => {
  const html = draw('dots', [{ latitude: 30.4, longitude: -91.1, value: 1, kind: '<b>' }]);
  assert.doesNotMatch(html, /<b>/);
});

test('text from the data is escaped', () => {
  const html = draw('bar', [{ Name: '<script>alert(1)</script>', N: 1 }]);
  assert.doesNotMatch(html, /<script>/);
});

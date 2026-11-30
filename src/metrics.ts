// The numbers on the front page. Each one is a file in db/metrics/ (see CONTRIBUTING.md, "Add a number"):
//
//   -- Openings and closures each year        line 1: the title
//   -- chart: line                            line 2: line, bar, tiles, table or dots
//   -- note: Closures in 2024 run high.       optional, any number of these
//   select ...                                the rest: one SQL statement, no parameters

import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Queryable } from './db.ts';

export const CHARTS = ['line', 'bar', 'tiles', 'table', 'dots'] as const;
export type ChartType = (typeof CHARTS)[number];

export type Metric = {
  file: string;
  title: string;
  chart: ChartType;
  notes: string[];
  sql: string;
  /** The column names, which are the labels people see. Empty when the query found no rows. */
  columns: string[];
  rows: Record<string, unknown>[];
  /** Set when the file or its query is broken; the page shows it in the metric's own box. */
  error?: string;
};

const METRICS = join(import.meta.dirname, '../db/metrics');
const MINUTES = 10;

/** Reads the header of one metric file. A mistake is an error that names the file. */
export function parseMetric(
  file: string,
  text: string,
): Pick<Metric, 'file' | 'title' | 'chart' | 'notes' | 'sql'> {
  const path = `db/metrics/${file}`;
  const lines = text.replace(/^﻿/, '').split(/\r?\n/);
  const title = lines[0].startsWith('-- ') ? lines[0].slice(3).trim() : '';
  if (!title)
    throw new Error(
      `${path}: the first line must be the title, such as -- Openings and closures each year`,
    );
  const chart = /^-- chart:\s*(\w+)\s*$/.exec(lines[1] ?? '')?.[1];
  if (!chart || !(CHARTS as readonly string[]).includes(chart)) {
    throw new Error(
      `${path}: the second line must be -- chart: followed by one of ${CHARTS.join(', ')}.`,
    );
  }
  let i = 2;
  const notes: string[] = [];
  // Blank lines in the header are skipped, so a gap before a note never drops it.
  while (lines[i] !== undefined && (lines[i].trim() === '' || lines[i].startsWith('-- note:'))) {
    if (lines[i].trim() !== '') notes.push(lines[i].slice(8).trim());
    i++;
  }
  const sql = lines.slice(i).join('\n').trim();
  if (!sql.split('\n').some((line) => line.trim() && !line.trim().startsWith('--'))) {
    throw new Error(`${path} has a header but no SQL. Write one SQL statement under it.`);
  }
  return { file, title, chart: chart as ChartType, notes, sql };
}

// Known limit: the cache lives in this one process, per database object. If the page gets slow, have
// the import refresh a materialized view for the slow metric instead.
// An entry holds the file's text, so an edited file runs again and each path keeps only its newest entry.
const cache = new WeakMap<Queryable, Map<string, { at: number; text: string; metric: Metric }>>();

/** Every metric in db/metrics, in file-name order. One broken metric comes back with an error and the rest still run. */
export async function loadMetrics(db: Queryable, dir = METRICS): Promise<Metric[]> {
  const files = (await readdir(dir)).filter((f) => f.endsWith('.sql')).sort();
  const saved = cache.get(db) ?? cache.set(db, new Map()).get(db)!;
  const metrics: Metric[] = [];
  for (const file of files) {
    const text = await readFile(join(dir, file), 'utf8');
    const key = join(dir, file);
    const hit = saved.get(key);
    if (hit && hit.text === text && Date.now() - hit.at < MINUTES * 60_000) {
      metrics.push(hit.metric);
      continue;
    }
    let metric: Metric;
    try {
      const head = parseMetric(file, text);
      const rows = await db.query(head.sql);
      // On PostgreSQL, two statements come back as a list of results, not rows.
      if (!Array.isArray(rows)) throw new Error(`db/metrics/${file}: write one SQL statement`);
      metric = { ...head, columns: rows[0] ? Object.keys(rows[0]) : [], rows };
    } catch (err) {
      const title = text.startsWith('-- ') ? text.slice(3).split('\n')[0].trim() : file;
      metric = {
        file,
        title,
        chart: 'table',
        notes: [],
        sql: '',
        columns: [],
        rows: [],
        // Every message names the file once: parseMetric's already do.
        error: (err as Error).message.startsWith('db/metrics/')
          ? (err as Error).message
          : `db/metrics/${file}: ${(err as Error).message}`,
      };
    }
    // A broken metric is never cached, so fixing the database or the file shows at once.
    if (!metric.error) saved.set(key, { at: Date.now(), text, metric });
    metrics.push(metric);
  }
  return metrics;
}

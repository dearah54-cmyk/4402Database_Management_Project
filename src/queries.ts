// Runs every test query in db/queries on the sample rows and writes docs/queries.md,
// the "test queries with sample outcomes" part of the report.
// npm test runs this (tsx src/queries.ts --write), so a broken or stale query can never merge.
//
// A query is one file, such as 01_open_by_industry_group.sql. Its first line is the question,
// as a comment. The rest is one SQL statement.

import { existsSync } from 'node:fs';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { openDb, type Queryable } from './db.ts';
import { loadSamples, migrate } from './migrate.ts';

const QUERIES = join(import.meta.dirname, '../db/queries');
const SHOWN = 10;

/** Text made safe for a Markdown table cell or heading: characters that format are escaped, a line break becomes <br>. */
export function markdownText(text: string): string {
  return text.replace(/[\\`*_~[\]<>|&$]/g, '\\$&').replace(/\r\n|\r|\n/g, '<br>');
}

function cell(value: unknown): string {
  if (value === null) return 'null';
  if (value instanceof Date) return markdownText(value.toISOString());
  return markdownText(typeof value === 'object' ? JSON.stringify(value) : String(value));
}

const noun = (n: number) => (n === 1 ? 'row' : 'rows');

/** Runs every .sql file in dir, in name order, and returns docs/queries.md as Markdown. */
export async function runQueries(db: Queryable, dir = QUERIES): Promise<string> {
  const files = existsSync(dir)
    ? (await readdir(dir)).filter((f) => f.endsWith('.sql')).sort()
    : [];
  const lines = [
    '# Test queries',
    '',
    'Made by `npm test` from `db/queries/`, run on the sample rows in `db/sample/`. Edit the `.sql` files, not this page.',
    '',
  ];
  if (files.length === 0) {
    lines.push(
      'There are no test queries yet. Add one as `db/queries/01_name.sql`: a first line that asks the question, such as `-- Which businesses opened in 2026?`, then one SQL statement.',
      '',
    );
  }

  for (const [i, file] of files.entries()) {
    const path = `db/queries/${file}`;
    const [first, ...rest] = (await readFile(join(dir, file), 'utf8'))
      .replace(/^\uFEFF/, '')
      .split(/\r?\n/);
    const question = first.startsWith('-- ') ? first.slice(3).trim() : '';
    if (!question) {
      throw new Error(
        `${path}: the first line must ask the question, such as -- Which businesses opened in 2026?`,
      );
    }
    if (!rest.some((line) => line.trim() && !line.trim().startsWith('--'))) {
      throw new Error(`${path} has a question but no SQL. Write one SQL statement under it.`);
    }
    const sql = rest.join('\n').trim();
    let rows: Record<string, unknown>[];
    try {
      rows = await db.query(sql);
    } catch (err) {
      throw new Error(
        `${path} failed: ${(err as Error).message}. Fix the SQL, then run npm test again.`,
        { cause: err },
      );
    }

    lines.push(`## ${i + 1}. ${markdownText(question)}`, '', `File: \`${file}\``, '');
    lines.push('```sql', sql, '```', '');
    if (rows.length === 0) {
      lines.push('No rows.', '');
      continue;
    }
    const columns = Object.keys(rows[0]);
    lines.push(
      `| ${columns.map(markdownText).join(' | ')} |`,
      `| ${columns.map(() => '---').join(' | ')} |`,
    );
    for (const row of rows.slice(0, SHOWN)) {
      lines.push(`| ${columns.map((column) => cell(row[column])).join(' | ')} |`);
    }
    const more = rows.length - SHOWN;
    lines.push(
      '',
      more > 0
        ? `And ${more} more ${noun(more)} (${rows.length} in all).`
        : `${rows.length} ${noun(rows.length)}.`,
      '',
    );
  }
  return lines.join('\n');
}

// Run by hand: print the page. With --write: write docs/queries.md.
// It always uses a throwaway database with the migrations and the sample rows, never DATABASE_URL.
if (import.meta.main) {
  // A timestamp without a time zone is read in this computer's zone; pin one so the page matches CI's.
  process.env.TZ = 'UTC';
  const db = await openDb('memory://');
  try {
    await migrate(db);
    await loadSamples(db);
    const markdown = await runQueries(db);
    if (process.argv.includes('--write')) {
      await writeFile(join(import.meta.dirname, '../docs/queries.md'), markdown);
    } else {
      console.log(markdown);
    }
  } finally {
    await db.close();
  }
}

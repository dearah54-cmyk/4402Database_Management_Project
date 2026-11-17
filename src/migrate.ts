// Brings a database up to date with the files in db/migrations.
//
// Each file is one numbered change to the schema, such as 001_sources.sql.
// The runner applies the files that have not run yet, in number order, each
// inside its own transaction, so a file that fails changes nothing. It notes
// every file it applies in the schema_migrations table, with a hash of the
// file's text, so it can tell when a file was edited after it ran.
//
// Sample rows in db/sample load the same way, after the migrations, but only
// into a new database: the first run, and after npm run reset.

import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Db } from './db.ts';
import { generateData } from './generate.ts';
import { importParish, parseCsv } from './parish.ts';

const MIGRATIONS = join(import.meta.dirname, '../db/migrations');
const SAMPLES = join(import.meta.dirname, '../db/sample');
const FILE_NAME = /^(\d{3})_[a-z0-9_]+\.sql$/;

/** Applies every migration in dir that has not run yet and returns the names of the files it applied. */
export async function migrate(db: Db, dir = MIGRATIONS, prefix = ''): Promise<string[]> {
  await db.exec(`
    create table if not exists schema_migrations (
      name       text primary key,
      sha256     text not null,
      applied_at timestamptz not null default now()
    )`);
  const rows = await db.query<{ name: string; sha256: string }>(
    'select name, sha256 from schema_migrations',
  );
  const alreadyRan = new Map(rows.map((row) => [row.name, row.sha256]));

  const files = (await readdir(dir)).filter((file) => file.endsWith('.sql')).sort();
  const fileByNumber = new Map<string, string>();
  for (const file of files) {
    const number = FILE_NAME.exec(file)?.[1];
    if (!number) throw new Error(`${prefix}${file}: name it like 002_businesses.sql`);
    const other = fileByNumber.get(number);
    if (other) {
      throw new Error(
        `${prefix}${other} and ${prefix}${file} are both numbered ${number}. Give yours the next free number, then run npm run reset.`,
      );
    }
    fileByNumber.set(number, file);
  }

  const applied: string[] = [];
  for (const file of files) {
    const name = prefix + file;
    const sql = await readFile(join(dir, file), 'utf8');
    const sha256 = createHash('sha256').update(sql.replaceAll('\r\n', '\n')).digest('hex');
    const ranBefore = alreadyRan.get(name);
    if (ranBefore === sha256) continue;
    if (ranBefore) {
      throw new Error(
        `${name} changed after it ran. If it isn't merged yet (yours, or one from a pull request you tried), run npm run reset. ` +
          'If it is merged, undo the edit and make the change in a new migration.',
      );
    }
    try {
      await db.transaction(async (tx) => {
        await tx.exec(sql);
        await tx.query('insert into schema_migrations (name, sha256) values ($1, $2)', [
          name,
          sha256,
        ]);
      });
    } catch (err) {
      throw new Error(
        `${name} failed, so none of it was applied: ${(err as Error).message}. ` +
          'If it is yours, fix it. Then run npm run reset.',
        { cause: err },
      );
    }
    applied.push(name);
  }
  return applied;
}

// The .csv files in db/sample, as parish rows: registrations first, then the Business dataset.
const CSV_SAMPLES = ['registrations.csv', 'businesses.csv'];

/** Loads db/sample into a database that has no sample rows yet: the first run, and after npm run reset. Run it after migrate. */
export async function loadSamples(db: Db, dir = SAMPLES): Promise<string[]> {
  if (!existsSync(dir)) return [];
  const rows = await db.query<{ name: string }>(
    "select name from schema_migrations where name like 'sample/%'",
  );
  const csvs = CSV_SAMPLES.filter((f) => existsSync(join(dir, f)));
  if (rows.length > 0) {
    const loaded = new Set(rows.map((row) => row.name));
    const missing = [...(await readdir(dir)).filter((f) => f.endsWith('.sql')), ...csvs].filter(
      (f) => !loaded.has(`sample/${f}`),
    );
    const names = missing.map((f) => `db/sample/${f}`);
    if (csvs.length === 2 && !loaded.has('sample/generated'))
      names.push('the generated sample data');
    if (names.length > 0) {
      console.log(`Not loaded yet: ${names.join(', ')}. Run npm run reset to load them.`);
    }
    return [];
  }

  const applied = await migrate(db, dir, 'sample/');
  if (csvs.length === 2) {
    const [registrations, businesses] = await Promise.all(
      csvs.map((f) => readFile(join(dir, f), 'utf8')),
    );
    // Recorded in the import's own transaction, so rows and record are saved together or not at all.
    await importParish(db, parseCsv(registrations), parseCsv(businesses), async (tx) => {
      for (const [f, csv] of [
        [csvs[0], registrations],
        [csvs[1], businesses],
      ]) {
        const sha256 = createHash('sha256').update(csv.replaceAll('\r\n', '\n')).digest('hex');
        await tx.query('insert into schema_migrations (name, sha256) values ($1, $2)', [
          `sample/${f}`,
          sha256,
        ]);
      }
    });
    applied.push(...csvs.map((f) => `sample/${f}`));
    // Made-up people, claims, leads and API calls, on top of the real businesses. Recorded in the
    // same transaction as the rows, so it never runs twice.
    await generateData(db, {
      alsoInTransaction: (tx) =>
        // schema_migrations needs a hash, and the generated rows have no file, so this one never changes.
        tx.query('insert into schema_migrations (name, sha256) values ($1, $2)', [
          'sample/generated',
          createHash('sha256').update('generated').digest('hex'),
        ]),
    });
    applied.push('sample/generated');
  }
  return applied;
}

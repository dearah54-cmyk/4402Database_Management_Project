// The one way our code talks to the database.
//
// With DATABASE_URL set (for example postgres://localhost:5432/bizradar), we
// connect to a real PostgreSQL server through the pg package. Without it, we
// run PGlite: the same PostgreSQL 18, compiled to WebAssembly, running inside
// Node and keeping its files in data/pglite. There is nothing else to install,
// and the same SQL works on both.

import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { PGlite, types, type Transaction } from '@electric-sql/pglite';
import { cube } from '@electric-sql/pglite/contrib/cube';
import { earthdistance } from '@electric-sql/pglite/contrib/earthdistance';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import pg from 'pg';
import type { Account } from './account.tsx';

// Both drivers must turn each column into the same JavaScript value, so code
// and tests behave the same on both. test/db.test.ts checks this.
//
// A date column, such as an opening date, comes back as its text: '2026-12-01'.
// As a JavaScript Date it would mean midnight in some time zone, and Baton
// Rouge would see the day before.
const dateAsText = (text: string) => text;
pg.types.setTypeParser(pg.types.builtins.DATE, dateAsText);
// bigint values such as count(*) are numbers, as on PGlite, not strings.
// Numbers stay exact up to 2^53, far beyond any count or id we will have.
pg.types.setTypeParser(pg.types.builtins.INT8, Number);
// An interval, such as now() - opened_on, is its text, as on PGlite: '3 days'.
pg.types.setTypeParser(pg.types.builtins.INTERVAL, (text) => text);
// A JavaScript Date passed as a parameter is sent in UTC, as PGlite sends it.
pg.defaults.parseInputDatesAsUTC = true;
// Arrays of dates, intervals and bigints follow the same rules, as they do on
// PGlite. pg's TypeScript types list no array type ids, hence the casts. The
// ids are PostgreSQL's: text[] 1009, date[] 1182, interval[] 1187, bigint[] 1016.
type TypeId = Parameters<typeof pg.types.getTypeParser>[0];
const textArray = pg.types.getTypeParser(1009 as TypeId);
pg.types.setTypeParser(1182 as TypeId, textArray);
pg.types.setTypeParser(1187 as TypeId, textArray);
pg.types.setTypeParser(1016 as TypeId, (text) =>
  textArray(text).map((x: string | null) => (x === null ? null : Number(x))),
);

export interface Queryable {
  /** Runs one SQL statement. Pass values as $1, $2 … in params, never by gluing strings together. */
  query<Row = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<Row[]>;
  /** Runs one or more statements that take no params, such as a migration file. */
  exec(sql: string): Promise<void>;
}

/** What every route can read from its context: c.var.db is the database, c.var.user the signed-in person (undefined if nobody). */
export type AppEnv = { Variables: { db: Db; user?: Account } };

export interface Db extends Queryable {
  /**
   * Runs fn between BEGIN and COMMIT. If fn throws, every change it made is rolled back.
   * Inside fn, use tx for every query, never db: on PGlite db.query would wait
   * forever, and on PostgreSQL it would run outside the transaction.
   */
  transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T>;
  close(): Promise<void>;
  /** On PGlite only: the engine itself, which npm run dump hands to pg_dump. */
  pglite?: PGlite;
}

/** Opens DATABASE_URL if it is set, else the PGlite files in data/pglite. "memory://" opens a throwaway one. */
export async function openDb(location = process.env.DATABASE_URL ?? 'data/pglite'): Promise<Db> {
  return /^postgres(ql)?:\/\//.test(location) ? openPostgres(location) : openPglite(location);
}

/**
 * Runs fn as one signed-in person, so PostgreSQL only shows and changes that person's private rows.
 * The plain db.query runs as the database owner and sees every row, so private rows must always
 * be read and changed through asUser.
 */
export function asUser<T>(
  db: Db,
  accountId: number,
  fn: (tx: Queryable) => Promise<T>,
): Promise<T> {
  return db.transaction(async (tx) => {
    // Both settings end with the transaction.
    await tx.query("select set_config('app.user_id', $1, true)", [String(accountId)]);
    await tx.exec('set local role app_user');
    return fn(tx);
  });
}

/** The constraint a failed insert or update broke, such as "source_name_key", if that is why it failed. */
export function brokenConstraint(err: unknown): string | undefined {
  const { code, constraint, table, column } = (err ?? {}) as Record<string, string | undefined>;
  // PostgreSQL error codes starting with 23 mean "integrity constraint violation".
  if (!code?.startsWith('23')) return undefined;
  // A not-null refusal names its table and column but not its constraint, so
  // build PostgreSQL 18's default name for it, such as "lead_stage_not_null".
  return constraint ?? (column && `${table}_${column}_not_null`);
}

async function openPglite(dataDir: string): Promise<Db> {
  const onDisk = !dataDir.includes('://');
  const lockFile = `${dataDir}.lock`;
  if (onDisk) {
    // PGlite makes its own folder but not the folders above it, such as data/ on a fresh clone.
    await mkdir(dataDir, { recursive: true });
    await lock(lockFile);
  }
  const lite = await PGlite.create({
    dataDir,
    extensions: { cube, earthdistance, pg_trgm },
    parsers: { [types.DATE]: dateAsText },
  });
  const wrap = (q: PGlite | Transaction): Queryable => ({
    query: async <Row>(sql: string, params?: unknown[]) => (await q.query<Row>(sql, params)).rows,
    exec: async (sql: string) => {
      await q.exec(sql);
    },
  });
  let closing: Promise<void> | undefined;
  return {
    ...wrap(lite),
    pglite: lite,
    transaction: (fn) => lite.transaction((tx) => fn(wrap(tx))),
    // Ctrl+C reaches npm run dev twice (from the terminal and from tsx watch), so close only once.
    close: () =>
      (closing ??= (async () => {
        await lite.close();
        if (onDisk) await rm(lockFile, { force: true });
      })()),
  };
}

// PGlite has no lock of its own. If two programs open the same files, such as
// npm run dev and an import script, whichever closes last silently erases what
// the other wrote. So the program that opens the files writes its process id
// into data/pglite.lock, and every other program refuses to open them.
async function lock(lockFile: string) {
  try {
    await writeFile(lockFile, String(process.pid), { flag: 'wx' });
  } catch {
    const pid = Number(await readFile(lockFile, 'utf8'));
    if (pid > 0 && isRunning(pid)) {
      throw new Error(
        `The database is open in another program (process ${pid}), probably npm run dev. Stop it, then try again. If nothing is running, delete data/pglite.lock.`,
      );
    }
    // The program that wrote it crashed without closing the database. (Two
    // programs taking over the same stale lock at the same instant could both
    // win, which is rare enough on one laptop.)
    await writeFile(lockFile, String(process.pid));
  }
}

function isRunning(pid: number): boolean {
  try {
    process.kill(pid, 0); // signal 0 only checks that the process exists
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === 'EPERM'; // it exists, but belongs to another user
  }
}

async function openPostgres(connectionString: string): Promise<Db> {
  const pool = new pg.Pool({ connectionString });
  let ending: Promise<void> | undefined;
  // When the server drops a connection the pool is keeping idle (a restart, say),
  // the next query opens a new one. Without this listener Node would crash instead.
  pool.on('error', (err) => console.error('PostgreSQL closed an idle connection:', err.message));
  const wrap = (q: pg.Pool | pg.PoolClient): Queryable => ({
    query: async <Row>(sql: string, params?: unknown[]) =>
      (await q.query(sql, params)).rows as Row[],
    exec: async (sql: string) => {
      await q.query(sql);
    },
  });
  return {
    ...wrap(pool),
    async transaction(fn) {
      const client = await pool.connect();
      try {
        await client.query('begin');
        const result = await fn(wrap(client));
        await client.query('commit');
        return result;
      } catch (err) {
        await client.query('rollback');
        throw err;
      } finally {
        client.release();
      }
    },
    close: () => (ending ??= pool.end()),
  };
}

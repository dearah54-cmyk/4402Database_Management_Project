// The one way our code talks to the database.
//
// With DATABASE_URL set (for example postgres://localhost:5432/bizradar), we
// connect to a real PostgreSQL server through the pg package. Without it, we
// run PGlite: the same PostgreSQL 18, compiled to WebAssembly, running inside
// Node and keeping its files in data/pglite. There is nothing else to install,
// and the same SQL works on both.

import { mkdir } from 'node:fs/promises';
import { PGlite, type Transaction } from '@electric-sql/pglite';
import { cube } from '@electric-sql/pglite/contrib/cube';
import { earthdistance } from '@electric-sql/pglite/contrib/earthdistance';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import pg from 'pg';

// PGlite returns count(*) and other bigint values as JavaScript numbers, but pg
// returns strings. Make pg match, so code and tests behave the same on both.
// Numbers stay exact up to 2^53, far beyond any count or id we will have.
pg.types.setTypeParser(pg.types.builtins.INT8, Number);

export interface Queryable {
  /** Runs one SQL statement. Pass values as $1, $2 … in params, never by gluing strings together. */
  query<Row = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<Row[]>;
  /** Runs one or more statements that take no params, such as a migration file. */
  exec(sql: string): Promise<void>;
}

export interface Db extends Queryable {
  /** Runs fn between BEGIN and COMMIT. If fn throws, every change it made is rolled back. */
  transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

/** Opens DATABASE_URL if it is set, else the PGlite files in data/pglite. "memory://" opens a throwaway one. */
export async function openDb(location = process.env.DATABASE_URL ?? 'data/pglite'): Promise<Db> {
  return /^postgres(ql)?:\/\//.test(location) ? openPostgres(location) : openPglite(location);
}

/** The constraint a failed insert or update broke, such as "source_name_key", if that is why it failed. */
export function brokenConstraint(err: unknown): string | undefined {
  const { code, constraint } = (err ?? {}) as { code?: string; constraint?: string };
  // PostgreSQL error codes starting with 23 mean "integrity constraint violation".
  return code?.startsWith('23') ? constraint : undefined;
}

async function openPglite(dataDir: string): Promise<Db> {
  // PGlite makes its own folder but not the folders above it, such as data/ on a fresh clone.
  if (!dataDir.includes('://')) await mkdir(dataDir, { recursive: true });
  const lite = await PGlite.create({ dataDir, extensions: { cube, earthdistance, pg_trgm } });
  const wrap = (q: PGlite | Transaction): Queryable => ({
    query: async <Row>(sql: string, params?: unknown[]) => (await q.query<Row>(sql, params)).rows,
    exec: async (sql: string) => {
      await q.exec(sql);
    },
  });
  return {
    ...wrap(lite),
    transaction: (fn) => lite.transaction((tx) => fn(wrap(tx))),
    close: () => lite.close(),
  };
}

async function openPostgres(connectionString: string): Promise<Db> {
  const pool = new pg.Pool({ connectionString });
  const wrap = (q: pg.Pool | pg.PoolClient): Queryable => ({
    query: async <Row>(sql: string, params?: unknown[]) => (await q.query(sql, params)).rows as Row[],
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
    close: () => pool.end(),
  };
}

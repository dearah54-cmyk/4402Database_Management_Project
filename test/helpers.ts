// Databases for tests. Each test file gets its own: a PGlite database in
// memory, or, when CI tests against a real PostgreSQL server, the
// TEST_DATABASE_URL database wiped clean first. Tests never read DATABASE_URL,
// so they can't wipe the database you work in.

import { openDb, type Db } from '../src/db.ts';
import { migrate } from '../src/migrate.ts';

/** A database with no tables at all. */
export async function emptyDb(): Promise<Db> {
  const db = await openDb(process.env.TEST_DATABASE_URL ?? 'memory://');
  await db.exec('drop schema public cascade; create schema public;');
  return db;
}

/** A database with every migration in db/migrations applied. */
export async function freshDb(): Promise<Db> {
  const db = await emptyDb();
  await migrate(db);
  return db;
}

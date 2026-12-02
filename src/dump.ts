// npm run dump: writes db/biz-radar.sql, the whole database as one SQL file: every table, its
// constraints and its rows. It builds a fresh database in memory from the migrations and the
// sample rows, the same one npm run reset makes, so your own local changes never end up in it.
// Load it into any PostgreSQL 18 with: psql -d <an empty database> -f db/biz-radar.sql

import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pgDump } from '@electric-sql/pglite-tools/pg_dump';
import { openDb } from './db.ts';
import { loadSamples, migrate } from './migrate.ts';

const OUT = join(import.meta.dirname, '../db/biz-radar.sql');

const db = await openDb('memory://');
await migrate(db);
await loadSamples(db);
// pg_dump writes the tables but not the database role they grant to, so the file makes app_user first.
const role = `do $$ begin
  if not exists (select from pg_roles where rolname = 'app_user') then create role app_user; end if;
end $$;
`;
const dump = await pgDump({ pg: db.pglite!, args: ['--no-owner'] });
// pg_dump ends with default privileges "for role postgres". A PostgreSQL without that role would
// print an error there, and a loaded copy needs no defaults for future tables, so the line is left out.
const sql = (await dump.text()).replace(/^ALTER DEFAULT PRIVILEGES FOR ROLE .*\n/m, '');
await writeFile(OUT, role + sql);
await db.close();
console.log(`Wrote ${OUT}.`);

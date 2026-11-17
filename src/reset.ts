// npm run reset: wipes your local database, then builds it again from the migrations and the sample rows.

import { openDb } from './db.ts';
import { loadSamples, migrate } from './migrate.ts';

const url = process.env.DATABASE_URL;
// Only a postgres:// address can be another computer. Anything else is a folder or memory on this one.
if (
  url &&
  /^postgres(ql)?:\/\//.test(url) &&
  !['localhost', '127.0.0.1'].includes(new URL(url).hostname)
) {
  throw new Error('npm run reset only wipes a database on this computer.');
}

const db = await openDb();
await db.exec('drop schema public cascade; create schema public;');
const applied = [...(await migrate(db)), ...(await loadSamples(db))];
console.log(`Wiped the database, then applied ${applied.join(', ')}.`);
await db.close();

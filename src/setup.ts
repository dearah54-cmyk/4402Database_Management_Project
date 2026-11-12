// npm run setup: builds your local database from the migrations and the sample rows.
// npm run reset: wipes it first, then builds it again.

import { openDb } from './db.ts';
import { loadSamples, migrate } from './migrate.ts';

const url = process.env.DATABASE_URL;
const reset = process.argv.includes('--reset');
if (reset && url && !['localhost', '127.0.0.1'].includes(new URL(url).hostname)) {
  throw new Error('npm run reset only wipes a database on this computer.');
}

const db = await openDb();
if (reset) {
  await db.exec('drop schema public cascade; create schema public;');
  console.log('Wiped the database.');
}
const applied = [...(await migrate(db)), ...(await loadSamples(db))];
console.log(
  applied.length > 0 ? `Applied ${applied.join(', ')}.` : 'The database is already up to date.',
);
await db.close();

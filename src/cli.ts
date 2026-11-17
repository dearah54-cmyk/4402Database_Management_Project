// The command line: npm run cli -- <command>, and npm run import for the first one.
//
//   import    loads every business from the parish's open data API
//   search    finds businesses, with the same filters and the same answers as the website
//   queries   runs the test queries in db/queries and prints the answers
//
// It works on the database in DATABASE_URL, or data/pglite when that is not set.
// Stop npm run dev first: PGlite lets only one program open its files.

import { parseArgs } from 'node:util';
import { openDb, type Db } from './db.ts';
import { importFromApi } from './import.ts';
import { migrate } from './migrate.ts';
import { runQueries } from './queries.ts';
import { searchBusinesses, type BusinessRow } from './search.ts';

const PAGE_SIZE = 50;

export const USAGE = `Usage: npm run cli -- <command>

Commands:
  import                      Load every business from the parish's open data API.
                              Safe to run again. (npm run import does the same.)
  search <words> [options]    Find businesses by name.
      --zip 70808               Only this ZIP code, or the start of one, such as 708.
      --industry <id>           Only this industry (its id in the industry table).
      --near <business id>      Only businesses close to this one, nearest first.
      --miles 2                 How close, from 1 to 25 miles. The default is 1.
      --outside                 Include businesses outside the parish.
      --page 2                  Show page 2. Each page has ${PAGE_SIZE} rows.
  queries                     Run the test queries in db/queries and print the answers.
`;

/** A mistake in what was typed. The command line prints its message, then the usage text. */
export class UsageError extends Error {}

/** A whole number written in digits, such as 70808, or undefined when the text is something else. */
function whole(text: string | undefined): number | undefined {
  return text !== undefined && /^[0-9]{1,9}$/.test(text) ? Number(text) : undefined;
}

/** Lines of text laid out in columns, each as wide as its longest cell. */
function table(head: string[], rows: string[][]): string {
  const widths = head.map((h, i) => Math.max(h.length, ...rows.map((r) => r[i].length)));
  const line = (cells: string[]) =>
    cells
      .map((c, i) => c.padEnd(widths[i]))
      .join('  ')
      .trimEnd();
  return [line(head), line(widths.map((w) => '-'.repeat(w))), ...rows.map(line)].join('\n');
}

/** What `search` prints: a table of one page of businesses, then a line about the pages. */
export async function searchCommand(db: Db, args: string[]): Promise<string> {
  let parsed;
  try {
    parsed = parseArgs({
      args,
      allowPositionals: true,
      options: {
        zip: { type: 'string' },
        industry: { type: 'string' },
        near: { type: 'string' },
        miles: { type: 'string' },
        outside: { type: 'boolean' },
        page: { type: 'string' },
      },
    });
  } catch (err) {
    throw new UsageError((err as Error).message);
  }
  const { values } = parsed;

  const page = values.page === undefined ? 1 : whole(values.page);
  if (!page || page < 1) throw new UsageError('--page must be a whole number from 1.');
  const industry = values.industry === undefined ? undefined : whole(values.industry);
  if (values.industry !== undefined && industry === undefined) {
    throw new UsageError('--industry must be an industry id, a whole number.');
  }
  if (values.miles !== undefined && values.near === undefined) {
    throw new UsageError('--miles needs --near.');
  }
  const miles = values.miles === undefined ? 1 : Number(values.miles);
  if (!Number.isFinite(miles) || miles <= 0) throw new UsageError('--miles must be a number.');

  let near;
  if (values.near !== undefined) {
    const id = whole(values.near);
    if (id === undefined) throw new UsageError('--near must be a business id, a whole number.');
    const [center] = await db.query<{ latitude: number; longitude: number }>(
      'select latitude, longitude from business where id = $1 and latitude is not null',
      [id],
    );
    if (!center) throw new UsageError(`Business ${id} does not exist or has no place on the map.`);
    near = {
      lat: center.latitude,
      lon: center.longitude,
      miles: Math.min(25, Math.max(1, Math.floor(miles))),
    };
  }

  const { rows, more } = await searchBusinesses(
    db,
    {
      q: parsed.positionals.join(' '),
      zip: values.zip,
      industry,
      outside: values.outside,
      near,
    },
    { size: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE },
  );
  if (rows.length === 0) return page === 1 ? 'No businesses found.' : `No page ${page}.`;

  const cell = (r: BusinessRow) => [
    String(r.id),
    r.name,
    r.street ?? '',
    r.zip ?? '',
    r.status,
    r.industry ?? '',
    ...(r.miles === undefined ? [] : [r.miles.toFixed(2)]),
  ];
  const head = ['id', 'name', 'street', 'zip', 'status', 'industry', ...(near ? ['miles'] : [])];
  const first = (page - 1) * PAGE_SIZE + 1;
  return [
    table(head, rows.map(cell)),
    '',
    `Rows ${first} to ${first + rows.length - 1}.${more ? ` More: add --page ${page + 1}.` : ''}`,
  ].join('\n');
}

/** What `queries` prints: every test query with its answer, as Markdown. */
export const queriesCommand = (db: Db) => runQueries(db);

/** Runs one command on an open database and prints what it makes. Throws UsageError for a bad command. */
export async function runCommand(
  db: Db,
  command: string | undefined,
  args: string[],
  log: (text: string) => void = console.log,
): Promise<void> {
  if (command === 'import') {
    if (args.length > 0) throw new UsageError('import takes no options.');
    await importFromApi(db, { log });
  } else if (command === 'search') {
    log(await searchCommand(db, args));
  } else if (command === 'queries') {
    if (args.length > 0) throw new UsageError('queries takes no options.');
    log(await queriesCommand(db));
  } else {
    throw new UsageError(command ? `Unknown command: ${command}` : 'Say what to do.');
  }
}

if (import.meta.main) {
  const [command, ...args] = process.argv.slice(2);
  // Check the command before opening the database, so a typo never touches the files.
  if (!['import', 'search', 'queries'].includes(command ?? '')) {
    console.error(`${command ? `Unknown command: ${command}` : 'Say what to do.'}\n\n${USAGE}`);
    process.exit(2);
  }
  const db = await openDb();
  try {
    await migrate(db);
    await runCommand(db, command, args);
  } catch (err) {
    if (err instanceof UsageError) {
      console.error(`${err.message}\n\n${USAGE}`);
      process.exitCode = 2;
    } else {
      console.error(err instanceof Error ? err.message : err);
      process.exitCode = 1;
    }
  } finally {
    await db.close();
  }
}

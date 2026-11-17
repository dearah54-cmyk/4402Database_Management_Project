// Loads the parish's two business datasets from its open data API into our tables.
//
// importFromApi reads every page of both datasets first, then saves them in one go through
// importParish (src/parish.ts), the same code that cleans the sample files. If the network
// fails, nothing has been saved yet. Running it again changes nothing that is already right.

import type { Db } from './db.ts';
import { importParish, type ParishRow } from './parish.ts';

const REGISTRATIONS = 'https://data.brla.gov/resource/xw6s-bcqm.json';
const BUSINESS = 'https://data.brla.gov/resource/nx5f-3fxd.json';

/** The most rows the API sends in one page. */
const PAGE_SIZE = 50_000;
// A full page is about 45 MB, so a slow connection needs a while.
const PAGE_TIMEOUT_MS = 180_000;

export type ImportOptions = {
  /** Fetches a web address. Tests pass a fake one. */
  fetch?: typeof fetch;
  /** Prints a line of progress. */
  log?: (line: string) => void;
  /** Rows to ask for per page. */
  pageSize?: number;
};

export type ImportTotals = {
  registrations: number;
  businesses: number;
  industries: number;
  /** status_change rows this run added. */
  statusChanges: number;
};

/** Every row of one dataset, read a page at a time until a page comes back short. */
async function readDataset(
  url: string,
  label: string,
  { fetch: get = fetch, log = console.log, pageSize = PAGE_SIZE }: ImportOptions,
): Promise<ParishRow[]> {
  const rows: ParishRow[] = [];
  for (let offset = 0; ; offset += pageSize) {
    // :id is the row's own number, so every page has the same order.
    const address = `${url}?$limit=${pageSize}&$offset=${offset}&$order=:id`;
    let page: unknown;
    try {
      const response = await get(address, { signal: AbortSignal.timeout(PAGE_TIMEOUT_MS) });
      if (!response.ok) throw new Error(`the API answered ${response.status}`);
      page = await response.json();
    } catch (err) {
      throw new Error(
        `Could not read the ${label} from the parish API (${(err as Error).message}). Check the network and try again. Nothing was saved.`,
        { cause: err },
      );
    }
    if (!Array.isArray(page)) {
      throw new Error(
        `The parish API did not send a list of ${label}. Try again later. Nothing was saved.`,
      );
    }
    rows.push(...page);
    log(`${label}: page ${offset / pageSize + 1}, ${page.length} rows (${rows.length} so far)`);
    if (page.length < pageSize) return rows;
  }
}

/** Reads both datasets from the parish API and saves them. Returns what it saved. */
export async function importFromApi(db: Db, options: ImportOptions = {}): Promise<ImportTotals> {
  const log = options.log ?? console.log;
  const registrations = await readDataset(REGISTRATIONS, 'registrations', options);
  const businesses = await readDataset(BUSINESS, 'businesses', options);

  const count = () =>
    db.query<{ n: number }>('select count(*) as n from status_change').then(([row]) => row.n);
  const before = await count();
  log('Saving...');
  const saved = await importParish(db, registrations, businesses);
  const statusChanges = (await count()) - before;
  log(
    `Saved ${saved.registrations} registrations and ${saved.businesses} businesses in ${saved.industries} industries, with ${statusChanges} new status changes.`,
  );
  return { ...saved, statusChanges };
}

// A search box and pages for a long list. A screen reads paging(c), runs its own SQL for
// size + 1 rows, and shows the first size of them. The extra row only says whether a next
// page exists, so no count query is needed. See src/screens/sources.tsx.

import type { Context } from 'hono';
import { getContext } from 'hono/context-storage';
import type { AppEnv } from './db.ts';

/** Reads ?q= (the search text) and ?page= (a whole number from 1; anything else is page 1). */
export function paging(c: Context, size = 50) {
  // PostgreSQL refuses a NUL character in text, so drop it.
  const q = (c.req.query('q') ?? '').replaceAll('\0', '').trim();
  const n = Number(c.req.query('page'));
  const page = Number.isSafeInteger(n) && n >= 1 ? n : 1;
  return { q, page, size, offset: (page - 1) * size };
}

export function SearchBox({ q }: { q: string }) {
  return (
    <form method="get" role="search">
      <input type="search" name="q" value={q} placeholder="Search" aria-label="Search" />
      <button>Search</button>
    </form>
  );
}

/** Previous and Next links that keep every filter in the address: only page changes. Shows nothing when there is only one page. */
export function Pager({ page, more }: { page: number; more: boolean }) {
  if (page === 1 && !more) return <></>;
  const link = (to: number) => {
    const params = new URL(getContext<AppEnv>().req.url).searchParams;
    params.set('page', String(to));
    return `?${params}`;
  };
  // Pico puts the first list at the left and the last at the right, so an empty first list keeps Next at the right.
  return (
    <nav aria-label="Pages">
      <ul>
        {page > 1 && (
          <li>
            <a href={link(page - 1)}>Previous</a>
          </li>
        )}
      </ul>
      <ul>
        {more && (
          <li>
            <a href={link(page + 1)}>Next</a>
          </li>
        )}
      </ul>
    </nav>
  );
}

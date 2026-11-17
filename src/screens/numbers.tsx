// Numbers: the front page. A search box, then every number in db/metrics/ (src/metrics.ts) drawn by src/chart.tsx.
// To add a number, add a file to db/metrics/. See CONTRIBUTING.md, "Add a number".

import { Hono } from 'hono';
import { Chart } from '../chart.tsx';
import type { AppEnv } from '../db.ts';
import { loadMetrics } from '../metrics.ts';
import { Page } from '../page.tsx';

export const title = 'Numbers';

const numbers = new Hono<AppEnv>();
export default numbers;

numbers.get('/', async (c) => {
  const metrics = await loadMetrics(c.var.db);
  return c.html(
    <Page title="Numbers">
      <form method="get" action="/businesses" role="search">
        <input
          type="search"
          name="q"
          placeholder="Search businesses by name"
          aria-label="Search businesses by name"
        />
        <button>Search</button>
      </form>
      <div class="numbers">
        {metrics.map((m) => (
          <Chart m={m} />
        ))}
      </div>
    </Page>,
  );
});

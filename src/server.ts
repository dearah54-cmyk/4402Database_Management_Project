// npm run dev: brings the database up to date, then serves the website on http://localhost:3000.

import { serve } from '@hono/node-server';
import { createApp } from './app.tsx';
import { openDb } from './db.ts';
import { migrate } from './migrate.ts';

const db = await openDb();
await migrate(db);

const port = Number(process.env.PORT ?? 3000);
serve({ fetch: createApp(db).fetch, port });
console.log(`Biz-Radar is running at http://localhost:${port}`);

// Close the database cleanly on Ctrl+C, so PGlite finishes writing its files.
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, async () => {
    await db.close();
    process.exit(0);
  });
}

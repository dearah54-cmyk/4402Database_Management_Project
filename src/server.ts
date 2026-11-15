// npm run dev: brings the database up to date (and loads the sample rows into a new one), then
// serves the website on http://127.0.0.1:3000.

import { serve } from '@hono/node-server';
import { createApp } from './app.tsx';
import { openDb } from './db.ts';
import { loadSamples, migrate } from './migrate.ts';

const db = await openDb();
await migrate(db);
await loadSamples(db);

const port = Number(process.env.PORT ?? 3000);
// 127.0.0.1: only this computer can open the site, not others on the same Wi-Fi.
serve({ fetch: createApp(db).fetch, port, hostname: '127.0.0.1' }, (address) => {
  // address.port is the port really bound: it differs from port when PORT=0.
  console.log(`Biz-Radar is running at http://127.0.0.1:${address.port}`);
}).on('error', (err) => {
  console.error(
    `Could not start on port ${port}: another program is using it (${err.message}). Stop that program, or set PORT to a free port such as 3001.`,
  );
  process.exit(1);
});

// Close the database cleanly on Ctrl+C, so PGlite finishes writing its files.
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, async () => {
    await db.close();
    process.exit(0);
  });
}

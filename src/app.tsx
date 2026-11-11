// The website. Every screen is mounted here.

import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import type { Db } from './db.ts';
import { Page } from './page.tsx';
import { sources } from './screens/sources.tsx';

/** What every route can read from its context: c.var.db is the database. */
export type AppEnv = { Variables: { db: Db } };

export function createApp(db: Db) {
  const app = new Hono<AppEnv>();
  app.use(async (c, next) => {
    c.set('db', db);
    await next();
  });
  app.use('/style.css', serveStatic({ path: './public/style.css' }));

  app.get('/', (c) => c.redirect('/sources'));
  app.route('/sources', sources);

  app.onError((err, c) => {
    console.error(err);
    return c.html(
      <Page title="Something went wrong">
        <p>{err.message}</p>
      </Page>,
      500,
    );
  });
  return app;
}

// The website. Every file in src/screens/ is mounted here by its file name.

import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import { csrf } from 'hono/csrf';
import { HTTPException } from 'hono/http-exception';
import type { Db } from './db.ts';
import { Page } from './page.tsx';
import { screens } from './screens.ts';

/** What every route can read from its context: c.var.db is the database. */
export type AppEnv = { Variables: { db: Db } };

export function createApp(db: Db) {
  const app = new Hono<AppEnv>();
  // Refuse form posts that come from another website (cross-site request forgery).
  app.use(csrf());
  app.use(async (c, next) => {
    c.set('db', db);
    await next();
  });
  app.use('/style.css', serveStatic({ path: './public/style.css' }));

  app.get('/', (c) => c.redirect('/sources'));
  for (const screen of screens) app.route(screen.path, screen.app);

  app.onError((err, c) => {
    // Errors that carry their own status, such as csrf()'s 403, keep it.
    if (err instanceof HTTPException) return err.getResponse();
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

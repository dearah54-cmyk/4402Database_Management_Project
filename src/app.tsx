// The website. Every file in src/screens/ is mounted here by its file name.

import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import { csrf } from 'hono/csrf';
import { contextStorage } from 'hono/context-storage';
import { HTTPException } from 'hono/http-exception';
import { signedIn } from './account.tsx';
import type { AppEnv, Db } from './db.ts';
import { Page } from './page.tsx';
import { screens } from './screens.ts';

export function createApp(db: Db) {
  const app = new Hono<AppEnv>();
  // Refuse form posts that come from another website (cross-site request forgery).
  // The API is left out: it never reads cookies, only a key in a header, so a forged page cannot use it,
  // and a program that posts to it gets the API's JSON answer instead of a plain 403.
  const formsOnly = csrf();
  app.use((c, next) =>
    c.req.path === '/api' || c.req.path.startsWith('/api/') ? next() : formsOnly(c, next),
  );
  app.use('/pico.css', serveStatic({ path: './public/pico.classless.css' }));
  app.use('/style.css', serveStatic({ path: './public/style.css' }));
  app.use('/theme.css', serveStatic({ path: './public/theme.css' }));
  app.use('/temple8.woff', serveStatic({ path: './public/temple8.woff' }));
  // Lets Page find the signed-in person without every screen passing it along.
  app.use(contextStorage());
  app.use(async (c, next) => {
    c.set('db', db);
    await next();
  });
  app.use(signedIn);

  app.get('/', (c) => c.redirect('/numbers'));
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

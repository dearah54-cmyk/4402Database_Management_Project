// Who is signed in, and which screens belong to which role.
//
// signedIn reads the account cookie and sets c.var.user. only('seller') guards a route
// that belongs to some roles. Screens may import this file; it must never import
// src/app.tsx at run time, because app.tsx loads the screens.

import type { MiddlewareHandler } from 'hono';
import { getCookie } from 'hono/cookie';
import type { AppEnv } from './db.ts';
import { Page } from './page.tsx';

export type Role = 'curator' | 'contributor' | 'owner' | 'seller' | 'developer';
export type Account = { id: number; name: string; role: Role };

/** Finds the account named by the cookie. c.var.user stays undefined if nobody is signed in or the account is gone. */
export const signedIn: MiddlewareHandler<AppEnv> = async (c, next) => {
  const id = getCookie(c, 'account');
  // {1,9}: every id fits in a PostgreSQL integer, so anything else is no account.
  if (id && /^[0-9]{1,9}$/.test(id)) {
    const [user] = await c.var.db.query<Account>(
      'select id, name, role from account where id = $1',
      [Number(id)],
    );
    c.set('user', user);
  }
  await next();
};

/** For routes that belong to some roles. Nobody signed in goes to the sign-in page; the wrong role gets a 403 page. */
export const only =
  (...roles: Role[]): MiddlewareHandler<AppEnv> =>
  async (c, next) => {
    const user = c.var.user;
    if (!user) return c.redirect('/sign-in', 303);
    if (!roles.includes(user.role)) {
      return c.html(
        <Page title="Not for your role">
          <p>
            You are signed in as {user.name} ({user.role}). This page is for: {roles.join(', ')}.
          </p>
          <p>
            <a href="/sign-in">Sign in as someone else</a>
          </p>
        </Page>,
        403,
      );
    }
    await next();
  };

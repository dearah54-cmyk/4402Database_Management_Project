// The frame around every screen: the page title, the top strip (mark, menu, search, who is signed in) and the stylesheets.
// src/screens.ts fills the menu with a link for every screen that exports a title.

import type { Child } from 'hono/jsx';
import { getContext } from 'hono/context-storage';
import { raw } from 'hono/html';
import type { Role } from './account.tsx';
import type { AppEnv } from './db.ts';

/** The menu links. src/screens.ts fills it as the app starts. A link with roles shows only to people signed in with one of them. */
export const menu: { href: string; title: string; roles?: Role[] }[] = [];

export function Page({ title, children }: { title: string; children?: Child }) {
  const user = getContext<AppEnv>().var.user;
  return (
    <>
      {raw('<!doctype html>')}
      <html lang="en" data-theme="dark">
        <head>
          <meta charset="utf-8" />
          <meta name="viewport" content="width=device-width, initial-scale=1" />
          <title>{title} · Biz-Radar</title>
          <link rel="stylesheet" href="/pico.css" />
          <link rel="stylesheet" href="/style.css" />
          <link rel="stylesheet" href="/theme.css" />
        </head>
        <body>
          <header>
            <nav>
              <ul>
                <li>
                  <a href="/numbers">
                    <strong>Biz-Radar</strong>
                  </a>
                </li>
                {menu
                  .filter((link) => !link.roles || (user && link.roles.includes(user.role)))
                  .map((link) => (
                    <li>
                      <a href={link.href}>{link.title}</a>
                    </li>
                  ))}
              </ul>
              <form method="get" action="/businesses" role="search">
                <label>
                  Search&gt;
                  <input type="search" name="q" aria-label="Search businesses by name" />
                </label>
              </form>
              <ul>
                {user ? (
                  <>
                    <li>
                      {user.name} ({user.role})
                    </li>
                    <li>
                      <form method="post" action="/sign-in/out">
                        <button>Sign out</button>
                      </form>
                    </li>
                  </>
                ) : (
                  <li>
                    <a href="/sign-in">Sign in</a>
                  </li>
                )}
              </ul>
            </nav>
          </header>
          <main>
            <h1>{title}</h1>
            {children}
          </main>
        </body>
      </html>
    </>
  );
}

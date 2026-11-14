// The frame around every screen: the page title, the menu and the stylesheet.
// src/screens.ts fills the menu with a link for every screen that exports a title.

import type { Child } from 'hono/jsx';
import { raw } from 'hono/html';

/** The menu links. src/screens.ts fills it as the app starts. */
export const menu: { href: string; title: string }[] = [];

export function Page({ title, children }: { title: string; children?: Child }) {
  return (
    <>
      {raw('<!doctype html>')}
      <html lang="en">
        <head>
          <meta charset="utf-8" />
          <meta name="viewport" content="width=device-width, initial-scale=1" />
          <title>{title} · Biz-Radar</title>
          <link rel="stylesheet" href="/style.css" />
        </head>
        <body>
          <nav>
            <strong>Biz-Radar</strong>
            {menu.map((link) => (
              <a href={link.href}>{link.title}</a>
            ))}
          </nav>
          <main>
            <h1>{title}</h1>
            {children}
          </main>
        </body>
      </html>
    </>
  );
}

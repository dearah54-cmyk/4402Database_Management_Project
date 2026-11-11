// The frame around every screen: the page title, the menu and the stylesheet.
// When you add a screen, add its link to the menu.

import type { Child } from 'hono/jsx';
import { raw } from 'hono/html';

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
            <a href="/sources">Sources</a>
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

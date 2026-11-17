// Every file in src/screens/ is one screen. Its address is its file name:
// sources.tsx is /sources and lead-lists.tsx is /lead-lists. A screen file ends with
// `export default` and its Hono app. If it also exports a `title`, the menu gets a link.
// If it also exports `roles`, such as `export const roles: Role[] = ['seller']`, only people
// signed in with one of those roles see the link. Without `roles`, everyone sees it.

import { readdir } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { Hono } from 'hono';
import type { AppEnv } from './db.ts';
import type { Role } from './account.tsx';
import { menu } from './page.tsx';

export type Screen = { path: string; title?: string; roles?: Role[]; app: Hono<AppEnv> };

const screensDir = path.join(import.meta.dirname, 'screens');

/** Loads every screen file in dir, sorted by file name. Anything wrong is an error that names the file. */
export async function loadScreens(dir = screensDir): Promise<Screen[]> {
  // Hidden files, such as the Mac's .DS_Store or an editor's swap file, are not screens.
  const files = (await readdir(dir)).filter((file) => !file.startsWith('.')).sort();
  const loaded: Screen[] = [];
  for (const file of files) {
    const match = /^([a-z0-9-]+)\.tsx?$/.exec(file);
    if (!match) {
      throw new Error(
        `src/screens/${file}: name screen files with lowercase letters, digits and hyphens, like lead-lists.tsx.`,
      );
    }
    // A file:// URL, because Windows refuses a plain drive path such as C:\...
    const mod = await import(pathToFileURL(path.join(dir, file)).href);
    if (!(mod.default instanceof Hono)) {
      throw new Error(
        `src/screens/${file}: end the file with "export default" and its Hono app, like sources.tsx does.`,
      );
    }
    if (mod.roles !== undefined && !Array.isArray(mod.roles)) {
      throw new Error(
        `src/screens/${file}: roles must be a list of roles, like export const roles: Role[] = ['seller'].`,
      );
    }
    loaded.push({ path: `/${match[1]}`, title: mod.title, roles: mod.roles, app: mod.default });
  }
  return loaded;
}

/** The menu link of every screen that has a title, with the roles that may see it. Numbers, the front page, comes first. */
export function menuLinks(list: Screen[]): typeof menu {
  const numbersFirst = list.toSorted(
    (a, b) => Number(b.path === '/numbers') - Number(a.path === '/numbers'),
  );
  return numbersFirst.flatMap((s) =>
    s.title ? [{ href: s.path, title: s.title, roles: s.roles }] : [],
  );
}

export const screens = await loadScreens();
menu.push(...menuLinks(screens));

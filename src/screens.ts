// Every file in src/screens/ is one screen. Its address is its file name:
// sources.tsx is /sources and lead-lists.tsx is /lead-lists. A screen file ends with
// `export default` and its Hono app. If it also exports a `title`, the menu gets a link.

import { readdir } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { Hono } from 'hono';
import type { AppEnv } from './db.ts';
import { menu } from './page.tsx';

export type Screen = { path: string; title?: string; app: Hono<AppEnv> };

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
    loaded.push({ path: `/${match[1]}`, title: mod.title, app: mod.default });
  }
  return loaded;
}

export const screens = await loadScreens();

for (const screen of screens) {
  if (screen.title) menu.push({ href: screen.path, title: screen.title });
}

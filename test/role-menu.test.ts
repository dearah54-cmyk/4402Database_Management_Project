import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { createApp } from '../src/app.tsx';
import { menu } from '../src/page.tsx';
import { loadScreens, menuLinks } from '../src/screens.ts';
import { freshDb, signInAs } from './helpers.ts';

const root = await mkdtemp(path.join(tmpdir(), 'bizradar-role-menu-'));
// Without this, Node reads the files as CommonJS and loads a second copy of hono.
await writeFile(path.join(root, 'package.json'), '{"type":"module"}');
const db = await freshDb();
const app = createApp(db);
after(async () => {
  await rm(root, { recursive: true, force: true });
  await db.close();
});

// Plain .ts files, so the temporary folder needs no JSX setup. It is outside the project, so it names hono by its full address.
const hono = new URL('../node_modules/hono/dist/index.js', import.meta.url).href;
const screen = (extra: string) =>
  `import { Hono } from '${hono}';\n${extra}\nexport default new Hono();\n`;

async function folderWith(files: Record<string, string>) {
  const dir = await mkdtemp(path.join(root, 'screens-'));
  for (const [name, text] of Object.entries(files)) await writeFile(path.join(dir, name), text);
  return dir;
}

test('a screen file may export the roles that see its menu link', async () => {
  const dir = await folderWith({
    'lead-lists.ts': screen("export const title = 'Lead lists'; export const roles = ['seller'];"),
    'sources.ts': screen("export const title = 'Sources';"),
  });
  assert.deepEqual(
    (await loadScreens(dir)).map((s) => [s.path, s.title, s.roles]),
    [
      ['/lead-lists', 'Lead lists', ['seller']],
      ['/sources', 'Sources', undefined],
    ],
  );
});

test('roles that are not a list are refused, naming the file', async () => {
  const dir = await folderWith({
    'api-keys.ts': screen("export const title = 'API keys'; export const roles = 'developer';"),
  });
  await assert.rejects(loadScreens(dir), /api-keys\.ts.*roles must be a list/);
});

test('the menu gets a link for each screen with a title, and keeps its roles', async () => {
  const dir = await folderWith({
    'curator.ts': screen("export const title = 'Curator'; export const roles = ['curator'];"),
    'quiet.ts': screen(''),
    'sources.ts': screen("export const title = 'Sources';"),
  });
  assert.deepEqual(menuLinks(await loadScreens(dir)), [
    { href: '/curator', title: 'Curator', roles: ['curator'] },
    { href: '/sources', title: 'Sources', roles: undefined },
  ]);
});

test('a link with roles shows only to those roles; a link without shows to everyone', async () => {
  const dir = await folderWith({
    'curator.ts': screen("export const title = 'Curator desk'; export const roles = ['curator'];"),
    'work.ts': screen(
      "export const title = 'Team work'; export const roles = ['seller', 'owner'];",
    ),
    'open.ts': screen("export const title = 'Open to all';"),
  });
  const before = menu.length;
  menu.push(...menuLinks(await loadScreens(dir)));
  try {
    const seen = async (cookie?: string) => {
      const page = await (
        await app.request('/sign-in', { headers: cookie ? { cookie } : {} })
      ).text();
      return ['Curator desk', 'Team work', 'Open to all'].filter((title) =>
        page.includes(`>${title}</a>`),
      );
    };
    assert.deepEqual(await seen(), ['Open to all'], 'a visitor');
    assert.deepEqual(await seen(await signInAs(db, 'curator')), ['Curator desk', 'Open to all']);
    assert.deepEqual(await seen(await signInAs(db, 'seller')), ['Team work', 'Open to all']);
    assert.deepEqual(await seen(await signInAs(db, 'owner')), ['Team work', 'Open to all']);
    assert.deepEqual(await seen(await signInAs(db, 'developer')), ['Open to all']);
    assert.deepEqual(await seen(await signInAs(db, 'contributor')), ['Open to all']);
    // A cookie for an account that is gone means nobody is signed in.
    assert.deepEqual(await seen('account=99999'), ['Open to all']);
  } finally {
    menu.length = before;
  }
});

test('the real menu still shows Businesses and Sources to everyone', async () => {
  const page = await (await app.request('/sign-in')).text();
  assert.match(page, /<a href="\/businesses">Businesses<\/a>/);
  assert.match(page, /<a href="\/sources">Sources<\/a>/);
});

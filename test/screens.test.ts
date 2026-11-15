import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { loadScreens } from '../src/screens.ts';

const root = await mkdtemp(path.join(tmpdir(), 'bizradar-screens-'));
// Without this, Node reads the files as CommonJS and loads a second copy of hono.
await writeFile(path.join(root, 'package.json'), '{"type":"module"}');
after(() => rm(root, { recursive: true, force: true }));

/** A folder holding the given screen files. */
async function folderWith(files: Record<string, string>) {
  const dir = await mkdtemp(path.join(root, 'screens-'));
  for (const [name, text] of Object.entries(files)) await writeFile(path.join(dir, name), text);
  return dir;
}

// Plain .ts files, so the temporary folder needs no JSX setup. It is outside the project, so it names hono by its full address.
const hono = new URL('../node_modules/hono/dist/index.js', import.meta.url).href;
const app = `import { Hono } from '${hono}';\nexport default new Hono();\n`;

test('a screen file gives its address and its title', async () => {
  const dir = await folderWith({
    'lead-lists.ts': `export const title = 'Lead lists';\n${app}`,
    'api.ts': app,
  });
  const screens = await loadScreens(dir);
  assert.deepEqual(
    screens.map((s) => [s.path, s.title]),
    [
      ['/api', undefined],
      ['/lead-lists', 'Lead lists'],
    ],
  );
});

test('a badly named file is refused, naming the file', async () => {
  const dir = await folderWith({ 'Lead_Lists.ts': app });
  await assert.rejects(loadScreens(dir), /Lead_Lists\.ts.*like lead-lists\.tsx/);
});

test('a file without a default Hono app is refused, naming the file', async () => {
  const dir = await folderWith({ 'empty.ts': 'export const title = "Empty";\n' });
  await assert.rejects(loadScreens(dir), /empty\.ts.*export default/);
});

test('loading another folder leaves the menu alone', async () => {
  const { menu } = await import('../src/page.tsx');
  const before = menu.length;
  await loadScreens(await folderWith({ 'extra.ts': `export const title = 'Extra';\n${app}` }));
  assert.equal(menu.length, before);
});

test('hidden files, like the Mac .DS_Store, are not screens', async () => {
  const dir = await folderWith({ '.DS_Store': 'x', 'api.ts': app });
  assert.deepEqual(
    (await loadScreens(dir)).map((s) => s.path),
    ['/api'],
  );
});

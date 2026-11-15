import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

// Runs `npm run dev` the way a person does, because CI is the only place it runs on Windows.
test('npm run dev starts the site', { timeout: 120_000 }, async () => {
  const folder = await mkdtemp(path.join(tmpdir(), 'bizradar-dev-'));
  const windows = process.platform === 'win32';
  const child = spawn('npm run dev', {
    // PORT=0 picks any free port. A plain path as DATABASE_URL gives this run its own PGlite.
    // The path is inside folder, so the lock file PGlite writes next to it is removed with folder.
    env: { ...process.env, PORT: '0', DATABASE_URL: path.join(folder, 'db') },
    shell: true, // a shell finds npm.cmd on Windows
    // Nobody types here. On Windows, tsx watch prints nothing while its input is an open pipe.
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: !windows, // its own process group, so we can stop npm, tsx watch and the server together
  });
  let output = '';
  const address = new Promise<string>((resolve, reject) => {
    const listen = (chunk: Buffer) => {
      output += chunk;
      const found = /running at (http:\/\/127\.0\.0\.1:\d+)/.exec(output);
      if (found) resolve(found[1]);
    };
    child.stdout.on('data', listen);
    child.stderr.on('data', listen);
    child.on('exit', (code) => reject(new Error(`npm run dev stopped with code ${code}`)));
  });

  let timer: NodeJS.Timeout | undefined;
  try {
    const url = await Promise.race([
      address,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('no address in 90 s')), 90_000);
      }),
    ]);
    const res = await fetch(`${url}/sources`);
    assert.equal(res.status, 200);
    assert.match(await res.text(), /Sources/);
  } catch (err) {
    throw new Error(`${(err as Error).message}\nnpm run dev printed:\n${output}`);
  } finally {
    clearTimeout(timer);
    child.removeAllListeners('exit');
    if (windows) spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F']);
    else {
      try {
        process.kill(-child.pid!, 'SIGKILL');
      } catch {} // already gone when npm run dev stopped by itself
    }
    // The server may still be letting go of its files for a moment.
    await rm(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
});

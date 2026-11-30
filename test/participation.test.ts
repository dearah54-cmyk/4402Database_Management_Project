import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { participation } from '../src/participation.ts';

const dir = await mkdtemp(join(tmpdir(), 'participation-'));
after(() => rm(dir, { recursive: true, force: true }));

// The folder holds the repo and, beside it, an empty git config, so the machine's own git settings
// (signing, hooks, default branch) cannot change what the test sees. This test file runs in its own
// process, so participation()'s git calls read these settings too.
const repo = join(dir, 'repo');
process.env.GIT_CONFIG_GLOBAL = join(dir, 'gitconfig');
process.env.GIT_CONFIG_NOSYSTEM = '1';

function git(...args: string[]) {
  execFileSync('git', args, { cwd: repo, stdio: 'pipe' });
}
/** Commits as this person, with this many lines in each file. */
async function commit(name: string, email: string, message: string, files: Record<string, number>) {
  for (const [file, lines] of Object.entries(files))
    await writeFile(join(repo, file), 'x\n'.repeat(lines));
  git('add', '.');
  git('-c', `user.name=${name}`, '-c', `user.email=${email}`, 'commit', '-m', message);
}

test('the table counts commits, co-authors and lines, and leaves out generated files', async () => {
  await writeFile(join(dir, 'gitconfig'), '');
  await mkdir(repo);
  git('init', '--quiet');
  await writeFile(join(repo, '.mailmap'), 'Ann Lee <ann@example.com>\n');
  await commit('Ann Lee', 'ann@example.com', 'Add the first file', { 'a.txt': 5 });
  await commit('Ann L.', 'ann@example.com', 'Add a data file', { 'data.csv': 100, 'a.txt': 3 });
  await commit(
    'Bob Ray',
    'bob@example.com',
    'Add the second file\n\nCo-authored-by: Ann L. <ann@example.com>\nCo-authored-by: Cy Moe <cy@example.com>',
    {
      'b.txt': 3,
    },
  );
  git('switch', '--quiet', '-c', 'side');
  await commit('Bob Ray', 'bob@example.com', 'Work on a side branch', { 'c.txt': 2 });
  git('switch', '--quiet', '-');
  git(
    '-c',
    'user.name=Merger',
    '-c',
    'user.email=m@example.com',
    'merge',
    '--no-ff',
    '-m',
    'Merge side',
    'side',
  );

  const page = participation(repo);
  assert.match(page, /^# Participation\n/);
  assert.match(page, /from the git history up to commit `[0-9a-f]+` \(\d{4}-\d{2}-\d{2}\)/);
  assert.match(
    page,
    /\| Person \| Commits \| Co-authored \| Lines added \| Lines removed \|\n\| --- \| --- \| --- \| --- \| --- \|\n\| Ann Lee \| 2 \| 1 \| 6 \| 2 \|\n\| Bob Ray \| 2 \| 0 \| 5 \| 0 \|\n\| Cy Moe \| 0 \| 1 \| 0 \| 0 \|\n/,
  );
  assert.doesNotMatch(page, /Merge/);
  assert.match(
    page,
    /## Ann Lee\n\n- \d{4}-\d{2}-\d{2}: Add the second file \(co-author\)\n- \d{4}-\d{2}-\d{2}: Add a data file\n/,
  );
});

test("db/biz-radar.sql lines are not counted as anyone's work", async () => {
  await mkdir(join(repo, 'db'));
  await commit('Dee Fox', 'dee@example.com', 'Dump the database', { 'db/biz-radar.sql': 50 });
  assert.match(participation(repo), /\| Dee Fox \| 1 \| 0 \| 0 \| 0 \|\n/);
});

test('outside a git repo it says what to do', async () => {
  const plain = await mkdtemp(join(tmpdir(), 'not-a-repo-'));
  // The ceiling stops git looking for a repo above the temporary folder.
  process.env.GIT_CEILING_DIRECTORIES = tmpdir();
  try {
    assert.throws(
      () => participation(plain),
      /needs the git history, so run it in a clone of the repo/,
    );
  } finally {
    delete process.env.GIT_CEILING_DIRECTORIES;
    await rm(plain, { recursive: true, force: true });
  }
});

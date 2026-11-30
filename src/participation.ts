// Writes docs/participation.md, the "participation" part of the report, from the git history:
// who made which commits, who was credited as a co-author, and how many lines each person changed.
// Run it with npm run report. It is not part of npm test, because every new commit would change it.

import { execFileSync } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { markdownText } from './queries.ts';

const ROOT = join(import.meta.dirname, '..');
// Files nobody wrote by hand, so their lines say nothing about who did the work.
const GENERATED =
  /^package-lock\.json$|\.csv$|^docs\/(schema|queries|participation)\.md$|^public\/pico\.|^db\/biz-radar\.sql$/i;
// The separators are bytes that never appear in a name or a subject. The git format spells them %x1e, %x1f and %x1d.
const RECORD = '\x1e';
const FIELD = '\x1f';
const TRAILER = '\x1d';

interface Person {
  name: string;
  commits: number;
  coAuthored: number;
  added: number;
  removed: number;
  work: string[];
}

function git(cwd: string, args: string[], input?: string): string {
  try {
    // The -c settings are fixed so a person's own git config cannot change the counts or the header.
    return execFileSync(
      'git',
      [
        '-c',
        'log.showSignature=false',
        '-c',
        'log.showRoot=true',
        '-c',
        'diff.algorithm=myers',
        '-c',
        'core.quotePath=false',
        ...args,
      ],
      {
        cwd,
        encoding: 'utf8',
        maxBuffer: 1024 * 1024 * 1024, // 1 GB, room for a long history
        input,
        stdio: 'pipe',
      },
    );
  } catch (err) {
    throw new Error('This needs the git history, so run it in a clone of the repo.', {
      cause: err,
    });
  }
}

/** The Markdown for docs/participation.md, built from the git history of the repo that holds cwd. */
export function participation(cwd = ROOT): string {
  const [head, headDate] = git(cwd, ['log', '-1', '--format=%h%x1f%cs']).trim().split(FIELD);
  // %aN is the author's name with .mailmap applied; %cs is the commit date as YYYY-MM-DD.
  const log = git(cwd, [
    'log',
    '--no-merges',
    '--no-renames',
    '--numstat',
    '--format=%x1e%aN%x1f%cs%x1f%s%x1f%(trailers:key=Co-authored-by,valueonly,unfold,separator=%x1d)',
  ])
    .split(RECORD)
    .slice(1);

  const commits = log.map((record) => {
    const [first, ...rest] = record.split('\n');
    const [author, date, subject, trailers] = first.split(FIELD);
    let added = 0;
    let removed = 0;
    for (const line of rest) {
      const [add, del, file] = line.split('\t');
      // A binary file shows "-" instead of a count, and Number("-") is NaN.
      if (file !== undefined && !GENERATED.test(file)) {
        added += Number(add) || 0;
        removed += Number(del) || 0;
      }
    }
    const coAuthors = [
      ...new Set(
        trailers
          .split(TRAILER)
          .map((t) => t.trim())
          .filter(Boolean),
      ),
    ];
    return { author, date, subject, coAuthors, added, removed };
  });

  // GitHub's squash merge credits the other people on a pull request as "Co-authored-by: Name <email>".
  // git check-mailmap turns each into the name the table uses, answering one line per contact.
  const contacts = [...new Set(commits.flatMap((c) => c.coAuthors))];
  const mapped =
    contacts.length > 0
      ? git(cwd, ['check-mailmap', '--stdin'], contacts.join('\n') + '\n').split('\n')
      : [];
  const nameOf = new Map(
    contacts.map((contact, i) => {
      const line = mapped[i] ?? contact;
      return [contact, line.replace(/\s*<.*>$/, '') || line.slice(1, -1)];
    }),
  );

  const people = new Map<string, Person>();
  const person = (name: string) => {
    if (!people.has(name)) {
      people.set(name, { name, commits: 0, coAuthored: 0, added: 0, removed: 0, work: [] });
    }
    return people.get(name)!;
  };
  for (const { author, date, subject, coAuthors, added, removed } of commits) {
    const own = person(author);
    own.commits++;
    own.added += added;
    own.removed += removed;
    own.work.push(`${date}: ${markdownText(subject)}`);
    for (const name of new Set(coAuthors.map((c) => nameOf.get(c)!))) {
      if (name === author) continue;
      const other = person(name);
      other.coAuthored++;
      other.work.push(`${date}: ${markdownText(subject)} (co-author)`);
    }
  }
  const sorted = [...people.values()].sort(
    (a, b) => b.commits - a.commits || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0),
  );

  const lines = [
    '# Participation',
    '',
    `Made by \`npm run report\` from the git history up to commit \`${head}\` (${headDate}). Lines leave out generated files, sample data and \`package-lock.json\`. Same person under two names? Add a line to \`.mailmap\` for each email they used, such as \`Jane Doe <jane@example.com>\` (see \`git help gitmailmap\`), then run it again.`,
    '',
    '| Person | Commits | Co-authored | Lines added | Lines removed |',
    '| --- | --- | --- | --- | --- |',
    ...sorted.map(
      (p) =>
        `| ${markdownText(p.name)} | ${p.commits} | ${p.coAuthored} | ${p.added} | ${p.removed} |`,
    ),
    '',
  ];
  for (const p of sorted) {
    lines.push(`## ${markdownText(p.name)}`, '', ...p.work.map((w) => `- ${w}`), '');
  }
  return lines.join('\n');
}

if (import.meta.main && process.argv.includes('--write')) {
  await writeFile(join(ROOT, 'docs/participation.md'), participation());
  console.log('Wrote docs/participation.md');
}

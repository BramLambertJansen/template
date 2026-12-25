import { spawnSync } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';

// Spec account-module, "Old path, PR 3": the old route file is only named with its marker, except as history.
const REPO = path.join(import.meta.dirname, '../..');

// The marker as check-docs reads it (rule 14): after whitespace with at most one line break.
const BARE = /src\/api\/routes\/accounts\.ts(?!`?[ \t]*(?:\r?\n[ \t]*)?\(withdrawn\))/g;

const HISTORY = [
  'docs/template-changelog.md',
  'docs/template-changelog.d/',
  'docs/template/adr/',
  'docs/plans/',
  'docs/english-conversion.md',
  'test/scripts/fixtures/',
  'test/scripts/account-module-paths.test.ts',
];

/** The line numbers of the mentions without the marker. */
function bareMentions(text: string): number[] {
  return [...text.matchAll(BARE)].map((match) => text.slice(0, match.index).split('\n').length);
}

/** Every tracked file outside the history, as `file:line` per bare mention; one git call. */
function bareInRepo(): { read: number; found: string[] } {
  const list = spawnSync('git', ['ls-files', '-z'], { cwd: REPO, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
  if (list.status !== 0) throw new Error(`git ls-files: ${list.stderr}`);
  const files = list.stdout
    .split('\0')
    .filter(
      (file) =>
        file !== '' && !HISTORY.some((entry) => file === entry || (entry.endsWith('/') && file.startsWith(entry))),
    )
    // A file removed in the worktree but not yet from the index, and a link to a directory, have no text.
    .filter((file) => statSync(path.join(REPO, file), { throwIfNoEntry: false })?.isFile() === true);
  const found = files.flatMap((file) =>
    bareMentions(readFileSync(path.join(REPO, file), 'utf8')).map((line) => `${file}:${String(line)}`),
  );
  return { read: files.length, found };
}

const OLD = 'src/api/routes/accounts.ts';

describe('the old route file of the account actions', () => {
  test.each([
    ['bare', `See ${OLD} for an example.`],
    ['in backticks', `See \`${OLD}\` for an example.`],
    ['at the end of a sentence', `The handlers are in ${OLD}.`],
    ['with a line number', `\`${OLD}:12\``],
    ['with a line number and the marker', `\`${OLD}:12\` (withdrawn)`],
    ['with the marker further on', `\`${OLD}\` is gone (withdrawn)`],
    ['with the marker after an empty line', `\`${OLD}\`\n\n(withdrawn)`],
    ['with another marker', `\`${OLD}\` (example)`],
  ])('account-module/AC-41: a mention %s is found', (_form, source) => {
    expect(bareMentions(source)).toStrictEqual([1]);
  });

  test.each([
    ['marked in backticks', `\`${OLD}\` (withdrawn)`],
    ['marked without backticks', `${OLD} (withdrawn)`],
    ['marked on the next line', `\`${OLD}\`\n  (withdrawn)`],
    ['the integration test', 'src/api/routes/accounts.int.test.ts (example)'],
    ['the list in core', 'src/core/api/account/accounts.ts'],
  ])('account-module/AC-41: %s is not found', (_form, source) => {
    expect(bareMentions(source)).toStrictEqual([]);
  });

  test('account-module/AC-41: no tracked file names it without the marker', () => {
    const { read, found } = bareInRepo();

    // The scan read the repo: an empty list of files would find nothing either.
    expect(read).toBeGreaterThan(500);
    expect(found).toStrictEqual([]);
  });
});

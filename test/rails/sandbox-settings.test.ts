import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

// The deny rule on `*secret*` also becomes sandbox `denyRead`, and the sandbox masks every file that matches. Over the
// whole repo (`./**/*secret*`) that also hit node_modules (better-auth `secret-utils.mjs`, jose `generate_secret.js`):
// typed lint, unit tests and the pre-push hook failed only in the sandbox. `allowRead` cannot reopen that (a more
// specific refusal wins). Hence one rule per tracked directory, and this test fails as soon as a tracked directory is
// not covered: so the protection is not narrower than before the change (docs/reviews/2026-10-13-wrijving.md, S-2).
// The root rule is `/*secret*`: `./*secret*` is a bare file name and, like `.env`, matches at any depth, so also in
// node_modules; a single `/` anchors to the project root and `*` does not cross `/`
// (code.claude.com/docs/en/permissions). For the same reason `.claude` is covered per tracked subdirectory:
// `./.claude/**/*secret*` hit the node_modules in `.claude/worktrees/`. "Not narrower" thus holds for tracked content;
// untracked `.claude` content (the worktrees) is only covered by `.env*`.
type Json = Record<string, unknown>;

function section(value: unknown): Json {
  return typeof value === 'object' && value !== null ? Object.fromEntries(Object.entries(value)) : {};
}

function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}

const settings = section(JSON.parse(readFileSync('.claude/settings.json', 'utf8')));
const deny = strings(section(settings['permissions'])['deny']);
const sandbox = section(settings['sandbox']);
const filesystem = section(sandbox['filesystem']);

const trackedFiles = execFileSync('git', ['ls-files'], { encoding: 'utf8' }).split('\n');

function dirsOf(files: string[], depth: number): string[] {
  const dirs = files
    .map((file) => file.split('/'))
    .filter((parts) => parts.length > depth)
    .map((parts) => parts.slice(0, depth).join('/'));
  return [...new Set(dirs)].filter((dir) => dir !== '');
}

// Not `.claude` itself: it holds the worktrees with their own node_modules; its tracked subdirectories do count.
const trackedDirs = [
  ...dirsOf(trackedFiles, 1).filter((dir) => dir !== '.claude'),
  ...dirsOf(
    trackedFiles.filter((file) => file.startsWith('.claude/')),
    2,
  ),
];

test('geen *secret*-weigering over de hele repo: die maskeert node_modules', () => {
  expect(deny).not.toContain('Read(./**/*secret*)');
  expect(deny).not.toContain('Read(./*secret*)');
  expect(deny).not.toContain('Read(./.claude/**/*secret*)');
});

test('elke getrackte map en de root zijn gedekt door een *secret*-weigering', () => {
  expect(trackedDirs.length).toBeGreaterThan(5);
  expect(deny).toContain('Read(/*secret*)');
  expect(deny).toContain('Read(./.claude/*secret*)');
  expect(trackedDirs.filter((dir) => !deny.includes(`Read(./${dir}/**/*secret*)`))).toStrictEqual([]);
});

test('allowRead heropent alleen .env.example (geen inloggegevens, geen hele mappen)', () => {
  expect(strings(filesystem['allowRead'])).toStrictEqual(['./.env.example']);
});

test('de grens blijft: sandbox verplicht, geen ontsnapping, inloggegevens en .env afgeschermd', () => {
  expect(sandbox['enabled']).toBe(true);
  expect(sandbox['failIfUnavailable']).toBe(true);
  expect(sandbox['allowUnsandboxedCommands']).toBe(false);
  expect(strings(filesystem['denyRead'])).toStrictEqual(expect.arrayContaining(['~/.ssh', '~/.aws']));
  expect(deny).toStrictEqual(
    expect.arrayContaining(['Read(.env)', 'Read(.env.*)', 'Read(~/.ssh/**)', 'Read(~/.aws/**)']),
  );
});

// ADR 0083 point 1 (lesson #553): a denyWrite path that does not exist in the main checkout is masked by the sandbox
// with /dev/null; then git sees a file `.git/commondir` and every git call breaks.
// CHANGED (ADR 0091 point 4, step 2): the effect storage is gone, so denyWrite is empty.
test('denyWrite is leeg en bevat geen ./.git/commondir', () => {
  expect(strings(filesystem['denyWrite'])).toStrictEqual([]);
  expect(strings(filesystem['denyWrite'])).not.toContain('./.git/commondir');
});

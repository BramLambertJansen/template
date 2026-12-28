import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

// The deny rule on `*secret*` also becomes sandbox `denyRead`, and the sandbox masks every file that matches. Over the
// whole repo (`./**/*secret*`) that also hit node_modules (better-auth `secret-utils.mjs`, jose `generate_secret.js`):
// typed lint, unit tests and the pre-push hook failed only in the sandbox. `allowRead` cannot reopen that (a more
// specific refusal wins). Hence one rule per tracked directory, and this test fails as soon as a tracked directory is
// not covered: so the protection is not narrower than before the change (docs/reviews/2026-10-13-wrijving.md, S-2).
// The root rule is `/*secret*`: `./*secret*` is a bare file name and, for the built-in file tools, matches at any depth,
// so also in node_modules; a single `/` anchors to the project root and `*` does not cross `/`
// (code.claude.com/docs/en/permissions). For the same reason `.claude` is covered per tracked subdirectory:
// `./.claude/**/*secret*` hit the node_modules in `.claude/worktrees/`. "Not narrower" thus holds for tracked content;
// untracked `.claude` content (the worktrees) is only covered by `.env*`.
// In the sandbox a bare name such as `.env` reaches only the folder in which the session starts (measured 2026-12-28,
// Claude Code 2.1.358, Linux). Hence also `**/.env` and `**/.env.*` (AC-15), and an `allowRead` for `.env.example` in
// every folder (AC-16).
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

test('no *secret* refusal over the whole repo: it masks node_modules', () => {
  expect(deny).not.toContain('Read(./**/*secret*)');
  expect(deny).not.toContain('Read(./*secret*)');
  expect(deny).not.toContain('Read(./.claude/**/*secret*)');
});

test('every tracked directory and the root are covered by a *secret* refusal', () => {
  expect(trackedDirs.length).toBeGreaterThan(5);
  expect(deny).toContain('Read(/*secret*)');
  expect(deny).toContain('Read(./.claude/*secret*)');
  expect(trackedDirs.filter((dir) => !deny.includes(`Read(./${dir}/**/*secret*)`))).toStrictEqual([]);
});

// The template and the app starter ship the same environment-file rules.
const bothSettings = ['.claude/settings.json', 'starter/.claude/settings.json'].map((path) => {
  const parsed = section(JSON.parse(readFileSync(path, 'utf8')));
  return {
    path,
    deny: strings(section(parsed['permissions'])['deny']),
    allowRead: strings(section(section(parsed['sandbox'])['filesystem'])['allowRead']),
  };
});

test.each(bothSettings)('claude-sandbox-werkstraat/AC-15: $path refuses environment files in every folder', (file) => {
  expect(file.deny).toStrictEqual(
    expect.arrayContaining(['Read(.env)', 'Read(.env.*)', 'Read(**/.env)', 'Read(**/.env.*)']),
  );
});

test.each(bothSettings)('claude-sandbox-werkstraat/AC-16: $path reopens only .env.example, in every folder', (file) => {
  expect(file.allowRead).toStrictEqual(['./**/.env.example']);
});

test('the boundary stays: sandbox mandatory, no escape, credentials and .env shielded', () => {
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
test('denyWrite is empty and holds no ./.git/commondir', () => {
  expect(strings(filesystem['denyWrite'])).toStrictEqual([]);
  expect(strings(filesystem['denyWrite'])).not.toContain('./.git/commondir');
});

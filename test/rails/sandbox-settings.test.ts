import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

// The deny rule on `*secret*` also becomes sandbox `denyRead`, and the sandbox masks every file that matches. Over the
// whole repo (`./**/*secret*`) that also hit node_modules (better-auth `secret-utils.mjs`, jose `generate_secret.js`):
// typed lint, unit tests and the pre-push hook failed only in the sandbox. An `allowRead` with the folder does not reopen
// a package (the refusal wins); one with a pattern does (measured 2026-12-29, Claude Code 2.1.358, Linux). The template
// keeps one rule per tracked directory, and this test fails as soon as a tracked directory is
// not covered: so the protection is not narrower than before the change (docs/reviews/2026-10-13-wrijving.md, S-2).
// The root rule is `/*secret*`: `./*secret*` is a bare file name and, for the built-in file tools, matches at any depth,
// so also in node_modules; a single `/` anchors to the project root and `*` does not cross `/`
// (code.claude.com/docs/en/permissions). For the same reason `.claude` is covered per tracked subdirectory:
// `./.claude/**/*secret*` hit the node_modules in `.claude/worktrees/`. "Not narrower" thus holds for tracked content;
// untracked `.claude` content (the worktrees) is only covered by `.env*`.
// In the sandbox a bare name such as `.env` reaches only the folder in which the session starts (measured 2026-12-28,
// Claude Code 2.1.358, Linux). Hence also `**/.env` and `**/.env.*` (AC-15), and an `allowRead` for `.env.example` in
// every folder (AC-16).
// The app starter keeps the refusal over the whole project and reopens `*secret*` below `node_modules` only (AC-17); its
// refusals on `*secret*` (AC-18) and the switches that make them count (AC-19) are pinned exactly.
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

// The template and the app starter ship the same environment-file refusals; what they reopen differs (AC-16, AC-17).
const bothSettings = ['.claude/settings.json', 'starter/.claude/settings.json'].map((path) => {
  const parsed = section(JSON.parse(readFileSync(path, 'utf8')));
  return { path, deny: strings(section(parsed['permissions'])['deny']) };
});

test.each(bothSettings)('claude-sandbox-werkstraat/AC-15: $path refuses environment files in every folder', (file) => {
  expect(file.deny).toStrictEqual(
    expect.arrayContaining(['Read(.env)', 'Read(.env.*)', 'Read(**/.env)', 'Read(**/.env.*)']),
  );
});

test('claude-sandbox-werkstraat/AC-16: .claude/settings.json reopens only .env.example, in every folder', () => {
  expect(filesystem['allowRead']).toStrictEqual(['./**/.env.example']);
});

const starter = section(JSON.parse(readFileSync('starter/.claude/settings.json', 'utf8')));
const starterSandbox = section(starter['sandbox']);
const starterFilesystem = section(starterSandbox['filesystem']);
const starterDeny = strings(section(starter['permissions'])['deny']);

test('claude-sandbox-werkstraat/AC-17: the starter reopens only .env.example and *secret* in node_modules', () => {
  expect(starterFilesystem['allowRead']).toStrictEqual(['./**/.env.example', './**/node_modules/**/*secret*']);
});

// The checks of AC-18 and AC-19 take the settings, so that samples turned around can show that they fail.
function expectSecretRefusals(parsed: Json): void {
  const refused = strings(section(parsed['permissions'])['deny']).filter((rule) => rule.includes('secret'));
  expect(refused).toStrictEqual(['Read(./**/*secret*)']);
  const hidden = section(section(parsed['sandbox'])['filesystem'])['denyRead'];
  expect(hidden).toStrictEqual(['~/.ssh', '~/.aws', './**/*secret*']);
}

function expectSwitches(parsed: Json): void {
  const switches = section(parsed['sandbox']);
  expect(switches['enabled']).toBe(true);
  expect(switches['failIfUnavailable']).toBe(true);
  expect(switches['allowUnsandboxedCommands']).toBe(false);
}

function starterWithDeny(deny: string[]): Json {
  return { ...starter, permissions: { ...section(starter['permissions']), deny } };
}

function starterWithSandbox(patch: Json): Json {
  return { ...starter, sandbox: { ...starterSandbox, ...patch } };
}

function starterWithDenyRead(denyRead: string[]): Json {
  return starterWithSandbox({ filesystem: { ...starterFilesystem, denyRead } });
}

const otherDeny = starterDeny.filter((rule) => !rule.includes('secret'));

test('claude-sandbox-werkstraat/AC-18: the starter refuses *secret* over the whole project', () => {
  expectSecretRefusals(starter);
});

test.each([
  ['deny narrowed to one folder', starterWithDeny([...otherDeny, 'Read(./src/**/*secret*)'])],
  ['deny narrowed to the root', starterWithDeny([...otherDeny, 'Read(/*secret*)'])],
  ['deny widened beyond the project', starterWithDeny([...otherDeny, 'Read(//**/*secret*)'])],
  ['deny with a second *secret* rule', starterWithDeny([...starterDeny, 'Read(~/**/*secret*)'])],
  ['deny without the rule', starterWithDeny(otherDeny)],
  ['denyRead narrowed to one folder', starterWithDenyRead(['~/.ssh', '~/.aws', './src/**/*secret*'])],
  ['denyRead widened beyond the project', starterWithDenyRead(['~/.ssh', '~/.aws', '//**/*secret*'])],
  ['denyRead with an extra entry', starterWithDenyRead(['~/.ssh', '~/.aws', './**/*secret*', '~/.config'])],
  ['denyRead without the pattern', starterWithDenyRead(['~/.ssh', '~/.aws'])],
  ['denyRead without ~/.ssh', starterWithDenyRead(['~/.aws', './**/*secret*'])],
])('claude-sandbox-werkstraat/AC-18: the check fails on %s', (_, sample) => {
  expect(() => {
    expectSecretRefusals(sample);
  }).toThrow('to strictly equal');
});

test('claude-sandbox-werkstraat/AC-19: the sandbox of the starter is on, fail-closed and not to be left on request', () => {
  expectSwitches(starter);
});

test.each([
  ['enabled', false],
  ['failIfUnavailable', false],
  ['allowUnsandboxedCommands', true],
])('claude-sandbox-werkstraat/AC-19: the check fails on %s: %s', (key, turned) => {
  expect(() => {
    expectSwitches(starterWithSandbox({ [key]: turned }));
  }).toThrow('to be');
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

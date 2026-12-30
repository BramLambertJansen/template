import { readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { spawnSync } from 'node:child_process';
import { declaresGrowth } from '../../scripts/kit/budget.mjs';
import { GIT_ENV } from '../support/git-env.ts';
import { run, git, newDir, ROOT, write } from './app-path-table-fixture.ts';

// Spec agent-samenvoegen/AC-17: `node scripts/kit/pr-preflight.mjs` runs in a fixture repository (cwd) with its own
// path table (derived from the real one), the real floor list and a `refs/remotes/origin/main` ref. Without
// `maintenance` the fixture is an app, where tests and `docs/specs/` are free, so a case shows exactly one kind of line.
const SCRIPT = path.join(ROOT, 'scripts/kit/pr-preflight.mjs');
const FLOOR = readFileSync(path.join(ROOT, '.kit/floor.json'), 'utf8');
const FLOOR_TEST = 'test/security/ownership.int.test.ts';
const UNREADABLE = 'the files of the PR or the floor list on main cannot be read: the owner lands it';
const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

type Setup = { app?: boolean; merge?: string | null; floor?: string | null };

function gatesText({ app = false, merge = 'niet-kritiek' }: Setup): string {
  const raw: unknown = JSON.parse(readFileSync(path.join(ROOT, '.claude/gates.json'), 'utf8'));
  if (typeof raw !== 'object' || raw === null) throw new Error('gates.json is not an object');
  const rest = Object.fromEntries(Object.entries(raw).filter(([key]) => !['maintenance', 'merge'].includes(key)));
  return JSON.stringify({
    ...rest,
    ...(app ? {} : { maintenance: { repository: 'BramLambertJansen/template' } }),
    ...(merge === null ? {} : { merge }),
  });
}

function commit(dir: string, message: string) {
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '--allow-empty', '-m', message);
}

/** A repo on branch `werk` with `basis` committed and `origin/main` on that commit. */
function repo(base: Record<string, string> = {}, setup: Setup = {}): string {
  const dir = newDir('pr-preflight-', dirs);
  const floor = setup.floor === undefined ? FLOOR : setup.floor;
  git(dir, 'init', '-q', '-b', 'werk');
  write(dir, {
    '.claude/gates.json': gatesText(setup),
    ...(floor === null ? {} : { '.kit/floor.json': floor }),
    ...base,
  });
  commit(dir, 'basis');
  git(dir, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  return dir;
}

function update(dir: string, files: Record<string, string>) {
  write(dir, files);
  commit(dir, 'wijziging');
}

function rename(dir: string, from: string, to: string) {
  write(dir, { [path.join(path.dirname(to), '.houvast')]: '' });
  git(dir, 'mv', from, to);
  rmSync(path.join(dir, path.dirname(to), '.houvast'));
  commit(dir, 'hernoemd');
}

function remove(dir: string, file: string) {
  git(dir, 'rm', '-q', file);
  commit(dir, 'weg');
}

const preflight = (dir: string) => run(dir, [process.execPath, SCRIPT]);

// minimum-route/AC-3: without an argument this line follows, when there is something to land in mode `niet-kritiek`.
const ROUTE_UNKNOWN = 'on route ultra the owner lands it';

/** Exit 0 and exactly these lines on stdout, in this order, with the route line where AC-3 adds it. */
function reports(dir: string, lines: string[]) {
  const out = preflight(dir);
  expect(out.status, out.stderr).toBe(0);
  const without = lines[0] === NOTHING || lines[0] === 'lands: the owner (mode)';
  expect(out.stdout).toBe(`${[...lines, ...(without ? [] : [ROUTE_UNKNOWN])].join('\n')}\n`);
}

/** Exit 1, nothing on stdout and one line with the cause on stderr. */
function refuses(dir: string, cause: RegExp) {
  const out = preflight(dir);
  expect(out.status).toBe(1);
  expect(out.stdout).toBe('');
  expect(out.stderr.trimEnd().split('\n')).toHaveLength(1);
  expect(out.stderr).toMatch(cause);
}

const NOTHING = 'lands: nothing to land (no committed changes against origin/main)';
const fromOwner = (m: number, n: number) => `lands: the owner (${String(m)} of ${String(n)} changed files)`;
const fromMainSession = (n: number) => `lands: the main session (${String(n)} changed files, none for the owner)`;
const owner = (path: string) => `owner path: ${path}`;
const statusLine = (path: string) => `spec status line: ${path}`;
const testGone = (path: string) => `deletes a test (${path}): the owner lands it`;
const settings = (path: string) => `changes settings, hooks or workflows (${path}): the owner lands it`;

const CONTENT =
  Array.from({ length: 12 }, (_, i) => `export const regel${String(i)} = ${String(i)};`).join('\n') + '\n';
const spec = (status: string, text = 'The first text.') =>
  `---\nstatus: ${status}\nnamespace: x\n---\n\n# X\n\n## Goal\n\n${text}\n\n## Scope\n\nOne.\nTwo.\nThree.\n`;

describe('agent-samenvoegen/AC-17: command', () => {
  test('agent-samenvoegen/AC-17: package.json has the script pr:preflight', () => {
    const packageName: unknown = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8'));

    expect(packageName).toMatchObject({ scripts: { 'pr:preflight': 'node scripts/kit/pr-preflight.mjs' } });
  });
});

describe('agent-samenvoegen/AC-17: owner paths', () => {
  test('agent-samenvoegen/AC-17: template, an owner path next to a free path', () => {
    const dir = repo();
    update(dir, { 'src/shared/permissions.ts': CONTENT, 'src/web/x.tsx': CONTENT });

    reports(dir, [fromOwner(1, 2), owner('src/shared/permissions.ts')]);
  });

  test('agent-samenvoegen/AC-17: only free paths land by the main session and exit 0', () => {
    const dir = repo();
    update(dir, { 'src/web/x.tsx': CONTENT, 'docs/x.md': 'text\n' });

    reports(dir, [fromMainSession(2)]);
  });

  test('agent-samenvoegen/AC-17: renaming a protected path to a free path names only the old path', () => {
    const dir = repo({ 'src/core/x.ts': CONTENT }, { app: true });
    rename(dir, 'src/core/x.ts', 'src/x.ts');

    reports(dir, [fromOwner(1, 1), owner('src/core/x.ts')]);
  });

  test('agent-samenvoegen/AC-17: a rename between two owner paths is one owner file with a line per path', () => {
    const dir = repo({ 'src/core/a.ts': CONTENT }, { app: true });
    rename(dir, 'src/core/a.ts', 'src/core/b.ts');

    reports(dir, [fromOwner(1, 1), owner('src/core/a.ts'), owner('src/core/b.ts')]);
  });

  test('agent-samenvoegen/AC-17: a rename is counted as one item, also with diff.renames off', () => {
    const dir = repo({ 'src/web/x.test.ts': CONTENT }, { app: true });
    git(dir, 'config', 'diff.renames', 'false');
    rename(dir, 'src/web/x.test.ts', 'src/web/y.test.ts');

    reports(dir, [fromMainSession(1)]);
  });

  test('agent-samenvoegen/AC-17: a path with a space and a non-ASCII letter is printed as it is', () => {
    const dir = repo({}, { app: true });
    update(dir, { 'src/core/een é.ts': CONTENT });

    reports(dir, [fromOwner(1, 1), owner('src/core/een é.ts')]);
  });

  test('agent-samenvoegen/AC-17: the app file of the worktree counts in the path table', () => {
    const app = JSON.stringify({ paden: { 'payments/**': { besluit: 'besluit-pr' } } });
    const dir = repo({ '.claude/gates.app.json': app }, { app: true });
    update(dir, { 'payments/x.ts': CONTENT });

    reports(dir, [fromOwner(1, 1), owner('payments/x.ts')]);
  });
});

describe('agent-samenvoegen/AC-17: status line of a spec', () => {
  test('agent-samenvoegen/AC-17: app, a spec with only a text change lands by the main session', () => {
    const dir = repo({ 'docs/specs/x.md': spec('voorstel') }, { app: true });
    update(dir, { 'docs/specs/x.md': spec('voorstel', 'Another text.') });

    reports(dir, [fromMainSession(1)]);
  });

  test('agent-samenvoegen/AC-17: app, a spec with a status change gets the status line', () => {
    const dir = repo({ 'docs/specs/x.md': spec('voorstel') }, { app: true });
    update(dir, { 'docs/specs/x.md': spec('goedgekeurd') });

    reports(dir, [fromOwner(1, 1), statusLine('docs/specs/x.md')]);
  });

  test('agent-samenvoegen/AC-17: template, a status change gets the owner path and the status line, counted once', () => {
    const path = 'docs/template/specs/x.md';
    const dir = repo({ [path]: spec('voorstel') });
    update(dir, { [path]: spec('approved') });

    reports(dir, [fromOwner(1, 1), owner(path), statusLine(path)]);
  });

  test.each([
    ['added', false],
    ['deleted', true],
  ])('agent-samenvoegen/AC-17: a spec that is %s gets the status line', (_name, gone) => {
    const dir = repo(gone ? { 'docs/specs/x.md': spec('voorstel') } : {}, { app: true });
    if (gone) remove(dir, 'docs/specs/x.md');
    else update(dir, { 'docs/specs/x.md': spec('voorstel') });

    reports(dir, [fromOwner(1, 1), statusLine('docs/specs/x.md')]);
  });

  test('agent-samenvoegen/AC-17: a spec moved out of the spec folder is named by its new path', () => {
    const dir = repo({ 'docs/specs/x.md': spec('voorstel') }, { app: true });
    rename(dir, 'docs/specs/x.md', 'docs/notes/x.md');

    reports(dir, [fromOwner(1, 1), statusLine('docs/notes/x.md')]);
  });

  test('agent-samenvoegen/AC-17: a renamed spec with a status change is named by its new path', () => {
    const dir = repo({ 'docs/specs/x.md': spec('voorstel') }, { app: true });
    git(dir, 'mv', 'docs/specs/x.md', 'docs/specs/y.md');
    update(dir, { 'docs/specs/y.md': spec('goedgekeurd') });

    reports(dir, [fromOwner(1, 1), statusLine('docs/specs/y.md')]);
  });

  test('agent-samenvoegen/AC-17: a spec renamed within the spec folder without a change lands by the main session', () => {
    const dir = repo({ 'docs/specs/x.md': spec('voorstel') }, { app: true });
    rename(dir, 'docs/specs/x.md', 'docs/specs/y.md');

    reports(dir, [fromMainSession(1)]);
  });

  test('agent-samenvoegen/AC-17: a binary change of a spec (no patch) counts as touched', () => {
    const dir = repo({ 'docs/specs/x.md': spec('voorstel') }, { app: true });
    update(dir, { 'docs/specs/x.md': `${spec('voorstel')}\u0000\n` });

    reports(dir, [fromOwner(1, 1), statusLine('docs/specs/x.md')]);
  });

  test('agent-samenvoegen/AC-17: an external diff program is not used', () => {
    const dir = repo({ 'docs/specs/x.md': spec('voorstel') }, { app: true });
    git(dir, 'config', 'diff.external', 'true');
    update(dir, { 'docs/specs/x.md': spec('goedgekeurd') });

    reports(dir, [fromOwner(1, 1), statusLine('docs/specs/x.md')]);
  });
});

describe('agent-samenvoegen/AC-17: hard refusals', () => {
  test('agent-samenvoegen/AC-17: a deleted test', () => {
    const dir = repo({ 'src/web/x.test.ts': CONTENT }, { app: true });
    remove(dir, 'src/web/x.test.ts');

    reports(dir, [fromOwner(1, 1), testGone('src/web/x.test.ts')]);
  });

  test('agent-samenvoegen/AC-17: a test renamed to a non-test names the old path', () => {
    const dir = repo({ 'src/web/x.test.ts': CONTENT }, { app: true });
    rename(dir, 'src/web/x.test.ts', 'src/web/x.ts');

    reports(dir, [fromOwner(1, 1), testGone('src/web/x.test.ts')]);
  });

  test('agent-samenvoegen/AC-17: a workflow gives the owner path and the reason of AC-14', () => {
    const dir = repo({}, { app: true });
    update(dir, { '.github/workflows/x.yml': 'on: push\n' });

    reports(dir, [fromOwner(1, 1), owner('.github/workflows/x.yml'), settings('.github/workflows/x.yml')]);
  });

  test('agent-samenvoegen/AC-17: the floor list is that of origin/main, not of the worktree or the merge base', () => {
    const dir = repo({ [FLOOR_TEST]: CONTENT }, { app: true, floor: 'not json' });
    update(dir, { [FLOOR_TEST]: `${CONTENT}// changed\n` });
    git(dir, 'switch', '-q', '-c', 'hoofd', 'refs/remotes/origin/main');
    update(dir, { '.kit/floor.json': FLOOR });
    git(dir, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
    git(dir, 'switch', '-q', 'werk');

    reports(dir, [fromOwner(1, 1), `touches a floor file (${FLOOR_TEST}): the owner lands it`]);
  });

  test.each([
    ['missing', null],
    ['not JSON', 'not json'],
    ['of the wrong shape', '{"outcomes":"x"}'],
  ])('agent-samenvoegen/AC-17: a floor list that is %s makes every item an owner file', (_name, floor) => {
    const dir = repo({}, { app: true, floor });
    update(dir, { 'src/web/x.tsx': CONTENT, 'docs/x.md': 'text\n' });

    reports(dir, [fromOwner(2, 2), UNREADABLE]);
  });
});

describe('agent-samenvoegen/AC-17: what counts as a change', () => {
  test('agent-samenvoegen/AC-17: uncommitted, staged and untracked files do not count', () => {
    const dir = repo({ 'src/core/x.ts': CONTENT, 'src/core/y.ts': CONTENT }, { app: true });
    update(dir, { 'src/web/x.tsx': CONTENT });
    write(dir, { 'src/core/x.ts': 'changed\n', 'src/core/y.ts': 'staged\n', 'src/core/new.ts': CONTENT });
    git(dir, 'add', 'src/core/y.ts');

    reports(dir, [fromMainSession(1)]);
  });

  test('agent-samenvoegen/AC-17: changes on origin/main after the merge base do not count', () => {
    const dir = repo({}, { app: true });
    update(dir, { 'src/web/x.tsx': CONTENT });
    git(dir, 'switch', '-q', '-c', 'hoofd', 'refs/remotes/origin/main');
    update(dir, { 'src/core/x.ts': CONTENT });
    git(dir, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
    git(dir, 'switch', '-q', 'werk');

    reports(dir, [fromMainSession(1)]);
  });

  test.each([
    ['mode niet-kritiek', {}],
    ['mode eigenaar', { merge: 'eigenaar' }],
    ['no floor list', { floor: null }],
  ])('agent-samenvoegen/AC-17: a branch without changes has nothing to land (%s)', (_name, setup) => {
    reports(repo({}, setup), [NOTHING]);
  });

  test('agent-samenvoegen/AC-17: it writes nothing in the worktree', () => {
    const dir = repo({}, { app: true });
    update(dir, { 'src/core/x.ts': CONTENT });

    reports(dir, [fromOwner(1, 1), owner('src/core/x.ts')]);
    expect(git(dir, 'status', '--porcelain', '--ignored')).toBe('');
  });
});

describe('agent-samenvoegen/AC-17: mode', () => {
  test.each([
    ['eigenaar', { merge: 'eigenaar' }],
    ['missing', { merge: null }],
    ['eigenaar, without a floor list', { merge: 'eigenaar', floor: null }],
  ])('agent-samenvoegen/AC-17: mode %s gives only the mode conclusion', (_name, setup) => {
    const dir = repo({ 'src/web/x.test.ts': CONTENT, 'docs/specs/x.md': spec('voorstel') }, setup);
    remove(dir, 'src/web/x.test.ts');
    update(dir, { 'docs/specs/x.md': spec('goedgekeurd'), '.github/x.yml': 'x\n' });

    reports(dir, ['lands: the owner (mode)']);
  });
});

describe('agent-samenvoegen/AC-17: conclusion and split', () => {
  test('agent-samenvoegen/AC-17: a mixed branch gives the counts, every group in order and the rest', () => {
    const dir = repo({ 'docs/specs/x.md': spec('voorstel'), 'src/web/x.test.ts': CONTENT }, { app: true });
    git(dir, 'rm', '-q', 'src/web/x.test.ts');
    update(dir, {
      '.github/workflows/x.yml': 'on: push\n',
      'docs/specs/x.md': spec('goedgekeurd'),
      'src/core/x.ts': 'export const core = true;\n',
      'src/web/a.tsx': 'export const a = 1;\n',
      'src/web/b.tsx': 'export const b = 2;\n',
    });

    reports(dir, [
      fromOwner(4, 6),
      owner('.github/workflows/x.yml'),
      owner('src/core/x.ts'),
      statusLine('docs/specs/x.md'),
      testGone('src/web/x.test.ts'),
      settings('.github/workflows/x.yml'),
    ]);
  });

  test('agent-samenvoegen/AC-17: one file with several reasons is counted once', () => {
    const path = '.claude/x.test.mjs';
    const dir = repo({ [path]: CONTENT }, { app: true });
    git(dir, 'rm', '-q', path);
    update(dir, { 'src/web/a.tsx': 'export const a = 1;\n' });

    reports(dir, [fromOwner(1, 2), owner(path), testGone(path), settings(path)]);
  });
});

describe('agent-samenvoegen/AC-17: errors', () => {
  test.each([
    ['the list of files (a rename with a change)', 'docs/specs/y.md'],
    ['the patch of a spec', 'docs/specs/x.md'],
  ])('agent-samenvoegen/AC-17: a git diff that fails on %s: exit 1 with the cause', (_name, to) => {
    const dir = repo({ 'docs/specs/x.md': spec('voorstel') }, { app: true });
    const blob = git(dir, 'rev-parse', 'HEAD:docs/specs/x.md');
    if (to !== 'docs/specs/x.md') git(dir, 'mv', 'docs/specs/x.md', to);
    update(dir, { [to]: spec('goedgekeurd') });
    rmSync(path.join(dir, '.git/objects', blob.slice(0, 2), blob.slice(2)));

    refuses(dir, /git diff/);
  });

  test('agent-samenvoegen/AC-17: without origin/main it exits 1 with the cause', () => {
    const dir = repo();
    git(dir, 'update-ref', '-d', 'refs/remotes/origin/main');

    refuses(dir, /origin\/main/);
  });

  test('agent-samenvoegen/AC-17: a local branch named origin/main does not count as the remote ref', () => {
    const dir = repo();
    git(dir, 'update-ref', '-d', 'refs/remotes/origin/main');
    git(dir, 'branch', 'origin/main');

    refuses(dir, /origin\/main/);
  });

  test('agent-samenvoegen/AC-17: without a merge base it exits 1 with the cause', () => {
    const dir = repo();
    git(dir, 'switch', '-q', '--orphan', 'los');
    update(dir, { '.claude/gates.json': gatesText({}), '.kit/floor.json': FLOOR });

    refuses(dir, /merge base/i);
  });

  test.each([
    ['gates.json is not JSON', { '.claude/gates.json': '{' }, /gates\.json/],
    ['gates.app.json is not JSON', { '.claude/gates.app.json': '{' }, /gates\.app\.json/],
    ['the path table has no paden', { '.claude/gates.json': '{"merge":"niet-kritiek"}' }, /gates\.json|paden/],
  ])('agent-samenvoegen/AC-17: %s: exit 1 with the cause', (_name, files, cause) => {
    const dir = repo();
    update(dir, { 'src/web/x.tsx': CONTENT });
    write(dir, files);

    refuses(dir, cause);
  });

  test('agent-samenvoegen/AC-17: without gates.json it exits 1 with the cause', () => {
    const dir = repo();
    update(dir, { 'src/web/x.tsx': CONTENT });
    rmSync(path.join(dir, '.claude/gates.json'));

    refuses(dir, /gates\.json/);
  });
});

// budget-per-pr/AC-7: preflight adds the growth and agent lines of the committed head.
const MANIFEST = { '.kit/starter.json': '{"files":[],"rootFiles":[],"trees":[]}' };
const agentFile = (model: string) => ({ '.claude/agents/quartz.md': `---\nmodel: ${model}\neffort: low\n---\n` });

/** Preflight with an explicit environment: nothing of the CI job around this test. */
function explicit(dir: string) {
  return spawnSync(process.execPath, [SCRIPT], {
    cwd: dir,
    encoding: 'utf8',
    env: { ...GIT_ENV, PATH: process.env['PATH'] ?? '/usr/bin:/bin', HOME: dir, CLAUDECODE: '' },
  });
}

const GROWTH = /^check:budget: (notice: )?factory grows by 10 bytes, 1 files; /m;
const TEN = { 'scripts/new.mjs': 'x'.repeat(10) };
const LANDING = [fromOwner(1, 1), owner('scripts/new.mjs'), ROUTE_UNKNOWN];

/** The stdout lines of a template fixture whose only change is `scripts/new.mjs`: landing lines come first. */
function landingFirst(stdout: string): string[] {
  const lines = stdout.trimEnd().split('\n');
  expect(lines[0]).toMatch(/^lands: /);
  return lines;
}

describe('budget-per-pr/AC-7: preflight prints the growth of the committed head', () => {
  test('budget-per-pr/AC-7: the growth line follows the landing lines and declares nothing itself', () => {
    const dir = repo(MANIFEST);
    update(dir, TEN);

    const result = explicit(dir);

    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toMatch(GROWTH);
    const lines = landingFirst(result.stdout);
    const first = lines.findIndex((line) => line.startsWith('check:budget: '));
    expect(lines.slice(first).every((line) => line.startsWith('check:budget: '))).toBe(true);
    expect(result.stdout).toContain('scripts/new.mjs');
    expect(declaresGrowth(result.stdout)).toBe(false);
  });

  test('budget-per-pr/AC-7: a raised agent is printed', () => {
    const dir = repo({ ...MANIFEST, ...agentFile('sonnet') });
    update(dir, agentFile('opus'));

    expect(explicit(dir).stdout).toMatch(/^check:budget: (notice: )?quartz: model sonnet -> opus$/m);
  });

  test('budget-per-pr/AC-7: uncommitted and staged files are not measured', () => {
    const dir = repo(MANIFEST);
    update(dir, TEN);
    write(dir, { 'scripts/staged.mjs': 'x'.repeat(100), 'scripts/new.mjs': 'x'.repeat(50) });
    git(dir, 'add', 'scripts/staged.mjs');

    const result = explicit(dir);

    expect(result.stdout).toMatch(GROWTH);
    expect(result.stdout).not.toContain('scripts/staged.mjs');
  });

  test.each([
    ['missing', {}],
    ['not JSON', { '.kit/starter.json': '{\n  not json\n}\n' }],
  ])('budget-per-pr/AC-7: a manifest that is %s: one line on stderr, same conclusion and exit 0', (_name, base) => {
    const dir = repo(base);
    update(dir, TEN);

    const result = explicit(dir);

    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toBe(`${LANDING.join('\n')}\n`);
    expect(result.stderr.trimEnd().split('\n')).toHaveLength(1);
    expect(result.stderr).not.toBe('');
    expect(result.stderr).not.toContain('not implemented');
  });

  test('budget-per-pr/AC-7: when preflight itself fails, nothing is measured', () => {
    const dir = repo(MANIFEST);
    update(dir, TEN);
    write(dir, { '.claude/gates.json': '{' });

    const result = explicit(dir);

    expect(result.status).toBe(1);
    expect(result.stdout).toBe('');
    expect(result.stderr.trimEnd().split('\n')).toHaveLength(1);
    expect(result.stderr).toMatch(/gates\.json/);
  });
});

// Two skills that the manifest lists: `a` grows from the base, `b` shrinks; the factory does not grow.
const skillMd = (body: number) => `---\nname: x\ndescription: one\n---\n${'w '.repeat(body)}\n`;
const SKILL_A = '.claude/skills/a/SKILL.md';
const SKILL_B = '.claude/skills/b/SKILL.md';
const SKILL_MANIFEST = {
  '.kit/starter.json': JSON.stringify({ files: [SKILL_A, SKILL_B], rootFiles: [], trees: [] }),
};

/** The `check:budget:` lines of preflight on a commit that grows `a` and shrinks `b`. */
function skillLines(): string[] {
  const dir = repo({ ...SKILL_MANIFEST, [SKILL_A]: skillMd(10), [SKILL_B]: skillMd(10) });
  update(dir, { [SKILL_A]: skillMd(30), [SKILL_B]: skillMd(5) });
  const result = explicit(dir);
  expect(result.status, result.stderr).toBe(0);
  return result.stdout.split('\n').filter((line) => line.startsWith('check:budget: '));
}

// Six words of frontmatter around the body: ---, name:, x, description:, one, ---.
const GROWING = 'check:budget: notice: skill a: 16 -> 36 words';

describe('skill-size-credit/AC-9: preflight and the skill rows', () => {
  test('skill-size-credit/AC-9: the growing row of the committed head is printed, the shrinking one is not', () => {
    const lines = skillLines();

    expect(lines).toContain(GROWING);
    expect(lines.filter((line) => line.includes('skill b:'))).toStrictEqual([]);
  });
});

describe('budget-per-pr/AC-7: preflight prints a growing skill', () => {
  test('budget-per-pr/AC-7: the growing skill line follows the landing lines and declares nothing itself', () => {
    const lines = skillLines();

    expect(lines).toContain(GROWING);
    expect(declaresGrowth(lines.join('\n'))).toBe(false);
  });
});

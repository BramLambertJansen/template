import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, describe, expect, test } from 'vitest';
import { command, diffFromGit, plan, planFor } from '../../scripts/kit/gate-push.mjs';
import { inTemplate } from '../../scripts/kit/template-release.mjs';
import { GIT_ENV } from '../support/git-env.ts';

// CHANGED (ticket 76, spec push-gate-by-path, owner decision 23 December 2026): plan() takes the diff and the by-path
// tests, test:unit runs `vitest related` on the changed paths, and the diff also carries deleted and added paths.
// CHANGED (english-part-tests-retired, ADR 0132, R-TEST-02): the by-path tests are a plain list; the rules that chose
// the part tests of the translation are gone.
const NONE: string[] = [];
const changed = (...paden: string[]) => ({ changed: paden, existing: paden, added: [] });

// gate:push (pre-push, R-CI-04): the slow fast gates scoped to the changed files, the rest as in gate:fast, and the whole
// gate:fast when a change steers every check.
describe('gate:push plan', () => {
  test('a source and a doc change: format both, lint only the source', () => {
    expect(plan(changed('src/api/server.ts', 'docs/golden-path.md'), NONE)).toStrictEqual({
      complete: false,
      format: ['src/api/server.ts', 'docs/golden-path.md'],
      lint: ['src/api/server.ts'],
      related: ['src/api/server.ts', 'docs/golden-path.md'],
    });
  });

  test.each([
    'package.json',
    'pnpm-lock.yaml',
    'eslint.config.js',
    'eslint-suppressions.json',
    'vitest.config.ts',
    'tsconfig.web.json',
    'rails/eslint/classes-kit.mjs',
    'test/setup/capability.ts',
    'test/support/absence.ts',
    'scripts/kit/gates.mjs',
    'lefthook.yml',
    '.claude/settings.json',
    '.claude/skills/deliver/SKILL.md',
    '.github/workflows/ci.yml',
    'scripts/kit/format-check.mjs',
    'scripts/kit/base.mjs',
    '.editorconfig',
  ])('%s steers every check: the whole gate:fast', (path) => {
    expect(plan(changed('src/api/server.ts', path), NONE)).toMatchObject({ complete: true });
  });

  test('NUL-delimited git output keeps a path with a non-ASCII character, a tab or a quote as it is', () => {
    expect(diffFromGit('M\0src/café.ts\0A\0docs/a\tb.md\0D\0docs/"q".md\0')).toStrictEqual({
      changed: ['src/café.ts', 'docs/a\tb.md', 'docs/"q".md'],
      existing: ['src/café.ts', 'docs/a\tb.md'],
      added: ['docs/a\tb.md'],
    });
  });

  test('more than 500 changed files: the whole gate:fast', () => {
    const many = Array.from({ length: 501 }, (_, i) => `docs/x${String(i)}.md`);

    expect(plan(changed(...many), NONE)).toMatchObject({ complete: true });
  });

  test('nothing changed: a scoped run with no files', () => {
    expect(plan(changed(), NONE)).toStrictEqual({ complete: false, format: [], lint: [], related: [] });
  });
});

describe('gate:push commands', () => {
  const files = { format: ['a.md', 'b.ts'], lint: ['b.ts'], related: ['a.md', 'b.ts', 'c.test.ts'] };

  test('format:check and lint get only the changed files', () => {
    expect(command('format:check', files)?.args.slice(-3)).toStrictEqual(['--', 'a.md', 'b.ts']);
    expect(command('lint', files)?.args.slice(-2)).toStrictEqual(['--', 'b.ts']);
  });

  test('test:unit runs the tests that the changes touch, and the by-path tests', () => {
    expect(command('test:unit', files)).toStrictEqual({
      command: 'pnpm',
      args: [
        'exec',
        'vitest',
        'related',
        '--run',
        '--project',
        'unit',
        '--project',
        'web',
        '--passWithNoTests',
        'a.md',
        'b.ts',
        'c.test.ts',
      ],
    });
  });

  test('push-gate-by-path/AC-21: a path that starts with a dash is no option for Vitest', () => {
    const files = { format: [], lint: [], related: ['--testNamePattern=x', 'src/a-b.ts'] };

    expect(command('test:unit', files)?.args.slice(-2)).toStrictEqual(['./--testNamePattern=x', 'src/a-b.ts']);
  });

  test('a gate without files is skipped (null); the other fast gates run as in gate:fast', () => {
    expect(command('lint', { format: ['a.md'], lint: [], related: ['a.md'] })).toBeNull();
    expect(command('ratchet', files)).toStrictEqual({ command: 'pnpm', args: ['ratchet'] });
  });
});

// Spec push-gate-by-path (ticket 76): the by-path tests in the plan and the command.
const REPO = path.join(import.meta.dirname, '../..');
const CLASSES = 'test/scripts/starter-classes.test.ts';
const UNIT = ['exec', 'vitest', 'related', '--run', '--project', 'unit', '--project', 'web', '--passWithNoTests'];
const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function tmp(): string {
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'gate-push-')));
  dirs.push(dir);
  return dir;
}

function write(dir: string, files: Readonly<Record<string, string>>): void {
  for (const [file, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    writeFileSync(path.join(dir, file), content);
  }
}

function git(dir: string, ...args: string[]): string {
  const r = spawnSync('git', args, { cwd: dir, env: { ...process.env, ...GIT_ENV }, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`);
  return r.stdout.trim();
}

function commit(dir: string): string {
  git(dir, 'add', '-A');
  git(dir, 'commit', '-qm', 'step', '--allow-empty');
  return git(dir, 'rev-parse', 'HEAD');
}

/** A committed repository with four sources and every test a rule can choose. */
function repository(extra: Readonly<Record<string, string>> = {}): { dir: string; base: string } {
  const dir = tmp();
  git(dir, 'init', '-q');
  write(dir, {
    'src/a.ts': 'export const a = 1;\n',
    'src/b.ts': 'export const b = 2;\n',
    'src/other.ts': 'export const other = 3;\n',
    'src/gone.ts': 'export const gone = 4;\n',
    [CLASSES]: '',
    'src/web/features/design-system/toolbox.test.tsx': '',
    ...extra,
  });
  return { dir, base: commit(dir) };
}

/** The plan of planFor, which must be there. */
function planOf(dir: string, base: string) {
  expect(() => planFor(dir, base)).not.toThrow();
  const choice = planFor(dir, base);
  if (choice === null) throw new Error('planFor: git failed');
  return choice;
}

/** The plan of planFor, which must be a scoped one. */
function scoped(dir: string, base: string) {
  const choice = planOf(dir, base);
  if (choice.complete) throw new Error(`whole gate:fast: ${choice.reason}`);
  return choice;
}

function unitArgs(files: Parameters<typeof command>[1]): string[] {
  const commandLine = command('test:unit', files);
  expect(commandLine).toMatchObject({ command: 'pnpm' });
  return commandLine?.args ?? [];
}

/** Vitest's own bin with node, never `pnpm exec`: with a linked node_modules pnpm empties the real one. */
function vitest(dir: string, args: readonly string[], cache = path.join(tmp(), 'modules')) {
  expect(args.slice(0, 2)).toStrictEqual(['exec', 'vitest']);
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('VITEST')));
  const r = spawnSync(process.execPath, [path.join(dir, 'node_modules/vitest/vitest.mjs'), ...args.slice(2)], {
    cwd: dir,
    env: { ...env, VITEST_FS_MODULE_CACHE_PATH: cache },
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  return { status: r.status, out: `${r.stdout}${r.stderr}` };
}

describe('gate:push plan from a real repository', () => {
  test('push-gate-by-path/AC-4: a deleted file goes to vitest related, not to format or lint', () => {
    const { dir, base } = repository();
    git(dir, 'rm', '-q', 'src/a.ts');
    commit(dir);

    const choice = scoped(dir, base);

    expect(choice.related).toStrictEqual(['src/a.ts']);
    expect(choice.format).not.toContain('src/a.ts');
    expect(choice.lint).not.toContain('src/a.ts');
  });

  test('push-gate-by-path/AC-4: a rename also counts the new path as added', () => {
    const { dir, base } = repository();
    git(dir, 'mv', 'src/a.ts', 'src/renamed.ts');
    commit(dir);

    const choice = scoped(dir, base);

    expect(choice.related).toStrictEqual(['src/a.ts', 'src/renamed.ts', CLASSES]);
    expect(choice.format).toStrictEqual(['src/renamed.ts']);
  });

  test('push-gate-by-path/AC-9: files that no rule matches give vitest related with exactly those paths', () => {
    const { dir, base } = repository();
    write(dir, { 'src/other.ts': 'export const other = 5;\n' });
    git(dir, 'rm', '-q', 'src/gone.ts');
    commit(dir);

    expect(unitArgs(scoped(dir, base))).toStrictEqual([...UNIT, 'src/gone.ts', 'src/other.ts']);
  });

  // REMOVED with owner approval (ADR 0132, 27 December 2026): push-gate-by-path/AC-11, AC-15 and AC-23; no by-path rule
  // reads a fixture any more, so none can be unreadable.

  test('push-gate-by-path/AC-20: a changed by-path test chosen by two sources is in the command once', () => {
    const { dir, base } = repository();
    // Two added files both choose the class test, which is itself changed too.
    write(dir, { 'src/new-a.ts': 'a\n', 'src/new-b.ts': 'b\n', [CLASSES]: '// changed\n' });
    commit(dir);

    const args = unitArgs(scoped(dir, base));

    expect(args.slice(UNIT.length).toSorted()).toStrictEqual(['src/new-a.ts', 'src/new-b.ts', CLASSES]);
  });
});

describe('gate:push without a readable base', () => {
  test('push-gate-by-path/AC-22: a base that git cannot read gives null', () => {
    const { dir } = repository();

    expect(planFor(dir, 'no-such-ref')).toBeNull();
  });
});

describe('gate:push steering files', () => {
  test('push-gate-by-path/AC-13: a change to the by-path module runs the whole gate:fast', () => {
    expect(plan(changed('scripts/kit/push-by-path.mjs'), NONE)).toMatchObject({ complete: true });
  });

  test('push-gate-by-path/AC-19: a deleted steering file runs the whole gate:fast', () => {
    const diff = { changed: ['rails/eslint/classes-kit.mjs'], existing: [], added: [] };

    expect(plan(diff, NONE)).toMatchObject({ complete: true });
  });

  test('push-gate-by-path/AC-19: deleted paths count for the limit of 500', () => {
    const gone = Array.from({ length: 501 }, (_, i) => `docs/x${String(i)}.md`);

    expect(plan({ changed: gone, existing: [], added: [] }, NONE)).toMatchObject({ complete: true });
  });
});

/** A tiny project with a unit and a web project, whose one test leaves a marker when it runs. */
function marked(): string {
  const dir = tmp();
  symlinkSync(path.join(REPO, 'node_modules'), path.join(dir, 'node_modules'));
  write(dir, {
    'package.json': '{ "private": true, "type": "module" }\n',
    'vitest.config.mjs': [
      "export default { cacheDir: '.cache', test: { projects: [",
      "  { cacheDir: '.cache', test: { name: 'unit', include: ['test/**/*.test.ts'] } },",
      "  { cacheDir: '.cache', test: { name: 'web', include: ['src/**/*.test.tsx'] } },",
      '] } };',
    ].join('\n'),
    'src/a.ts': 'export const a = 1;\n',
    'test/a.test.ts': [
      "import { writeFileSync } from 'node:fs';",
      "import { test } from 'vitest';",
      "import { a } from '../src/a.ts';",
      "test('runs', () => writeFileSync('ran', String(a)));",
    ].join('\n'),
  });
  return dir;
}

describe('gate:push test:unit in the real Vitest', () => {
  test('push-gate-by-path/AC-10: with no changed file no test runs and the exit code is 0', () => {
    const dir = marked();
    const empty = plan(changed(), NONE);
    if (empty.complete) throw new Error(empty.reason);

    const nothing = vitest(dir, unitArgs(empty));

    expect(nothing, nothing.out).toMatchObject({ status: 0 });
    expect(existsSync(path.join(dir, 'ran'))).toBe(false);
    // The same project does run its test when a source it imports changed.
    vitest(dir, unitArgs({ format: [], lint: [], related: ['src/a.ts'] }));
    expect(existsSync(path.join(dir, 'ran'))).toBe(true);
  }, 120_000);
});

let lessons: string | undefined;

afterAll(() => {
  if (lessons !== undefined) rmSync(path.dirname(lessons), { recursive: true, force: true });
});

/**
 * A clone of the committed state with linked packages and its own module cache, with its HEAD now as the basis.
 */
function clone(): { dir: string; base: string; cache: string } {
  if (lessons === undefined) {
    lessons = path.join(realpathSync(mkdtempSync(path.join(tmpdir(), 'gate-push-clone-'))), 'clone');
    git(REPO, 'clone', '-q', '--shared', REPO, lessons);
    symlinkSync(path.join(REPO, 'node_modules'), path.join(lessons, 'node_modules'));
  }
  const cache = path.join(path.dirname(lessons), 'modules');
  return { dir: lessons, base: git(lessons, 'rev-parse', 'HEAD'), cache };
}

// Only in the template: the lesson is about its class list.
describe('gate:push catches the counted lesson on a clone of this repository', () => {
  test('push-gate-by-path/AC-14: a new spec file without a class turns the chosen tests red (lesson #1659)', () => {
    if (!inTemplate(REPO)) return;
    const { dir, base, cache } = clone();
    write(dir, { 'e2e/files-extra.spec.ts': 'export {};\n' });
    commit(dir);

    const run = vitest(dir, unitArgs(scoped(dir, base)), cache);

    expect(run.out).toContain('"classes" gives no class: e2e/files-extra.spec.ts');
    expect(run.status).toBe(1);
  }, 180_000);
});

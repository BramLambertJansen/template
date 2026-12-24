import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, describe, expect, test } from 'vitest';
import { commando, diffUitGit, plan, planVoor } from '../../scripts/kit/gate-push.mjs';
import { inTemplate } from '../../scripts/kit/template-release.mjs';
import { GIT_ENV } from '../support/git-env.ts';

// CHANGED (ticket 76, spec push-gate-by-path, owner decision 23 December 2026): plan() takes the diff and the by-path
// tests, test:unit runs `vitest related` on the changed paths, and the diff also carries deleted and added paths.
const GEEN = { tests: [], fout: null };
const gewijzigd = (...paden: string[]) => ({ changed: paden, existing: paden, added: [] });

// gate:push (pre-push, R-CI-04): the slow fast gates scoped to the changed files, the rest as in gate:fast, and the whole
// gate:fast when a change steers every check.
describe('gate:push plan', () => {
  test('a source and a doc change: format both, lint only the source', () => {
    expect(plan(gewijzigd('src/api/server.ts', 'docs/gouden-pad.md'), GEEN)).toStrictEqual({
      volledig: false,
      format: ['src/api/server.ts', 'docs/gouden-pad.md'],
      lint: ['src/api/server.ts'],
      related: ['src/api/server.ts', 'docs/gouden-pad.md'],
    });
  });

  test.each([
    'package.json',
    'pnpm-lock.yaml',
    'eslint.config.js',
    'eslint-suppressions.json',
    'vitest.config.ts',
    'tsconfig.web.json',
    'rails/eslint/klassen-kit.mjs',
    'test/setup/vermogen.ts',
    'test/support/absence.ts',
    'scripts/kit/gates.mjs',
    'lefthook.yml',
    '.claude/settings.json',
    '.claude/skills/opleveren/SKILL.md',
    '.github/workflows/ci.yml',
    'scripts/kit/format-check.mjs',
    'scripts/kit/basis.mjs',
    '.editorconfig',
  ])('%s steers every check: the whole gate:fast', (pad) => {
    expect(plan(gewijzigd('src/api/server.ts', pad), GEEN)).toMatchObject({ volledig: true });
  });

  test('NUL-delimited git output keeps a path with a non-ASCII character, a tab or a quote as it is', () => {
    expect(diffUitGit('M\0src/café.ts\0A\0docs/a\tb.md\0D\0docs/"q".md\0')).toStrictEqual({
      changed: ['src/café.ts', 'docs/a\tb.md', 'docs/"q".md'],
      existing: ['src/café.ts', 'docs/a\tb.md'],
      added: ['docs/a\tb.md'],
    });
  });

  test('more than 500 changed files: the whole gate:fast', () => {
    const veel = Array.from({ length: 501 }, (_, i) => `docs/x${String(i)}.md`);

    expect(plan(gewijzigd(...veel), GEEN)).toMatchObject({ volledig: true });
  });

  test('nothing changed: a scoped run with no files', () => {
    expect(plan(gewijzigd(), GEEN)).toStrictEqual({ volledig: false, format: [], lint: [], related: [] });
  });
});

describe('gate:push commands', () => {
  const bestanden = { format: ['a.md', 'b.ts'], lint: ['b.ts'], related: ['a.md', 'b.ts', 'c.test.ts'] };

  test('format:check and lint get only the changed files', () => {
    expect(commando('format:check', bestanden)?.args.slice(-3)).toStrictEqual(['--', 'a.md', 'b.ts']);
    expect(commando('lint', bestanden)?.args.slice(-2)).toStrictEqual(['--', 'b.ts']);
  });

  test('test:unit runs the tests that the changes touch, and the by-path tests', () => {
    expect(commando('test:unit', bestanden)).toStrictEqual({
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

    expect(commando('test:unit', files)?.args.slice(-2)).toStrictEqual(['./--testNamePattern=x', 'src/a-b.ts']);
  });

  test('a gate without files is skipped (null); the other fast gates run as in gate:fast', () => {
    expect(commando('lint', { format: ['a.md'], lint: [], related: ['a.md'] })).toBeNull();
    expect(commando('ratchet', bestanden)).toStrictEqual({ command: 'pnpm', args: ['ratchet'] });
  });
});

// Spec push-gate-by-path (ticket 76): the by-path tests in the plan and the command.
const REPO = path.join(import.meta.dirname, '../..');
const STRINGS = 'test/scripts/fixtures/english-conversion/strings/d.json';
const PART = 'test/scripts/english-strings-d.test.ts';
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

/** A committed repository with a strings part over two sources and every test a rule can choose. */
function repository(extra: Readonly<Record<string, string>> = {}): { dir: string; basis: string } {
  const dir = tmp();
  git(dir, 'init', '-q');
  write(dir, {
    'src/a.ts': 'export const a = 1;\n',
    'src/b.ts': 'export const b = 2;\n',
    'src/other.ts': 'export const other = 3;\n',
    'src/gone.ts': 'export const gone = 4;\n',
    [STRINGS]: JSON.stringify({ part: 'd', files: ['src/a.ts', 'src/b.ts'], kept: [], deferred: [] }),
    [PART]: '// part test\n',
    [CLASSES]: '',
    'test/docs/rulebook-english.test.ts': '',
    'src/web/features/design-system/toolbox.test.tsx': '',
    ...extra,
  });
  return { dir, basis: commit(dir) };
}

/** The plan of planVoor, which must be there. */
function planOf(dir: string, basis: string) {
  expect(() => planVoor(dir, basis)).not.toThrow();
  const keuze = planVoor(dir, basis);
  if (keuze === null) throw new Error('planVoor: git failed');
  return keuze;
}

/** The plan of planVoor, which must be a scoped one. */
function scoped(dir: string, basis: string) {
  const keuze = planOf(dir, basis);
  if (keuze.volledig) throw new Error(`whole gate:fast: ${keuze.reden}`);
  return keuze;
}

function unitArgs(files: Parameters<typeof commando>[1]): string[] {
  const opdracht = commando('test:unit', files);
  expect(opdracht).toMatchObject({ command: 'pnpm' });
  return opdracht?.args ?? [];
}

/** Vitest's own bin with node, never `pnpm exec`: with a linked node_modules pnpm empties the real one. */
function vitest(dir: string, args: readonly string[], cache = path.join(tmp(), 'modules')) {
  expect(args.slice(0, 2)).toStrictEqual(['exec', 'vitest']);
  const env = Object.fromEntries(Object.entries(process.env).filter(([naam]) => !naam.startsWith('VITEST')));
  const r = spawnSync(process.execPath, [path.join(dir, 'node_modules/vitest/vitest.mjs'), ...args.slice(2)], {
    cwd: dir,
    env: { ...env, VITEST_FS_MODULE_CACHE_PATH: cache },
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  return { status: r.status, uit: `${r.stdout}${r.stderr}` };
}

describe('gate:push plan from a real repository', () => {
  test('push-gate-by-path/AC-4: a deleted file of a strings part chooses that part, not for format or lint', () => {
    const { dir, basis } = repository();
    git(dir, 'rm', '-q', 'src/a.ts');
    commit(dir);

    const keuze = scoped(dir, basis);

    expect(keuze.related).toContain(PART);
    expect(keuze.format).not.toContain('src/a.ts');
    expect(keuze.lint).not.toContain('src/a.ts');
  });

  test('push-gate-by-path/AC-4: a rename also counts the new path as added', () => {
    const { dir, basis } = repository();
    git(dir, 'mv', 'src/a.ts', 'src/renamed.ts');
    commit(dir);

    const keuze = scoped(dir, basis);

    expect(keuze.related).toEqual(expect.arrayContaining(['src/a.ts', 'src/renamed.ts', PART, CLASSES]));
    expect(keuze.format).toStrictEqual(['src/renamed.ts']);
  });

  test('push-gate-by-path/AC-9: files that no rule matches give vitest related with exactly those paths', () => {
    const { dir, basis } = repository();
    write(dir, { 'src/other.ts': 'export const other = 5;\n' });
    git(dir, 'rm', '-q', 'src/gone.ts');
    commit(dir);

    expect(unitArgs(scoped(dir, basis))).toStrictEqual([...UNIT, 'src/gone.ts', 'src/other.ts']);
  });

  test.each([
    ['missing', null],
    ['no valid JSON', '{'],
  ])('push-gate-by-path/AC-11: a strings fixture that is %s gives the whole gate:fast', (_name, fixture) => {
    const { dir, basis } = repository();
    if (fixture === null) git(dir, 'rm', '-q', STRINGS);
    else write(dir, { [STRINGS]: fixture });
    write(dir, { 'src/other.ts': 'export const other = 5;\n' });
    commit(dir);

    const keuze = planOf(dir, basis);

    expect(keuze).toMatchObject({ volledig: true });
    expect(keuze.volledig ? keuze.reden : '').toMatch(/^\S*strings\/d\.json is unreadable$/);
  });

  test('push-gate-by-path/AC-20: a changed by-path test chosen by two sources is in the command once', () => {
    const { dir, basis } = repository();
    write(dir, { 'src/a.ts': 'a\n', 'src/b.ts': 'b\n', [PART]: '// changed\n' });
    commit(dir);

    const args = unitArgs(scoped(dir, basis));

    expect(args.slice(UNIT.length).toSorted()).toStrictEqual(['src/a.ts', 'src/b.ts', PART]);
  });
});

describe('gate:push without a readable base, and the order of the reasons', () => {
  const unreadable = { tests: null, fout: `${STRINGS} is unreadable` };

  test('push-gate-by-path/AC-22: a base that git cannot read gives null', () => {
    const { dir } = repository();

    expect(planVoor(dir, 'no-such-ref')).toBeNull();
  });

  test('push-gate-by-path/AC-23: a steering file wins over an unreadable fixture', () => {
    expect(plan(gewijzigd('package.json'), unreadable)).toStrictEqual({
      volledig: true,
      reden: 'package.json steers every check',
    });
  });

  test('push-gate-by-path/AC-23: more than 500 paths win over an unreadable fixture', () => {
    const veel = Array.from({ length: 501 }, (_, i) => `docs/x${String(i)}.md`);

    expect(plan(gewijzigd(...veel), unreadable)).toStrictEqual({
      volledig: true,
      reden: '501 changed files, more than 500',
    });
  });
});

describe('gate:push steering files', () => {
  test('push-gate-by-path/AC-13: a change to the by-path module runs the whole gate:fast', () => {
    expect(plan(gewijzigd('scripts/kit/push-by-path.mjs'), GEEN)).toMatchObject({ volledig: true });
  });

  test('push-gate-by-path/AC-19: a deleted steering file runs the whole gate:fast', () => {
    const diff = { changed: ['rails/eslint/klassen-kit.mjs'], existing: [], added: [] };

    expect(plan(diff, GEEN)).toMatchObject({ volledig: true });
  });

  test('push-gate-by-path/AC-19: deleted paths count for the limit of 500', () => {
    const weg = Array.from({ length: 501 }, (_, i) => `docs/x${String(i)}.md`);

    expect(plan({ changed: weg, existing: [], added: [] }, GEEN)).toMatchObject({ volledig: true });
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
    const leeg = plan(gewijzigd(), GEEN);
    if (leeg.volledig) throw new Error(leeg.reden);

    const niets = vitest(dir, unitArgs(leeg));

    expect(niets, niets.uit).toMatchObject({ status: 0 });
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
 * One clone of the committed state with linked packages and one own module cache for both lessons, with its HEAD now as
 * the basis: a Vitest run with a cold module cache in a clone costs about 10 s more than the next one.
 */
function clone(): { dir: string; basis: string; cache: string } {
  if (lessons === undefined) {
    lessons = path.join(realpathSync(mkdtempSync(path.join(tmpdir(), 'gate-push-clone-'))), 'clone');
    git(REPO, 'clone', '-q', '--shared', REPO, lessons);
    symlinkSync(path.join(REPO, 'node_modules'), path.join(lessons, 'node_modules'));
  }
  const cache = path.join(path.dirname(lessons), 'modules');
  return { dir: lessons, basis: git(lessons, 'rev-parse', 'HEAD'), cache };
}

// Only in the template: the lessons are about its class list and its conversion fixtures.
describe('gate:push catches the two counted lessons on a clone of this repository', () => {
  test('push-gate-by-path/AC-14: a new spec file without a class turns the chosen tests red (lesson #1659)', () => {
    if (!inTemplate(REPO)) return;
    const { dir, basis, cache } = clone();
    write(dir, { 'e2e/files-extra.spec.ts': 'export {};\n' });
    commit(dir);

    const run = vitest(dir, unitArgs(scoped(dir, basis)), cache);

    expect(run.uit).toContain('"classes" gives no class: e2e/files-extra.spec.ts');
    expect(run.status).toBe(1);
  }, 180_000);

  test('push-gate-by-path/AC-15: a changed kept string turns the chosen tests red (lesson #1577)', () => {
    if (!inTemplate(REPO)) return;
    const { dir, basis, cache } = clone();
    // A shell script that no test imports, kept by the small part V, so only that part runs.
    const bestand = path.join(dir, 'scripts/check-image.sh');
    const oud = readFileSync(bestand, 'utf8');
    const kept = 'opstartcontrole: geen verbinding als app_jobs';
    expect(oud).toContain(kept);
    writeFileSync(bestand, oud.replace(kept, 'startup failure: no connection as app_jobs'));
    commit(dir);

    const run = vitest(dir, unitArgs(scoped(dir, basis)), cache);

    expect(run.uit).toContain('kept parsed-dutch entry gone');
    expect(run.status).toBe(1);
  }, 180_000);
});

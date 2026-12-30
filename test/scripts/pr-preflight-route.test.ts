import { readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { run, git, newDir, ROOT, write } from './app-path-table-fixture.ts';

// Spec minimum-route/AC-3: `pnpm pr:preflight [lite|full|ultra [<body-file>]]` in a real temporary repository (cwd),
// as in pr-preflight.test.ts. Without `maintenance` the fixture is an app.
const SCRIPT = path.join(ROOT, 'scripts/kit/pr-preflight.mjs');
const FLOOR = readFileSync(path.join(ROOT, '.kit/floor.json'), 'utf8');
const USAGE = 'pr-preflight: usage: pnpm pr:preflight [lite|full|ultra [<body-file>]]\n';
const OWNER_ULTRA = 'lands: the owner (route ultra)';
const AFTER_ULTRA = 'route ultra: the owner lands it';
const UNKNOWN = 'on route ultra the owner lands it';
const NOTHING = 'lands: nothing to land (no committed changes against origin/main)';
const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function gatesText(app: boolean, merge: string): string {
  const raw: unknown = JSON.parse(readFileSync(path.join(ROOT, '.claude/gates.json'), 'utf8'));
  if (typeof raw !== 'object' || raw === null) throw new Error('gates.json is not an object');
  const rest = Object.fromEntries(Object.entries(raw).filter(([key]) => !['maintenance', 'merge'].includes(key)));
  return JSON.stringify({
    ...rest,
    ...(app ? {} : { maintenance: { repository: 'BramLambertJansen/template' } }),
    merge,
  });
}

function commit(dir: string) {
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '--allow-empty', '-m', 'commit');
}

type Setup = { base?: Record<string, string>; app?: boolean; merge?: string };

/** A repo on branch `werk` with `origin/main` on the base commit. */
function repo({ base = {}, app = true, merge = 'niet-kritiek' }: Setup = {}): string {
  const dir = newDir('pr-preflight-route-', dirs);
  git(dir, 'init', '-q', '-b', 'werk');
  write(dir, { '.claude/gates.json': gatesText(app, merge), '.kit/floor.json': FLOOR, ...base });
  commit(dir);
  git(dir, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  return dir;
}

function update(dir: string, files: Record<string, string>) {
  write(dir, files);
  commit(dir);
}

const preflight = (dir: string, args: string[]) => run(dir, [process.execPath, SCRIPT, ...args]);

/** Exit 0 and exactly these lines on stdout. */
function reports(dir: string, args: string[], lines: string[]) {
  const out = preflight(dir, args);
  expect(out.status, out.stderr).toBe(0);
  expect(out.stdout).toBe(`${lines.join('\n')}\n`);
}

const FREE = { 'src/web/x.tsx': 'export const x = 1;\n', 'docs/x.md': 'text\n' };
const MAIN_SESSION = 'lands: the main session (2 changed files, none for the owner)';

function free(): string {
  const dir = repo();
  update(dir, FREE);
  return dir;
}

/** One owner path next to a deleted test: today's lines end with a hard reason. */
function owned(): string {
  const dir = repo({ base: { 'src/web/x.test.ts': 'export {};\n' } });
  git(dir, 'rm', '-q', 'src/web/x.test.ts');
  update(dir, { 'src/core/x.ts': 'export const core = true;\n' });
  return dir;
}

const OWNED = [
  'lands: the owner (2 of 2 changed files)',
  'owner path: src/core/x.ts',
  'deletes a test (src/web/x.test.ts): the owner lands it',
];

describe('minimum-route/AC-3: the lines per argument', () => {
  test('minimum-route/AC-3: ultra without an owner file: the owner lands on the route', () => {
    reports(free(), ['ultra'], [OWNER_ULTRA]);
  });

  test("minimum-route/AC-3: ultra with owner files: today's lines, then the route line", () => {
    reports(owned(), ['ultra'], [...OWNED, AFTER_ULTRA]);
  });

  test("minimum-route/AC-3: without an argument: today's lines, then what ultra would do", () => {
    reports(free(), [], [MAIN_SESSION, UNKNOWN]);
    reports(owned(), [], [...OWNED, UNKNOWN]);
  });

  test.each(['lite', 'full'])("minimum-route/AC-3: %s gives exactly today's lines", (route) => {
    const dir = free();

    // The same repository answers differently on ultra, so the argument is read.
    reports(dir, ['ultra'], [OWNER_ULTRA]);
    reports(dir, [route], [MAIN_SESSION]);
    reports(owned(), [route], OWNED);
  });

  test.each([[[]], [['lite']], [['full']], [['ultra']]])(
    'minimum-route/AC-3: nothing to land gives no route line (%j)',
    (args) => {
      reports(free(), [], [MAIN_SESSION, UNKNOWN]);
      reports(repo(), args, [NOTHING]);
    },
  );

  test.each([[[]], [['lite']], [['full']], [['ultra']]])(
    'minimum-route/AC-3: mode eigenaar gives no route line (%j)',
    (args) => {
      const dir = repo({ merge: 'eigenaar' });
      update(dir, FREE);

      reports(free(), [], [MAIN_SESSION, UNKNOWN]);
      reports(dir, args, ['lands: the owner (mode)']);
    },
  );

  test.each([
    ['ultra', ['ultra'], AFTER_ULTRA],
    ['no argument', [], UNKNOWN],
  ])('minimum-route/AC-3: the factory growth stays last (%s)', (_name, args, routeLine) => {
    const dir = repo({ app: false, base: { '.kit/starter.json': '{"files":[],"rootFiles":[],"trees":[]}' } });
    update(dir, { 'scripts/new.mjs': 'x'.repeat(10) });

    const out = preflight(dir, args);

    expect(out.status, out.stderr).toBe(0);
    const lines = out.stdout.trimEnd().split('\n');
    const growth = lines.findIndex((line) => line.startsWith('check:budget: '));
    expect(growth).toBeGreaterThan(0);
    expect(lines.slice(0, growth)).toStrictEqual([
      'lands: the owner (1 of 1 changed files)',
      'owner path: scripts/new.mjs',
      routeLine,
    ]);
    expect(lines.slice(growth).every((line) => line.startsWith('check:budget: '))).toBe(true);
  });
});

describe('minimum-route/AC-3: any other argument list', () => {
  test.each([
    [['Ultra']],
    [['quick']],
    [['']],
    [['--route']],
    [['--route', 'ultra']],
    [['ultra', 'ultra']],
    [['lite', 'full']],
    [['src/core/x.ts']],
    [['full', 'src/core/x.ts', 'extra']],
  ])('minimum-route/AC-3: %j is refused with the usage line', (args) => {
    const out = preflight(owned(), args);

    expect({ status: out.status, stdout: out.stdout, stderr: out.stderr }).toStrictEqual({
      status: 1,
      stdout: '',
      stderr: USAGE,
    });
  });
});

import { readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { draai, git, nieuweMap, ROOT, schrijf } from './app-padtabel-fixture';

// Spec minimum-route/AC-3: `pnpm pr:preflight [lite|full|ultra [<body-file>]]` in a real temporary repository (cwd),
// as in pr-preflight.test.ts. Without `onderhoud` the fixture is an app.
const SCRIPT = path.join(ROOT, 'scripts/kit/pr-preflight.mjs');
const VLOER = readFileSync(path.join(ROOT, '.kit/floor.json'), 'utf8');
const USAGE = 'pr-preflight: usage: pnpm pr:preflight [lite|full|ultra [<body-file>]]\n';
const OWNER_ULTRA = 'lands: the owner (route ultra)';
const AFTER_ULTRA = 'route ultra: the owner lands it';
const UNKNOWN = 'on route ultra the owner lands it';
const NIETS = 'lands: nothing to land (no committed changes against origin/main)';
const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function gatesTekst(app: boolean, merge: string): string {
  const ruw: unknown = JSON.parse(readFileSync(path.join(ROOT, '.claude/gates.json'), 'utf8'));
  if (typeof ruw !== 'object' || ruw === null) throw new Error('gates.json is not an object');
  const rest = Object.fromEntries(Object.entries(ruw).filter(([sleutel]) => !['onderhoud', 'merge'].includes(sleutel)));
  return JSON.stringify({
    ...rest,
    ...(app ? {} : { onderhoud: { repository: 'BramLambertJansen/template' } }),
    merge,
  });
}

function commit(dir: string) {
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '--allow-empty', '-m', 'commit');
}

type Setup = { basis?: Record<string, string>; app?: boolean; merge?: string };

/** A repo on branch `werk` with `origin/main` on the base commit. */
function repo({ basis = {}, app = true, merge = 'niet-kritiek' }: Setup = {}): string {
  const dir = nieuweMap('pr-preflight-route-', dirs);
  git(dir, 'init', '-q', '-b', 'werk');
  schrijf(dir, { '.claude/gates.json': gatesTekst(app, merge), '.kit/floor.json': VLOER, ...basis });
  commit(dir);
  git(dir, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  return dir;
}

function wijzig(dir: string, files: Record<string, string>) {
  schrijf(dir, files);
  commit(dir);
}

const preflight = (dir: string, args: string[]) => draai(dir, [process.execPath, SCRIPT, ...args]);

/** Exit 0 and exactly these lines on stdout. */
function meldt(dir: string, args: string[], regels: string[]) {
  const uit = preflight(dir, args);
  expect(uit.status, uit.stderr).toBe(0);
  expect(uit.stdout).toBe(`${regels.join('\n')}\n`);
}

const FREE = { 'src/web/x.tsx': 'export const x = 1;\n', 'docs/x.md': 'text\n' };
const MAIN_SESSION = 'lands: the main session (2 changed files, none for the owner)';

function free(): string {
  const dir = repo();
  wijzig(dir, FREE);
  return dir;
}

/** One owner path next to a deleted test: today's lines end with a hard reason. */
function owned(): string {
  const dir = repo({ basis: { 'src/web/x.test.ts': 'export {};\n' } });
  git(dir, 'rm', '-q', 'src/web/x.test.ts');
  wijzig(dir, { 'src/core/x.ts': 'export const core = true;\n' });
  return dir;
}

const OWNED = [
  'lands: the owner (2 of 2 changed files)',
  'owner path: src/core/x.ts',
  'deletes a test (src/web/x.test.ts): the owner lands it',
];

describe('minimum-route/AC-3: the lines per argument', () => {
  test('minimum-route/AC-3: ultra without an owner file: the owner lands on the route', () => {
    meldt(free(), ['ultra'], [OWNER_ULTRA]);
  });

  test("minimum-route/AC-3: ultra with owner files: today's lines, then the route line", () => {
    meldt(owned(), ['ultra'], [...OWNED, AFTER_ULTRA]);
  });

  test("minimum-route/AC-3: without an argument: today's lines, then what ultra would do", () => {
    meldt(free(), [], [MAIN_SESSION, UNKNOWN]);
    meldt(owned(), [], [...OWNED, UNKNOWN]);
  });

  test.each(['lite', 'full'])("minimum-route/AC-3: %s gives exactly today's lines", (route) => {
    const dir = free();

    // The same repository answers differently on ultra, so the argument is read.
    meldt(dir, ['ultra'], [OWNER_ULTRA]);
    meldt(dir, [route], [MAIN_SESSION]);
    meldt(owned(), [route], OWNED);
  });

  test.each([[[]], [['lite']], [['full']], [['ultra']]])(
    'minimum-route/AC-3: nothing to land gives no route line (%j)',
    (args) => {
      meldt(free(), [], [MAIN_SESSION, UNKNOWN]);
      meldt(repo(), args, [NIETS]);
    },
  );

  test.each([[[]], [['lite']], [['full']], [['ultra']]])(
    'minimum-route/AC-3: mode eigenaar gives no route line (%j)',
    (args) => {
      const dir = repo({ merge: 'eigenaar' });
      wijzig(dir, FREE);

      meldt(free(), [], [MAIN_SESSION, UNKNOWN]);
      meldt(dir, args, ['lands: the owner (mode)']);
    },
  );

  test.each([
    ['ultra', ['ultra'], AFTER_ULTRA],
    ['no argument', [], UNKNOWN],
  ])('minimum-route/AC-3: the factory growth stays last (%s)', (_name, args, routeLine) => {
    const dir = repo({ app: false, basis: { '.kit/starter.json': '{"files":[],"rootFiles":[],"trees":[]}' } });
    wijzig(dir, { 'scripts/new.mjs': 'x'.repeat(10) });

    const uit = preflight(dir, args);

    expect(uit.status, uit.stderr).toBe(0);
    const lines = uit.stdout.trimEnd().split('\n');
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
    const uit = preflight(owned(), args);

    expect({ status: uit.status, stdout: uit.stdout, stderr: uit.stderr }).toStrictEqual({
      status: 1,
      stdout: '',
      stderr: USAGE,
    });
  });
});

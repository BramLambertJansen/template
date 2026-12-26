import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'vitest';
import { GIT_ENV } from '../support/git-env.ts';

// Spec minimum-route/AC-8 and AC-9: `feiten.mjs route` in this repo (writes nothing) and in a real temporary repository
// with a copy of the kit, the path table and the floor list.
const REPO = path.join(import.meta.dirname, '../..');
// git's own exec directory holds `git` and no pnpm.
const GIT_ONLY = spawnSync('git', ['--exec-path'], { encoding: 'utf8' }).stdout.trim();

const NOT_IN_A_PATH =
  'not in a path: check the risk list of R-WORK-04 (auth, rights, RLS, money, concurrency, existing rows, dependency, trust boundary, security, hard recovery); in doubt the higher route';
const WAY_DOWN =
  'way down: only a small text change that alters no rule, decision, right or instruction, or a PR that only moves pins, no major (R-WORK-03); say so in the route line, the reviewer checks it';
const RULE = 'ultra when it changes a rule about roles, review or rights';
const CHECK = 'ultra when it weakens a check';
const AUTH = 'ultra when it changes auth, a right or data isolation, not lite when it changes a contract';
const UNKNOWN = 'unknown path (no row in the path table)';

const dirs: string[] = [];
let template = '';

function git(cwd: string, ...args: string[]): void {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, ...GIT_ENV } });
  if (result.status !== 0) throw new Error(`git ${args.join(' ')}: ${result.stderr}`);
}

function write(repo: string, rel: string, text: string): void {
  mkdirSync(path.dirname(path.join(repo, rel)), { recursive: true });
  writeFileSync(path.join(repo, rel), text);
}

function commit(repo: string, files: Record<string, string>): void {
  for (const [rel, text] of Object.entries(files)) write(repo, rel, text);
  git(repo, 'add', '-A');
  git(repo, 'commit', '-q', '-m', 'chore: fixture');
}

const OLD = 'db/migrations/20260101000000_old.sql';
const NEW = 'db/migrations/20260102000000_new.sql';
const LATER = 'db/migrations/20260103000000_later.sql';

beforeAll(() => {
  template = mkdtempSync(path.join(tmpdir(), 'feiten-route-'));
  for (const rel of ['scripts/kit', 'rails/hooks', '.claude/gates.json', '.kit/floor.json', 'package.json'])
    cpSync(path.join(REPO, rel), path.join(template, rel), { recursive: true });
  git(template, 'init', '-q', '-b', 'main');
  commit(template, { [OLD]: 'select 1;\n', 'somedir/file.txt': 'x\n' });
  git(template, 'checkout', '-q', '-b', 'feat/x');
  commit(template, { [NEW]: 'select 2;\n' });
  // main moves on after the branch point.
  git(template, 'checkout', '-q', 'main');
  commit(template, { [LATER]: 'select 3;\n' });
  git(template, 'update-ref', 'refs/remotes/origin/main', 'main');
  git(template, 'checkout', '-q', 'feat/x');
});

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});
afterAll(() => {
  rmSync(template, { recursive: true, force: true });
});

/** An own copy of the fixture repository, for a test that changes it. */
function ownRepo(): string {
  const repo = mkdtempSync(path.join(tmpdir(), 'feiten-route-own-'));
  dirs.push(repo);
  cpSync(template, repo, { recursive: true });
  return repo;
}

function feiten(cwd: string, ...args: string[]) {
  const result = spawnSync(process.execPath, ['scripts/kit/feiten.mjs', ...args], {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, ...GIT_ENV, PATH: GIT_ONLY, CLAUDECODE: undefined, CLAUDE_CODE_REMOTE: undefined },
  });
  return { code: result.status, stdout: result.stdout, stderr: result.stderr };
}

const lines = (...all: string[]) => `${all.join('\n')}\n`;

describe('minimum-route/AC-8: feiten.mjs route', () => {
  test('minimum-route/AC-8: the example output, verbatim, without pnpm on the PATH', () => {
    const run = feiten(REPO, 'route', 'CLAUDE.md');

    expect(run.stdout).toBe(
      lines(
        'minimum route: full',
        'full: CLAUDE.md: write voorReview (CLAUDE.md)',
        `judge: ${RULE}: CLAUDE.md`,
        NOT_IN_A_PATH,
        WAY_DOWN,
      ),
    );
    expect(run.code).toBe(0);
  });

  test('minimum-route/AC-8: on lite a judge line and "not in a path", no way down', () => {
    const run = feiten(template, 'route', 'src/shared/permissions.ts');

    expect(run.stdout).toBe(lines('minimum route: lite', `judge: ${AUTH}: src/shared/permissions.ts`, NOT_IN_A_PATH));
    expect(run.code).toBe(0);
  });

  test('minimum-route/AC-8: paths in input order, each once', () => {
    const run = feiten(template, 'route', 'scripts/kit/x.mjs', 'CLAUDE.md', 'scripts/kit/x.mjs', 'CLAUDE.md');
    const out = run.stdout.split('\n').filter(Boolean);

    expect(run.code).toBe(0);
    expect(out.filter((line) => line.startsWith('full: '))).toStrictEqual([
      'full: scripts/kit/x.mjs: write voorReview (scripts/**)',
      'full: CLAUDE.md: write voorReview (CLAUDE.md)',
    ]);
    expect(out.filter((line) => line.startsWith('judge: ')).sort()).toStrictEqual(
      [`judge: ${CHECK}: scripts/kit/x.mjs`, `judge: ${RULE}: CLAUDE.md`].sort(),
    );
  });

  test.each([
    ['in the merge base', OLD, 'ultra', 'existing migration (db/migrations/**)'],
    ['only on the branch', NEW, 'full', `new migration (db/migrations/**), ${UNKNOWN}`],
    ['only on origin/main after the branch point', LATER, 'full', `new migration (db/migrations/**), ${UNKNOWN}`],
  ])('minimum-route/AC-8: a migration %s is %s', (...[, file, route, reason]) => {
    const run = feiten(template, 'route', file);
    const expected = [`minimum route: ${route}`, `${route}: ${file}: ${reason}`];

    expect(run.stdout.split('\n').slice(0, 2)).toStrictEqual(expected);
    expect(run.code).toBe(0);
  });

  test('minimum-route/AC-8: when git cannot tell, a migration counts as existing', () => {
    const repo = ownRepo();
    git(repo, 'update-ref', '-d', 'refs/remotes/origin/main');

    const run = feiten(repo, 'route', NEW);

    expect(run.stdout.split('\n')[0]).toBe('minimum route: ultra');
    expect(run.stdout).toContain(`ultra: ${NEW}: existing migration (db/migrations/**)`);
    expect(run.code).toBe(0);
  });

  test('minimum-route/AC-8: a path named like a section is read as a path; routes and pad stay what they were', () => {
    const run = feiten(template, 'route', 'routes', 'phase', 'pad');

    expect(run.stdout.split('\n').slice(0, 4)).toStrictEqual([
      'minimum route: full',
      `full: routes: ${UNKNOWN}`,
      `full: phase: ${UNKNOWN}`,
      `full: pad: ${UNKNOWN}`,
    ]);
    expect(run.code).toBe(0);

    const pad = feiten(REPO, 'pad', 'route');
    expect(pad.stdout).toContain('route: schrijven vrij (standaard), besluit eigenaar (standaard)');
    const routes = spawnSync('node', ['scripts/kit/feiten.mjs', 'routes'], { cwd: REPO, encoding: 'utf8' });
    expect(routes.status).toBe(0);
    expect(routes.stdout).not.toContain('minimum route');
  });
});

/** Only the conclusion on stdout, one cause line on stderr, exit 1. */
function expectFailed(run: { code: number | null; stdout: string; stderr: string }): void {
  expect(run.stdout).toBe('minimum route: ultra\n');
  expect(run.stderr).toMatch(/^feiten route: [^\n]+\n$/);
  expect(run.code).toBe(1);
}

describe('minimum-route/AC-9: never lite on failure', () => {
  test('minimum-route/AC-9: no path', () => {
    expectFailed(feiten(template, 'route'));
  });

  test.each([
    ['empty', ''],
    ['absolute', '/etc/passwd'],
    ['starting with -', '-x'],
    ['a flag', '--all'],
    ['a backslash', 'src\\web\\x.ts'],
    ['a tab', 'src/a\tb.ts'],
    ['a newline', 'src/a\nb.ts'],
    ['a star', 'src/web/*.ts'],
    ['a question mark', 'src/web/x?.ts'],
    ['square brackets', 'src/web/[id].ts'],
    ['braces', 'src/web/{a}.ts'],
    ['an empty segment', 'src//x.ts'],
    ['a . segment', './src/web/x.ts'],
    ['a .. segment', 'src/web/../x.ts'],
    ['a trailing slash', 'nothere/'],
    ['an existing directory', 'somedir'],
  ])('minimum-route/AC-9: a path that is %s, also next to a valid path', (_name, file) => {
    expectFailed(feiten(template, 'route', file));
    expectFailed(feiten(template, 'route', 'src/web/x.tsx', file));
  });

  const OLD_FORM = JSON.stringify({ gates: ['src/**'], voorReview: [], altijdVragen: [] });
  test.each<[string, (repo: string) => void]>([
    [
      'an unreadable path table',
      (repo) => {
        write(repo, '.claude/gates.json', '{ nope');
      },
    ],
    [
      'a missing path table',
      (repo) => {
        rmSync(path.join(repo, '.claude/gates.json'));
      },
    ],
    [
      'a path table in the old form',
      (repo) => {
        write(repo, '.claude/gates.json', OLD_FORM);
      },
    ],
    [
      'an unreadable app file',
      (repo) => {
        write(repo, '.claude/gates.app.json', '{ nope');
      },
    ],
    [
      'a missing floor list',
      (repo) => {
        rmSync(path.join(repo, '.kit/floor.json'));
      },
    ],
    [
      'a floor list that is no JSON',
      (repo) => {
        write(repo, '.kit/floor.json', '{ nope');
      },
    ],
    [
      'a floor list of the wrong shape',
      (repo) => {
        write(repo, '.kit/floor.json', '{"outcomes": []}');
      },
    ],
  ])('minimum-route/AC-9: %s', (_name, breakIt) => {
    const repo = ownRepo();
    breakIt(repo);

    expectFailed(feiten(repo, 'route', 'src/web/x.tsx'));
  });
});
describe('minimum-route/AC-14: the way down for pins', () => {
  test('minimum-route/AC-14: a workflow is ultra and the way down names both cases', () => {
    const run = feiten(REPO, 'route', '.github/workflows/ci.yml');
    const out = run.stdout.split('\n').filter(Boolean);

    expect(out[0]).toBe('minimum route: ultra');
    expect(out.at(-1)).toBe(WAY_DOWN);
    expect(run.code).toBe(0);
  });
});

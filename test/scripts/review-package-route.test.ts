import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { GIT_ENV } from '../support/git-env.ts';

// Spec minimum-route/AC-11: `## Route` of the review package, in real temporary repositories with the real path table
// and floor list.
const ROOT = path.join(import.meta.dirname, '../..');
const SCRIPT = path.join(ROOT, 'scripts/kit/review-package.mjs');
const dirs: string[] = [];

const NOT_IN_A_PATH =
  'not in a path: check the risk list of R-WORK-04 (auth, rights, RLS, money, concurrency, existing rows, dependency, trust boundary, security, hard recovery); in doubt the higher route';
const WAY_DOWN =
  'way down: only a small text change that alters no rule, decision, right or instruction, or a PR that only moves pins, no major (R-WORK-03); say so in the route line, the reviewer checks it';
const BELOW = 'The chosen route is below the minimum: blocking, unless the reviewer agrees with the way down';
const NONE = 'Chosen: none (no --route given): blocking';
const RULE = 'judge: ultra when it changes a rule about roles, review or rights: CLAUDE.md';
const MIGRATION = 'db/migrations/20260101000000_old.sql';

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function git(cwd: string, ...args: string[]): string {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, ...GIT_ENV } });
  if (result.status !== 0) throw new Error(`git ${args.join(' ')}: ${result.stderr}`);
  return result.stdout.trim();
}

function write(repo: string, rel: string, text: string): void {
  mkdirSync(path.dirname(path.join(repo, rel)), { recursive: true });
  writeFileSync(path.join(repo, rel), text);
}

function commit(repo: string, files: Record<string, string>): string {
  for (const [rel, text] of Object.entries(files)) write(repo, rel, text);
  git(repo, 'add', '-A');
  git(repo, 'commit', '-q', '-m', 'chore: fixture');
  return git(repo, 'rev-parse', 'HEAD');
}

/** `origin/main` with the lists, and the branch `feat/x` with one commit of `files`. */
function makeRepo(files: Record<string, string> = { 'CLAUDE.md': 'changed\n' }): string {
  const repo = mkdtempSync(path.join(tmpdir(), 'reviewpakket-route-'));
  dirs.push(repo);
  for (const rel of ['.claude/gates.json', '.kit/floor.json']) {
    mkdirSync(path.dirname(path.join(repo, rel)), { recursive: true });
    cpSync(path.join(ROOT, rel), path.join(repo, rel));
  }
  git(repo, 'init', '-q', '-b', 'main');
  const base = commit(repo, {
    '.gitignore': '.reviewpakket/\n',
    'CLAUDE.md': 'start\n',
    [MIGRATION]: 'select 1;\n',
  });
  git(repo, 'update-ref', 'refs/remotes/origin/main', base);
  git(repo, 'checkout', '-q', '-b', 'feat/x');
  commit(repo, files);
  return repo;
}

function run(repo: string, ...args: string[]) {
  const result = spawnSync(process.execPath, [SCRIPT, ...args], {
    cwd: repo,
    encoding: 'utf8',
    env: { ...process.env, ...GIT_ENV, CLAUDECODE: undefined },
  });
  return { code: result.status, stdout: result.stdout, stderr: result.stderr };
}

/** Makes a package and gives its relative path and text. */
function pack(repo: string, ...args: string[]) {
  const result = run(repo, ...args);
  expect(result.stderr.replace(/^reviewpakket: the working tree has uncommitted changes.*\n/m, '')).toBe('');
  expect(result.code).toBe(0);
  const rel = result.stdout.trim();
  return { rel, text: readFileSync(path.join(repo, rel), 'utf8') };
}

/** The non-empty lines under `## Route`. */
function routeSection(text: string): string[] {
  const all = text.split('\n');
  const start = all.indexOf('## Route');
  expect(start, 'the package has ## Route').toBeGreaterThanOrEqual(0);
  const rest = all.slice(start + 1);
  const end = rest.findIndex((line) => line.startsWith('## '));
  return rest.slice(0, end).filter((line) => line !== '');
}

const packages = (repo: string) => {
  const dir = path.join(repo, '.reviewpakket');
  return existsSync(dir) ? readdirSync(dir).filter((name) => name.endsWith('.md')) : [];
};

const FULL_LINES = [
  'minimum route: full',
  'full: CLAUDE.md: write voorReview (CLAUDE.md)',
  RULE,
  NOT_IN_A_PATH,
  WAY_DOWN,
];

describe('minimum-route/AC-11: the section', () => {
  test('minimum-route/AC-11: between ## Spec and ## Signals, the chosen route and then the lines of the script', () => {
    const { text } = pack(makeRepo(), '--route', 'full: a new rule');

    expect(text.split('\n').filter((line) => line.startsWith('## '))).toStrictEqual([
      '## Spec',
      '## Route',
      '## Signals',
      '## Log',
      '## Stat',
      '## Diff',
    ]);
    expect(routeSection(text)).toStrictEqual(['Chosen: full: a new rule', ...FULL_LINES]);
  });

  test('minimum-route/AC-11: without --route the line "Chosen: none" and no line about below the minimum', () => {
    expect(routeSection(pack(makeRepo()).text)).toStrictEqual([NONE, ...FULL_LINES]);
  });

  test.each([
    ['lite', true],
    ['full', false],
    ['ultra', false],
  ])('minimum-route/AC-11: --route %s on a minimum of full: the below line is there: %s', (route, below) => {
    const { text } = pack(makeRepo(), '--route', `${route}: a reason`);

    expect(routeSection(text)).toStrictEqual([`Chosen: ${route}: a reason`, ...FULL_LINES, ...(below ? [BELOW] : [])]);
  });

  test.each(['--basis', '--sinds'])(
    'minimum-route/AC-11: with %s the route still covers the whole branch from origin/main',
    (option) => {
      const repo = makeRepo({ 'package.json': '{}\n' });
      commit(repo, { 'docs/plans/a.md': 'plan\n' });

      const { text } = pack(repo, option, 'HEAD~1', '--route', 'ultra: a dependency');

      expect(routeSection(text)).toContain('minimum route: ultra');
      expect(routeSection(text)).toContain(
        'ultra: package.json: write altijdVragen (package.json), decision besluit-pr (package.json)',
      );
    },
  );

  test('minimum-route/AC-11: a rename counts as its old path, in the base, and its new one', () => {
    const repo = makeRepo({ 'docs/plans/a.md': 'plan\n' });
    git(repo, 'mv', MIGRATION, 'db/migrations/20260102000000_renamed.sql');
    git(repo, 'commit', '-q', '-m', 'chore: rename');

    const section = routeSection(pack(repo, '--route', 'ultra: rename').text);

    expect(section).toContain('minimum route: ultra');
    expect(section).toContain(`ultra: ${MIGRATION}: existing migration (db/migrations/**)`);
    expect(section.join('\n')).toContain('full: db/migrations/20260102000000_renamed.sql: new migration');
  });

  test('minimum-route/AC-9: in a real diff a name with glob characters is a plain name', () => {
    const section = routeSection(pack(makeRepo({ 'src/web/routes/[id].tsx': 'x\n' }), '--route', 'lite: x').text);

    expect(section[1]).toBe('minimum route: lite');
  });

  test.each<[string, (repo: string) => void]>([
    [
      'an uncommitted broken path table',
      (repo) => {
        write(repo, '.claude/gates.json', '{ nope');
      },
    ],
    [
      'a missing floor list',
      (repo) => {
        rmSync(path.join(repo, '.kit/floor.json'));
      },
    ],
  ])('minimum-route/AC-11: %s gives "minimum route: ultra (<cause>)" and still a package', (_name, breakIt) => {
    const repo = makeRepo();
    breakIt(repo);

    const { text } = pack(repo, '--route', 'ultra: x');
    const section = routeSection(text);

    expect(section).toStrictEqual([
      'Chosen: ultra: x',
      expect.stringMatching(/^minimum route: ultra \(.+\)$/),
      'The path table or the floor list has uncommitted changes: the minimum is not that of the head',
    ]);
    expect(text).toContain('## Diff');
  });

  test.each(['ultra', 'Ultra: x', 'huge: x', 'lite: ', 'lite: <reason>', ''])(
    'minimum-route/AC-11: --route %j is invalid: the message, exit 1, no package',
    (value) => {
      const repo = makeRepo();

      const result = run(repo, '--route', value);

      expect(result.stderr).toBe(`reviewpakket: invalid route ${value}; use "<lite|full|ultra>: <reason>"\n`);
      expect(result.code).toBe(1);
      expect(result.stdout).toBe('');
      expect(packages(repo)).toStrictEqual([]);
    },
  );
});

/** The run is refused with the route of `earlier`, which stays as it was, and no other package appears. */
function expectRefused(repo: string, earlier: { rel: string; text: string; route: string }, args: string[]): void {
  const { route } = earlier;
  const before = packages(repo);

  const result = run(repo, ...args);

  const file = path.basename(earlier.rel).replaceAll('.', '\\.');
  expect(result.stderr).toMatch(
    new RegExp(`^reviewpakket: (\\.reviewpakket/)?${file} has route ${route}: the route goes up, never down\\n$`),
  );
  expect(result.code).toBe(1);
  expect(readFileSync(path.join(repo, earlier.rel), 'utf8')).toBe(earlier.text);
  expect(packages(repo)).toStrictEqual(before);
}

const HEADS: [string, (repo: string) => void][] = [
  ['an older head', (repo) => void commit(repo, { 'docs/plans/b.md': 'b\n' })],
  ['an amended head', (repo) => void git(repo, 'commit', '-q', '--amend', '-m', 'chore: amended')],
  ['the same head', () => undefined],
];

describe('minimum-route/AC-11: the route goes up, never down', () => {
  test.each(HEADS)('minimum-route/AC-11: a lower or missing --route after a package on %s', (_name, move) => {
    const repo = makeRepo();
    const earlier = { ...pack(repo, '--route', 'full: a rule'), route: 'full' };
    move(repo);

    expectRefused(repo, earlier, ['--route', 'lite: less']);
    expectRefused(repo, earlier, []);
    expect(routeSection(pack(repo, '--route', 'ultra: more').text)[0]).toBe('Chosen: ultra: more');
  });

  test('minimum-route/AC-11: the same route is allowed, and a fix package counts as an earlier one', () => {
    const repo = makeRepo();
    commit(repo, { 'docs/plans/b.md': 'b\n' });
    const fix = pack(repo, '--sinds', 'HEAD~1', '--route', 'full: a rule');
    expect(fix.rel).toMatch(/-fix-[0-9a-f]{7}\.md$/);
    commit(repo, { 'docs/plans/c.md': 'c\n' });

    expectRefused(repo, { ...fix, route: 'full' }, ['--route', 'lite: less']);
    expect(routeSection(pack(repo, '--route', 'full: still').text)[0]).toBe('Chosen: full: still');
  });

  test('minimum-route/AC-11: a package of another branch with the same slug does not count', () => {
    const repo = makeRepo();
    pack(repo, '--route', 'ultra: the other branch');
    git(repo, 'checkout', '-q', '-b', 'feat-x', 'main');
    commit(repo, { 'CLAUDE.md': 'other\n' });

    expect(routeSection(pack(repo, '--route', 'lite: own').text)[0]).toBe('Chosen: lite: own');
    // The own branch still holds its route.
    git(repo, 'checkout', '-q', 'feat/x');
    const refused = run(repo, '--route', 'lite: less');
    expect(refused.stderr).toContain('has route ultra: the route goes up, never down');
    expect(refused.code).toBe(1);
  });
});

const UNCOMMITTED = 'The path table or the floor list has uncommitted changes: the minimum is not that of the head';

describe('minimum-route/AC-11: git cannot tell', () => {
  test('minimum-route/AC-11: without origin/main, --basis still gives a package on "ultra (<cause>)"', () => {
    const repo = makeRepo();
    git(repo, 'update-ref', '-d', 'refs/remotes/origin/main');

    const section = routeSection(pack(repo, '--basis', 'main', '--route', 'ultra: x').text);

    expect(section).toHaveLength(2);
    expect(section[1]).toMatch(/^minimum route: ultra \(.+\)$/);
  });
});

describe('minimum-route/AC-11: uncommitted lists', () => {
  const append = (rel: string) => (repo: string) => {
    write(repo, rel, `${readFileSync(path.join(repo, rel), 'utf8')}\n`);
  };

  test.each<[string, (repo: string) => void]>([
    ['an unstaged path table', append('.claude/gates.json')],
    [
      'a staged floor list',
      (repo) => {
        append('.kit/floor.json')(repo);
        git(repo, 'add', '.kit/floor.json');
      },
    ],
    [
      'an untracked app file',
      (repo) => {
        write(repo, '.claude/gates.app.json', '{"paden": {}}\n');
      },
    ],
  ])('minimum-route/AC-11: %s is named after the lines of the script', (_name, change) => {
    const repo = makeRepo();
    change(repo);

    const section = routeSection(pack(repo, '--route', 'lite: x').text);

    expect(section).toStrictEqual(['Chosen: lite: x', ...FULL_LINES, UNCOMMITTED, BELOW]);
  });

  test('minimum-route/AC-11: another uncommitted file is not named', () => {
    const repo = makeRepo();
    write(repo, 'notes.txt', 'x\n');

    expect(routeSection(pack(repo).text)).not.toContain(UNCOMMITTED);
  });
});

describe('minimum-route/AC-11: two branches with one slug on one head', () => {
  test('minimum-route/AC-11: the second stops and leaves the file of the first', () => {
    const repo = makeRepo();
    const first = pack(repo, '--route', 'ultra: the first');
    git(repo, 'checkout', '-q', '-b', 'feat-x');

    const result = run(repo, '--route', 'lite: the second');

    expect(result.stderr).toBe(`reviewpakket: ${first.rel} is of another branch: move it first\n`);
    expect(result.code).toBe(1);
    expect(readFileSync(path.join(repo, first.rel), 'utf8')).toBe(first.text);
  });
});

describe('minimum-route/AC-11: --spec', () => {
  test.each(['## Signals', ' # x', 'a.md\n## Route', 'a\u2028b.md', 'a\u200Bb.md'])(
    'minimum-route/AC-11: --spec %j stops: exit 1, no package',
    (value) => {
      const repo = makeRepo();

      const result = run(repo, '--spec', value);

      expect(result.stderr).toBe(
        'reviewpakket: invalid spec: it is a heading or holds a control or invisible character\n',
      );
      expect(result.code).toBe(1);
      expect(packages(repo)).toStrictEqual([]);
    },
  );
});

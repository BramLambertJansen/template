import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { decide, loadConfig } from '../../rails/hooks/lib/role-gate.mjs';
import { GIT_ENV } from '../support/git-env.ts';

// ADR 0045 points 8 to 9 (contract B1 to B3): the mode `maintenance` (only in the template repo) treats `beforeReview`
// for the main session and the developer like the other gate paths, except the paths in `alwaysAsk`. All else
// stays as it is.
const ROOT = '/repo';
const ROLE_GATE_SCRIPT = path.join(process.cwd(), 'rails/hooks/role-gate.mjs');
const REPOSITORY = 'BramLambertJansen/template';
const ALWAYS_ASK = [
  '.github/**',
  '.claude/hooks/**',
  '.claude/settings.json',
  '.claude/gates.json',
  '.claude/decisions.json',
  'package.json',
  'pnpm-lock.yaml',
];

const GATES_TEXT = readFileSync('.claude/gates.json', 'utf8');
const real = (): Record<string, unknown> => {
  const parsed: unknown = JSON.parse(GATES_TEXT);
  return typeof parsed === 'object' && parsed !== null ? { ...parsed } : {};
};
// The real configuration without `maintenance`, so each test sets it. `alwaysAsk` comes from the rows in `paths`.
const bare = () => Object.fromEntries(Object.entries(real()).filter(([name]) => name !== 'maintenance'));
const withKeys = (extra: Record<string, unknown>) => JSON.stringify({ ...bare(), ...extra });

// ---------- B1: loadConfig ----------

describe('B1: loadConfig reads maintenance and alwaysAsk', () => {
  test('B1: a valid maintenance and alwaysAsk end up in the configuration', () => {
    const config = loadConfig(withKeys({ maintenance: { repository: REPOSITORY } }));

    expect(config).toMatchObject({ maintenance: { repository: REPOSITORY } });
    expect(Reflect.get(config, 'alwaysAsk')).toEqual(expect.arrayContaining(ALWAYS_ASK));
  });

  test('B1: the key is optional: without it loadConfig gives no error and no maintenance', () => {
    expect(Reflect.get(loadConfig(JSON.stringify(bare())), 'maintenance')).toBeUndefined();
  });

  test.each([
    { name: 'a string', maintenance: 'BramLambertJansen/template' },
    { name: 'a list', maintenance: [REPOSITORY] },
    { name: 'null', maintenance: null },
    { name: 'a number', maintenance: 1 },
    { name: 'repository not a string', maintenance: { repository: 1 } },
    { name: 'repository missing', maintenance: {} },
    { name: 'extra keys', maintenance: { repository: REPOSITORY, extra: true } },
  ])('B1: maintenance as $name: loadConfig throws', ({ maintenance }) => {
    expect(() => loadConfig(withKeys({ maintenance }))).toThrow(/maintenance/);
  });

  test.each([
    { name: 'a string', alwaysAsk: '.github/**' },
    { name: 'a list with a number', alwaysAsk: ['.github/**', 1] },
    { name: 'an object', alwaysAsk: { path: '.github/**' } },
    { name: 'null', alwaysAsk: null },
  ])('B1: alwaysAsk as $name: loadConfig throws', ({ alwaysAsk }) => {
    expect(() => loadConfig(withKeys({ alwaysAsk }))).toThrow(/alwaysAsk/);
  });
});

// ---------- B3: decide() ----------

const FILES: Record<string, string> = {
  'docs/framework.md': '# Framework\n',
  'package.json': JSON.stringify({ name: 'x', scripts: { lint: 'eslint .' }, dependencies: { a: '1' } }, null, 2),
  'db/migrations/20261009000000_baseline.sql': 'create table a();',
  'src/api/routes/a.test.ts': "test('a', () => {});\ntest('b', () => {});\n",
  'test/rails/fixtures/secdef/good.sql': 'create function f() returns void;\n',
};

const conWithAlways = loadConfig(withKeys({ maintenance: { repository: REPOSITORY } }));

type Mode = boolean | undefined;
const base = {
  root: ROOT,
  cwd: ROOT,
  read: (rel: string) => FILES[rel] ?? null,
  committed: (rel: string) => rel in FILES,
  isDir: () => false,
  branch: 'feat/x',
};
// A variable, not a literal: Ctx knows `maintenance` only after the build, and a literal would give a type error.
const ctxFor = (config: typeof conWithAlways, maintenance: Mode) => ({
  ...base,
  config,
  ...(maintenance === undefined ? {} : { maintenance }),
});

function run(payload: unknown, maintenance: Mode, config = conWithAlways) {
  const ctx = ctxFor(config, maintenance);
  return decide(payload, ctx);
}

type Verdict = 'allow' | 'ask' | 'deny' | 'context';
function verdict(payload: unknown, maintenance: Mode, config = conWithAlways): Verdict {
  const decision = run(payload, maintenance, config);
  if (decision.deny.length > 0) return 'deny';
  if (decision.ask.length > 0) return 'ask';
  return decision.context.length > 0 ? 'context' : 'allow';
}

const as = (agent: string | undefined) => (agent === undefined ? {} : { agent_type: agent });
const bash = (command: string, agent?: string) => ({ tool_name: 'Bash', tool_input: { command }, ...as(agent) });
const write = (file: string, content: string, agent?: string) => ({
  tool_name: 'Write',
  tool_input: { file_path: `${ROOT}/${file}`, content },
  ...as(agent),
});
const edit = (file: string, [from, to]: [string, string], agent?: string) => ({
  tool_name: 'Edit',
  tool_input: { file_path: `${ROOT}/${file}`, old_string: from, new_string: to },
  ...as(agent),
});

const IN_BEFORE_REVIEW_NOT_ALWAYS = [
  'scripts/kit/x.mjs',
  'rails/hooks/lib/x.mjs',
  'docs/framework.md',
  '.claude/agents/x.md',
];
const ALWAYS = [
  '.claude/hooks/role-gate.mjs',
  '.claude/hooks/lib/x.mjs',
  '.claude/gates.json',
  '.claude/settings.json',
  '.claude/decisions.json',
  '.github/workflows/x.yml',
  'pnpm-lock.yaml',
];
const ROLES = [undefined, 'developer'] as const;

describe('B3: maintenance on, beforeReview outside alwaysAsk: no ask and no deny, but a notice', () => {
  test.each(IN_BEFORE_REVIEW_NOT_ALWAYS.flatMap((file) => ROLES.map((agent) => [file, agent] as const)))(
    'B3: Write %s (%s)',
    (file, agent) => {
      const decision = run(write(file, 'x', agent), true);

      expect([decision.deny, decision.ask]).toStrictEqual([[], []]);
      expect(decision.context.join('\n')).toMatch(/maintenance/i);
    },
  );

  test.each(ROLES)('B3: Edit on an existing file (docs/framework.md, %s)', (agent) => {
    const decision = run(edit('docs/framework.md', ['# Framework', '# Outline'], agent), true);

    expect([decision.deny, decision.ask]).toStrictEqual([[], []]);
    expect(decision.context.join('\n')).toMatch(/maintenance/i);
  });
});

describe('B3: maintenance on, path in alwaysAsk: as now (main session ask, developer deny)', () => {
  test.each(ALWAYS)('B3: %s', (file) => {
    expect([verdict(write(file, 'x'), true), verdict(write(file, 'x', 'developer'), true)]).toStrictEqual([
      'ask',
      'deny',
    ]);
  });

  test('B3: package.json: a change to scripts stays a gate (jsonGates), also in maintenance', () => {
    const payload = (agent?: string) => edit('package.json', ['"lint": "eslint ."', '"lint": "true"'], agent);

    expect([verdict(payload(), true), verdict(payload('developer'), true)]).toStrictEqual(['ask', 'deny']);
  });

  test('B3: package.json: a change to a dependency stays allowed as now (jsonGates handles it)', () => {
    const payload = edit('package.json', ['"a": "1"', '"a": "2"']);

    expect(verdict(payload, true)).toBe(verdict(payload, false));
  });
});

describe('B3: the mode is off: every beforeReview gate stays as now', () => {
  test.each([false, undefined] as const)(
    'B3: maintenance %s: beforeReview path outside alwaysAsk is ask/deny, also with alwaysAsk',
    (mode) => {
      for (const file of [...IN_BEFORE_REVIEW_NOT_ALWAYS, ...ALWAYS])
        expect(
          [verdict(write(file, 'x'), mode), verdict(write(file, 'x', 'developer'), mode)],
          `${file} (mode ${String(mode)})`,
        ).toStrictEqual(['ask', 'deny']);
    },
  );

  test.each([false, undefined] as const)('B3: maintenance %s: no notice about maintenance', (mode) => {
    const decision = run(write('docs/framework.md', 'x'), mode);

    expect(decision.context.join('\n')).not.toMatch(/maintenance/i);
  });
});

describe('B3: unchanged, also in maintenance', () => {
  test.each(['unknown', 'something-else'])(
    'B3: an unknown subagent (%s) gets deny on a beforeReview path outside alwaysAsk',
    (agent) => {
      expect(verdict(write('scripts/kit/x.mjs', 'x', agent), true)).toBe('deny');
    },
  );

  test.each([
    { agent: 'tester', file: 'scripts/kit/x.mjs', expected: 'deny' },
    { agent: 'tester', file: 'docs/framework.md', expected: 'deny' },
    { agent: 'tester', file: 'src/api/routes/b.test.ts', expected: 'allow' },
    { agent: 'reviewer', file: 'scripts/kit/x.mjs', expected: 'deny' },
    { agent: 'reviewer', file: 'docs/framework.md', expected: 'deny' },
    { agent: 'architect', file: 'docs/framework.md', expected: 'deny' },
    { agent: 'architect', file: 'rails/hooks/lib/x.mjs', expected: 'deny' },
    { agent: 'architect', file: 'docs/adr/0099-x.md', expected: 'allow' },
    // CHANGED (shared-agents/AC-14): no agent has the role docs any more; an unknown subagent only reads, so its
    // docs paths went from allow to deny.
    { agent: 'general-purpose', file: 'scripts/kit/x.mjs', expected: 'deny' },
    { agent: 'general-purpose', file: 'docs/framework.md', expected: 'deny' },
    { agent: 'general-purpose', file: 'docs/operations/x.md', expected: 'deny' },
  ])('B3: $agent writes $file: $expected (write access)', ({ agent, file, expected }) => {
    expect(verdict(write(file, 'x', agent), true)).toBe(expected);
  });

  test.each([
    { name: 'change a committed migration', payload: edit('db/migrations/20261009000000_baseline.sql', ['a', 'b']) },
    { name: 'write a generated file', payload: write('src/api/db/schema.ts', 'x') },
  ])('B3: $name: deny for main session and developer', ({ payload }) => {
    expect([verdict(payload, true), verdict({ ...payload, agent_type: 'developer' }, true)]).toStrictEqual([
      'deny',
      'deny',
    ]);
  });

  test.each([
    { name: 'delete an existing test', payload: bash('rm src/api/routes/a.test.ts') },
    { name: 'remove test cases', payload: write('src/api/routes/a.test.ts', "test('a', () => {});\n") },
    { name: 'change a fixture', payload: edit('test/rails/fixtures/secdef/good.sql', ['void', 'int']) },
  ])('B3: $name: main session asks, developer refuses', ({ payload }) => {
    expect([verdict(payload, true), verdict({ ...payload, agent_type: 'developer' }, true)]).toStrictEqual([
      'ask',
      'deny',
    ]);
  });

  test.each([
    'git push origin main',
    'git push origin HEAD:main',
    'git push --force origin feat/x',
    'git commit --no-verify -m x',
    'gh pr merge 12',
    'gh pr edit 12 --add-label gate-wijziging',
  ])('B3: Bash %s: deny for main session and developer (rolhek ghForbidden and git rules)', (command) => {
    expect([verdict(bash(command), true), verdict(bash(command, 'developer'), true)]).toStrictEqual(['deny', 'deny']);
  });
});

// ---------- B2: the role gate script sets maintenance only with a trusted key and a matching origin ----------

const dirs: string[] = [];

function tmp(prefix: string): string {
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), prefix)));
  dirs.push(dir);
  return dir;
}

function git(cwd: string, ...args: string[]): string {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, ...GIT_ENV } });
  if (result.status !== 0) throw new Error(`git ${args.join(' ')}: ${result.stderr}`);
  return result.stdout.trim();
}

function write2(dir: string, rel: string, content: string) {
  mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
  writeFileSync(path.join(dir, rel), content);
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const GATES = (extra: Record<string, unknown>) => JSON.stringify({ ...bare(), ...extra }, null, 2);
const WITH_MAINTENANCE = GATES({ maintenance: { repository: REPOSITORY } });
const WITHOUT_MAINTENANCE = GATES({});

interface Setup {
  /** gates.json on origin/main (the first commit) */
  origin: string;
  /** the url of remote origin after pushing to the local bare repo */
  url: string;
  /** gates.json of the anchor (a second commit); without it: no anchor */
  anchor?: string;
  /** gates.json in the worktree, uncommitted */
  work?: string;
}

/** Repo with a local bare remote; the url the role gate sees is set afterwards, so no network is needed. */
function scriptRepo(setup: Setup) {
  const dir = tmp('maintenance-repo-');
  git(dir, 'init', '-q', '-b', 'main');
  write2(dir, '.claude/gates.json', setup.origin);
  write2(dir, 'README.md', 'x\n');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'origin');
  const bare = tmp('maintenance-bare-');
  git(bare, 'init', '-q', '--bare', '-b', 'main');
  git(dir, 'remote', 'add', 'origin', bare);
  git(dir, 'push', '-q', 'origin', 'main');
  git(dir, 'fetch', '-q', 'origin');
  git(dir, 'remote', 'set-url', 'origin', setup.url);
  git(dir, 'switch', '-q', '-c', 'feat/x');
  if (setup.anchor !== undefined) {
    write2(dir, '.claude/gates.json', setup.anchor);
    git(dir, 'commit', '-q', '--allow-empty', '-am', 'anchor');
  }
  const anchor = git(dir, 'rev-parse', 'HEAD');
  if (setup.work !== undefined) write2(dir, '.claude/gates.json', setup.work);
  return { dir, anchor };
}

function runRoleGate(dir: string, file: string, anchorSha?: string) {
  const payload = { tool_name: 'Write', tool_input: { file_path: `${dir}/${file}`, content: 'x\n' }, cwd: dir };
  const env: Record<string, string | undefined> = { ...process.env, ...GIT_ENV, CLAUDE_PROJECT_DIR: dir };
  delete env['RAILS_ANCHOR'];
  if (anchorSha !== undefined) env['RAILS_ANCHOR'] = anchorSha;
  const result = spawnSync('node', [ROLE_GATE_SCRIPT], { input: JSON.stringify(payload), encoding: 'utf8', env });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

type Outcome = 'maintenance' | 'ask' | 'other';
/** The script on a beforeReview path outside alwaysAsk: maintenance gives a notice, otherwise the main session asks. */
function outcome(result: ReturnType<typeof runRoleGate>): Outcome {
  if (result.status !== 0) return 'other';
  if (result.stdout.includes('"permissionDecision":"ask"')) return 'ask';
  return /maintenance/i.test(result.stdout) ? 'maintenance' : 'other';
}

const FREE_PATH = 'scripts/kit/x.mjs';
const HTTPS = `https://github.com/${REPOSITORY}.git`;

describe('B2: the script turns maintenance on with a trusted key and a matching origin', () => {
  test.each([
    { name: 'https-url', url: HTTPS },
    { name: 'https-url without .git', url: `https://github.com/${REPOSITORY}` },
    { name: 'ssh-url (scp form)', url: `git@github.com:${REPOSITORY}.git` },
    { name: 'ssh-url (ssh://)', url: `ssh://git@github.com/${REPOSITORY}.git` },
    { name: 'different case', url: `https://github.com/${REPOSITORY.toUpperCase()}.git` },
    { name: 'lower case', url: `https://github.com/${REPOSITORY.toLowerCase()}.git` },
  ])(
    'B2: on with a matching repository ($name): beforeReview path outside alwaysAsk gives a notice, no ask',
    ({ url }) => {
      const { dir } = scriptRepo({ origin: WITH_MAINTENANCE, url });

      expect(outcome(runRoleGate(dir, FREE_PATH))).toBe('maintenance');
    },
  );

  test('B2: on: a path in alwaysAsk stays an ask', () => {
    const { dir } = scriptRepo({ origin: WITH_MAINTENANCE, url: HTTPS });

    expect(outcome(runRoleGate(dir, '.github/workflows/x.yml'))).toBe('ask');
  });

  test('B2: on in the config of origin/main and case-insensitive against the key (key with different case)', () => {
    const origin = GATES({ maintenance: { repository: REPOSITORY.toLowerCase() } });
    const { dir } = scriptRepo({ origin, url: HTTPS });

    expect(outcome(runRoleGate(dir, FREE_PATH))).toBe('maintenance');
  });

  test('B2: off with another origin (an app from the template)', () => {
    const { dir } = scriptRepo({ origin: WITH_MAINTENANCE, url: 'https://github.com/acme/app.git' });

    expect(outcome(runRoleGate(dir, FREE_PATH))).toBe('ask');
  });

  test('B2: off when the key is only in the worktree gates.json (origin/main does not have it)', () => {
    const { dir } = scriptRepo({ origin: WITHOUT_MAINTENANCE, url: HTTPS, work: WITH_MAINTENANCE });

    expect(outcome(runRoleGate(dir, FREE_PATH))).toBe('ask');
  });

  test('B2: off without a key', () => {
    const { dir } = scriptRepo({ origin: WITHOUT_MAINTENANCE, url: HTTPS });

    expect(outcome(runRoleGate(dir, FREE_PATH))).toBe('ask');
  });

  test('B2: on stays on when the worktree gates.json removes the key (the worktree does not count)', () => {
    const { dir } = scriptRepo({ origin: WITH_MAINTENANCE, url: HTTPS, work: WITHOUT_MAINTENANCE });

    expect(outcome(runRoleGate(dir, FREE_PATH))).toBe('maintenance');
  });
});

describe('B2: with RAILS_ANCHOR the key comes from the anchor, not from origin/main or the worktree', () => {
  test('B2: key in the anchor, not in origin/main or worktree: on', () => {
    const { dir, anchor } = scriptRepo({
      origin: WITHOUT_MAINTENANCE,
      url: HTTPS,
      anchor: WITH_MAINTENANCE,
      work: WITHOUT_MAINTENANCE,
    });

    expect(outcome(runRoleGate(dir, FREE_PATH, anchor))).toBe('maintenance');
  });

  test('B2: key in origin/main and worktree, not in the anchor: off', () => {
    const { dir, anchor } = scriptRepo({
      origin: WITH_MAINTENANCE,
      url: HTTPS,
      anchor: WITHOUT_MAINTENANCE,
      work: WITH_MAINTENANCE,
    });

    expect(outcome(runRoleGate(dir, FREE_PATH, anchor))).toBe('ask');
  });

  test('B2: key in the anchor but another origin (an app): off', () => {
    const { dir, anchor } = scriptRepo({
      origin: WITH_MAINTENANCE,
      url: 'https://github.com/acme/app.git',
      anchor: WITH_MAINTENANCE,
    });

    expect(outcome(runRoleGate(dir, FREE_PATH, anchor))).toBe('ask');
  });

  test('B2: with an anchor a path in alwaysAsk stays an ask', () => {
    const { dir, anchor } = scriptRepo({ origin: WITHOUT_MAINTENANCE, url: HTTPS, anchor: WITH_MAINTENANCE });

    expect(outcome(runRoleGate(dir, '.claude/hooks/role-gate.mjs', anchor))).toBe('ask');
  });
});

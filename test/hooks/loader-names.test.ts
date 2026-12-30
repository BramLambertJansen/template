// english-conversion-names, AC-14, AC-15 and AC-22 to AC-26: the loader `.claude/hooks/loader.mjs` with the five new hook
// names. Every case goes through the new stub and through the old one, which asks the loader for the new hook (rule 5,
// point 2). The loader and the stubs are those of the worktree; the hooks on main of the temporary repository are small
// scripts that say which of them ran, so no rule of a real hook is involved.
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { z } from 'zod';
import { expectAbsent } from '../support/absence.ts';
import { GIT_ENV } from '../support/git-env.ts';

const ROOT = path.join(import.meta.dirname, '../..');
const HOOKS = [
  { old: 'rolhek', next: 'role-gate', closed: true },
  { old: 'werkstraat', next: 'workflow', closed: true },
  { old: 'melding', next: 'notification', closed: false },
  { old: 'meting', next: 'metrics', closed: false },
  { old: 'statusregel', next: 'status-line', closed: false },
] as const;
type Hook = (typeof HOOKS)[number]['next'];
/** Both stubs of a hook, under the names that a settings file or a running session can use. */
const stubsOf = (hook: Hook) => [HOOKS.find(({ next }) => next === hook)?.old ?? '', hook];
const EVERY_STUB = HOOKS.flatMap(({ old, next }) => [old, next]);
const PLANTED = /^commondir\.planted-\d+$/;
const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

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

function write(dir: string, file: string, content: string): void {
  mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
  writeFileSync(path.join(dir, file), content);
}

/** A hook on main: says who it is and what it got; `STUB_END` chooses how it ends. */
const hookScript = (name: string, version: string) => `import { readFileSync } from 'node:fs';
const input = readFileSync(0, 'utf8');
const end = process.env.STUB_END ?? '0';
if (end === 'throw') throw new Error('broken while loading');
if (end === 'signal') process.kill(process.pid, 'SIGKILL');
if (end !== 'silent') process.stdout.write(JSON.stringify({ hook: '${name}', version: '${version}',
  args: process.argv.slice(2), input, anchor: process.env.RAILS_ANCHOR ?? null,
  dutchAnchor: process.env.RAILS_ANKER ?? null }) + '\\n');
process.exitCode = end === 'silent' ? 1 : Number(end);
`;

/** main of PR 1: the code under the new names, and behind the old names a door (here it says that it is one). */
function putHooks(dir: string, names: 'old only' | 'both', version: string): void {
  for (const { old, next } of HOOKS) {
    write(dir, `rails/hooks/${old}.mjs`, hookScript(`old entry ${old}`, version));
    if (names === 'both') write(dir, `rails/hooks/${next}.mjs`, hookScript(next, version));
  }
}

interface Repo {
  root: string;
  bare: string;
  cache: string;
}

/** A checkout on a branch with the loader and every stub, its main on a bare remote and recorded as the anchor. */
function makeRepo(names: 'old only' | 'both' = 'both'): Repo {
  const root = tmp('loader-repo-');
  git(root, 'init', '-q', '-b', 'main');
  putHooks(root, names, 'v1');
  write(root, '.gitignore', '.claude/\n');
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', 'hooks v1');
  const bare = tmp('loader-bare-');
  git(bare, 'init', '-q', '--bare', '-b', 'main');
  git(root, 'remote', 'add', 'origin', bare);
  git(root, 'push', '-q', 'origin', 'main');
  git(root, 'switch', '-q', '-c', 'feat/x');
  mkdirSync(path.join(root, '.claude/hooks'), { recursive: true });
  for (const name of ['loader', ...EVERY_STUB])
    copyFileSync(path.join(ROOT, '.claude/hooks', `${name}.mjs`), path.join(root, '.claude/hooks', `${name}.mjs`));
  const repo = { root, bare, cache: path.join(root, '.claude/hooks/.cache') };
  write(root, '.claude/hooks/.cache/main', git(root, 'rev-parse', 'HEAD'));
  return repo;
}

/** A new main on the remote, pushed from another clone: its objects are not in the checkout until a fetch. */
function advance(repo: Repo, version: string): string {
  const other = tmp('loader-other-');
  git(other, 'clone', '-q', repo.bare, '.');
  putHooks(other, 'both', version);
  git(other, 'add', '-A');
  git(other, 'commit', '-q', '-m', `hooks ${version}`);
  git(other, 'push', '-q', 'origin', 'HEAD:main');
  return git(other, 'rev-parse', 'HEAD');
}

const offline = (repo: Repo) => git(repo.root, 'remote', 'set-url', 'origin', path.join(repo.root, 'no-such-remote'));
const anchor = (repo: Repo) => readFileSync(path.join(repo.cache, 'main'), 'utf8').trim();

interface Call {
  args?: readonly string[];
  env?: Record<string, string>;
  /** The `git` in front does nothing else than record. */
  fake?: boolean;
}

interface Ran {
  status: number | null;
  stdout: string;
  stderr: string;
  /** Every git call of the run, one line each. */
  git: string;
}

const realGit = () =>
  (process.env['PATH'] ?? '')
    .split(path.delimiter)
    .map((dir) => path.join(dir, 'git'))
    .find((candidate) => existsSync(candidate)) ?? '/usr/bin/git';

/** Runs a stub with a `git` in front of PATH that records each call; `fake` also does nothing else. */
function run(repo: Repo, stub: string, call: Call = {}): Ran {
  const bin = tmp('loader-bin-');
  const log = path.join(bin, 'git.log');
  const then = call.fake === true ? 'exit 0' : `exec ${realGit()} "$@"`;
  writeFileSync(path.join(bin, 'git'), `#!/bin/sh\necho "$@" >> "${log}"\n${then}\n`);
  chmodSync(path.join(bin, 'git'), 0o755);
  const unset = ['CLAUDE_CODE_REMOTE', 'RAILS_ANKER', 'RAILS_ANCHOR', 'STUB_END'];
  const inherited = Object.entries({ ...process.env, ...GIT_ENV }).filter(([name]) => !unset.includes(name));
  const result = spawnSync(
    process.execPath,
    [path.join(repo.root, '.claude/hooks', `${stub}.mjs`), ...(call.args ?? [])],
    {
      cwd: repo.root,
      input: 'payload',
      encoding: 'utf8',
      timeout: 30_000,
      env: {
        ...Object.fromEntries(inherited),
        PATH: `${bin}${path.delimiter}${process.env['PATH'] ?? ''}`,
        ...call.env,
      },
    },
  );
  const calls = existsSync(log) ? readFileSync(log, 'utf8') : '';
  return { status: result.status, stdout: result.stdout, stderr: result.stderr, git: calls };
}

const SAID = z.object({
  hook: z.string(),
  version: z.string(),
  args: z.array(z.string()),
  input: z.string(),
  anchor: z.string().nullable(),
  dutchAnchor: z.string().nullable(),
});
const said = (ran: Ran) => SAID.parse(JSON.parse(ran.stdout));
const NETWORK = /\b(?:ls-remote|fetch)\b/;
const noNetwork = (ran: Ran) => {
  expectAbsent(ran.git, NETWORK, {
    recognizes: ['ls-remote origin', 'fetch --quiet origin main'],
    allows: ['rev-parse HEAD'],
  });
};

/** The refusal line of the loader, with the new hook name in it. */
const noAnchor = (hook: Hook) =>
  `hook ${hook} (ADR 0045): no valid anchor with rails/hooks/${hook}.mjs; a new session with network records it`;

describe('english-conversion-names/AC-14: an anchor without the new hook names', () => {
  test.each(stubsOf('role-gate'))(
    'english-conversion-names/AC-14: %s refuses the role gate, without the network and without the old entry',
    (stub) => {
      const repo = makeRepo('old only');
      const before = anchor(repo);
      advance(repo, 'v2');

      const ran = run(repo, stub);

      expect([ran.status, ran.stdout]).toStrictEqual([2, '']);
      expect(ran.stderr).toBe(`${noAnchor('role-gate')}; the hook fails closed\n`);
      noNetwork(ran);
      expect(anchor(repo)).toBe(before);
    },
  );

  test.each(stubsOf('status-line'))(
    'english-conversion-names/AC-14: %s prints nothing on stdout and exits 0, without the network',
    (stub) => {
      const repo = makeRepo('old only');
      advance(repo, 'v2');

      const ran = run(repo, stub);

      expect([ran.status, ran.stdout]).toStrictEqual([0, '']);
      noNetwork(ran);
    },
  );

  test.each([...stubsOf('role-gate'), ...stubsOf('status-line')])(
    'english-conversion-names/AC-14: with an anchor that has the new names %s runs its hook',
    (stub) => {
      const repo = makeRepo();

      const ran = run(repo, stub);

      expect(ran.status, ran.stderr).toBe(0);
      expect(said(ran).hook).toBe(HOOKS.find(({ old, next }) => old === stub || next === stub)?.next);
      noNetwork(ran);
    },
  );
});

const GATE_EVENTS = ['post-edit', 'stop', 'subagent-stop'];
const workflowRows = (events: readonly string[]) =>
  stubsOf('workflow').flatMap((stub) => events.map((event) => ({ stub, event })));

describe('english-conversion-names/AC-15: the remote main has the new names and the anchor has not', () => {
  test.each(workflowRows(GATE_EVENTS))(
    'english-conversion-names/AC-15: $stub $event fetches the new anchor first and then runs',
    ({ stub, event }) => {
      const repo = makeRepo('old only');
      const fresh = advance(repo, 'v2');

      const ran = run(repo, stub, { args: [event] });

      expect(ran.status, ran.stderr).toBe(0);
      expect(said(ran)).toMatchObject({ hook: 'workflow', version: 'v2', args: [event], anchor: fresh });
      expect(anchor(repo)).toBe(fresh);
    },
  );

  test.each(workflowRows(GATE_EVENTS))(
    'english-conversion-names/AC-15: $stub $event without a network is refused',
    ({ stub, event }) => {
      const repo = makeRepo('old only');
      offline(repo);

      const ran = run(repo, stub, { args: [event] });

      expect([ran.status, ran.stdout]).toStrictEqual([2, '']);
      expect(ran.stderr).toBe(`${noAnchor('workflow')}; the hook fails closed\n`);
    },
  );
});

const GATES: readonly { hook: Hook; args: string[] }[] = [
  { hook: 'role-gate', args: [] },
  ...GATE_EVENTS.map((event) => ({ hook: 'workflow' as const, args: [event] })),
];
const gateRows = GATES.flatMap(({ hook, args }) => stubsOf(hook).map((stub) => ({ stub, hook, args })));

describe('english-conversion-names/AC-22: a gate that ends with another code than 0 or 2', () => {
  test.each(gateRows.flatMap((row) => ['1', '3', 'throw', 'signal'].map((end) => ({ ...row, end }))))(
    'english-conversion-names/AC-22: $stub $args ending with $end exits 2',
    ({ stub, hook, args, end }) => {
      const ran = run(makeRepo(), stub, { args, env: { STUB_END: end } });

      expect(ran.status).toBe(2);
      expect(ran.stderr).toContain(`hook ${hook} (ADR 0045): rails/hooks/${hook}.mjs`);
      expect(ran.stderr).toContain('the hook fails closed');
    },
  );

  test.each(gateRows.flatMap((row) => ['0', '2'].map((end) => ({ ...row, end }))))(
    'english-conversion-names/AC-22: $stub $args keeps exit $end and the output',
    ({ stub, hook, args, end }) => {
      const ran = run(makeRepo(), stub, { args, env: { STUB_END: end } });

      expect(ran.status, ran.stderr).toBe(Number(end));
      expect(said(ran).hook).toBe(hook);
    },
  );

  test.each([
    ...stubsOf('workflow').map((stub) => ({ stub, args: ['session-start'] })),
    ...stubsOf('metrics').map((stub) => ({ stub, args: [] })),
    ...stubsOf('notification').map((stub) => ({ stub, args: [] })),
  ])('english-conversion-names/AC-22: $stub $args is no gate and passes exit 1 on', ({ stub, args }) => {
    expect(run(makeRepo(), stub, { args, env: { STUB_END: '1' } }).status).toBe(1);
  });
});

type Outcome = 'refuses' | 'reports' | 'is silent';
const ON_PLANTED: readonly { hook: Hook; args: string[]; outcome: Outcome }[] = [
  ...GATES.map((gate) => ({ ...gate, outcome: 'refuses' as const })),
  { hook: 'notification', args: [], outcome: 'reports' },
  { hook: 'workflow', args: ['session-start'], outcome: 'reports' },
  { hook: 'workflow', args: ['toolchain-repair'], outcome: 'reports' },
  { hook: 'workflow', args: ['toolchain-herstel'], outcome: 'reports' },
  { hook: 'metrics', args: [], outcome: 'is silent' },
  { hook: 'status-line', args: [], outcome: 'is silent' },
];

describe('english-conversion-names/AC-23: a planted .git/commondir', () => {
  test.each(ON_PLANTED.flatMap((row) => stubsOf(row.hook).map((stub) => ({ ...row, stub }))))(
    'english-conversion-names/AC-23: $stub $args $outcome, moves the file and makes no git call',
    ({ stub, hook, args, outcome }) => {
      const repo = makeRepo();
      write(repo.root, '.git/commondir', '../../elsewhere\n');

      const ran = run(repo, stub, { args, fake: true });

      const moved = readdirSync(path.join(repo.root, '.git')).filter((name) => PLANTED.test(name));
      expect(moved).toHaveLength(1);
      expect(readdirSync(path.join(repo.root, '.git'))).not.toContain('commondir');
      expect(ran.git).toBe('');
      const [name = ''] = moved;
      if (outcome === 'is silent') expect([ran.status, ran.stdout, ran.stderr]).toStrictEqual([0, '', '']);
      else {
        const line = outcome === 'refuses' ? ran.stderr : ran.stdout;
        expect(ran.status).toBe(outcome === 'refuses' ? 2 : 0);
        expect(line).toContain(`hook ${hook} (ADR 0083 point 1): `);
        expect(line).toContain(name);
      }
    },
  );

  test.each(ON_PLANTED.flatMap((row) => stubsOf(row.hook).map((stub) => ({ ...row, stub }))))(
    'english-conversion-names/AC-23: without the file $stub $args goes on and calls git',
    ({ stub, args }) => {
      const ran = run(makeRepo(), stub, { args, fake: true });

      expect(ran.git).not.toBe('');
      expect(ran.stdout + ran.stderr).not.toContain('commondir');
    },
  );
});

const TOOLCHAIN = ['toolchain-repair', 'toolchain-herstel'];
const CLOUD = { CLAUDE_CODE_REMOTE: 'true' };
/** One line, with the reason; whether it names the new or the old event is not fixed by the spec. */
const NOT_STARTED = /^! toolchain-(?:repair|herstel) not started \(ADR 0045\): [^\n]+\n$/;

describe.each(workflowRows(TOOLCHAIN))('english-conversion-names/AC-24: $stub $event', ({ stub, event }) => {
  test('english-conversion-names/AC-24: in the cloud the loader fetches the new anchor and runs its hook', () => {
    const repo = makeRepo();
    const fresh = advance(repo, 'v2');

    const ran = run(repo, stub, { args: [event], env: CLOUD });

    expect(ran.status, ran.stderr).toBe(0);
    expect(said(ran)).toMatchObject({ hook: 'workflow', version: 'v2', anchor: fresh });
    expect(TOOLCHAIN).toContain(said(ran).args[0]);
    expect(anchor(repo)).toBe(fresh);
  });

  test('english-conversion-names/AC-24: outside the cloud it keeps the anchor and does not use the network', () => {
    const repo = makeRepo();
    const before = anchor(repo);
    advance(repo, 'v2');

    const ran = run(repo, stub, { args: [event] });

    expect(said(ran).version).toBe('v1');
    noNetwork(ran);
    expect(anchor(repo)).toBe(before);
  });

  test.each([
    { failure: 'no anchor and no network', end: '0', lose: true },
    { failure: 'a hook that crashes while loading', end: 'throw', lose: false },
    { failure: 'a hook that ends with another code and says nothing', end: 'silent', lose: false },
    { failure: 'a hook that is killed', end: 'signal', lose: false },
  ])('english-conversion-names/AC-24: $failure is one line with exit 0', ({ end, lose }) => {
    const repo = makeRepo();
    if (lose) {
      rmSync(repo.cache, { recursive: true, force: true });
      offline(repo);
    }

    const ran = run(repo, stub, { args: [event], env: { ...CLOUD, STUB_END: end } });

    expect(ran.status).toBe(0);
    expect(ran.stdout).toMatch(NOT_STARTED);
    expect(ran.stderr).not.toContain('fails closed');
  });
});

const DAYS_AGO_TWO = () => new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);

/** Two old versions and a young one, beside the anchor. */
function filledCache(repo: Repo): { stale: string[]; young: string } {
  const stale = [path.join(repo.cache, 'b'.repeat(40)), path.join(repo.cache, `${'c'.repeat(40)}.tmp-1-2`)];
  const young = path.join(repo.cache, 'd'.repeat(40));
  for (const dir of [...stale, young]) mkdirSync(dir, { recursive: true });
  for (const dir of stale) utimesSync(dir, DAYS_AGO_TWO(), DAYS_AGO_TWO());
  return { stale, young };
}

describe('english-conversion-names/AC-25: session-start', () => {
  test.each(stubsOf('workflow'))(
    'english-conversion-names/AC-25: %s fetches the anchor and cleans old versions from the cache',
    (stub) => {
      const repo = makeRepo();
      const fresh = advance(repo, 'v2');
      const { stale, young } = filledCache(repo);

      const ran = run(repo, stub, { args: ['session-start'] });

      expect(ran.status, ran.stderr).toBe(0);
      expect(said(ran)).toMatchObject({ hook: 'workflow', version: 'v2', anchor: fresh });
      expect(anchor(repo)).toBe(fresh);
      expect(stale.filter((dir) => existsSync(dir))).toStrictEqual([]);
      expect(existsSync(young)).toBe(true);
      const current = path.join(repo.cache, git(repo.root, 'rev-parse', `${fresh}:rails/hooks`));
      expect(existsSync(path.join(current, '.complete'))).toBe(true);
      expect(existsSync(path.join(current, 'workflow.mjs'))).toBe(true);
    },
  );

  test.each(workflowRows(GATE_EVENTS))(
    'english-conversion-names/AC-25: $stub $event neither fetches nor cleans',
    ({ stub, event }) => {
      const repo = makeRepo();
      const { stale } = filledCache(repo);

      const ran = run(repo, stub, { args: [event] });

      expect(ran.status, ran.stderr).toBe(0);
      noNetwork(ran);
      expect(stale.filter((dir) => existsSync(dir))).toStrictEqual(stale);
    },
  );
});

const COMMAND = z.object({ command: z.string() });
const SETTINGS = z.object({
  hooks: z.record(z.string(), z.array(z.object({ hooks: z.array(COMMAND) }))),
  statusLine: COMMAND,
});

describe('english-conversion-names/AC-26: the settings and the two stubs of a hook', () => {
  test('english-conversion-names/AC-26: every hook command names an existing stub, the one with the new name', () => {
    const settings = SETTINGS.parse(JSON.parse(readFileSync(path.join(ROOT, '.claude/settings.json'), 'utf8')));
    const commands = [
      ...Object.values(settings.hooks).flatMap((groups) => groups.flatMap((group) => group.hooks)),
      settings.statusLine,
    ].map(({ command }) => command);

    const named = commands.map((command) => /\.claude\/hooks\/([\w-]+)\.mjs/.exec(command)?.[1] ?? command);

    expect(named.filter((name) => !existsSync(path.join(ROOT, '.claude/hooks', `${name}.mjs`)))).toStrictEqual([]);
    expect([...new Set(named)].sort()).toStrictEqual(HOOKS.map(({ next }) => next).sort());
  });

  test.each(HOOKS)(
    'english-conversion-names/AC-26: $old starts the same hook as $next, with the anchor under its new name only',
    ({ old, next }) => {
      const repo = makeRepo();
      // A session can still carry the old variable, or a stale one: the loader removes the first and writes the second.
      const env = { RAILS_ANKER: 'a'.repeat(40), RAILS_ANCHOR: 'b'.repeat(40) };

      const [byOld, byNew] = [old, next].map((stub) => run(repo, stub, { args: ['one', 'two'], env }));

      expect(byNew?.status, byNew?.stderr).toBe(0);
      expect(byNew === undefined ? null : said(byNew)).toStrictEqual({
        hook: next,
        version: 'v1',
        args: ['one', 'two'],
        input: 'payload',
        anchor: anchor(repo),
        dutchAnchor: null,
      });
      expect([byOld?.status, byOld?.stdout]).toStrictEqual([byNew?.status, byNew?.stdout]);
    },
  );
});

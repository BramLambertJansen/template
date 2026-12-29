// Spec cloud-toolchain-zelfherstel AC-14 (Design point 10): `werkstraat toolchain-herstel` completes a shallow clone.
// Real local repositories (a `file://` clone with --depth 1), no network.
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { BUDGET_MS, completeHistory } from '../../rails/hooks/lib/git-history.mjs';
import { GIT_ENV } from '../support/git-env.ts';

vi.setConfig({ testTimeout: 30_000 });

const REPO = path.join(import.meta.dirname, '../..');
const LINE = '! git history incomplete: git fetch --unshallow failed; run: git fetch --unshallow origin main\n';
const PNPM = '12.21.0';
const COMMITS = 3;
const STARTUP = { source: 'startup' };
const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function tmp(): string {
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'git-history-')));
  dirs.push(dir);
  return dir;
}

function git(cwd: string, ...args: string[]): string {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, ...GIT_ENV } });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`);
  return r.stdout.trim();
}

const REAL_GIT =
  (process.env['PATH'] ?? '')
    .split(path.delimiter)
    .map((dir) => path.join(dir, 'git'))
    .find((candidate) => existsSync(candidate)) ?? 'git';

function program(file: string, text: string): void {
  writeFileSync(file, text);
  chmodSync(file, 0o755);
}

interface Setup {
  branch?: string;
  /** `false`: a full clone. */
  shallow?: boolean;
  /** Run the clone's root as a linked worktree. */
  linked?: boolean;
  /** Shell lines of the git stub for a `fetch` call, before the real git. */
  onFetch?: string;
}

/** A remote with three commits on main, a clone of it, and a logging git stub and pnpm stub first on PATH. */
function world({ branch = 'main', shallow = true, linked = false, onFetch = '' }: Setup = {}) {
  const base = tmp();
  const remote = path.join(base, 'remote');
  mkdirSync(remote);
  git(remote, 'init', '-q', '-b', 'main');
  for (let i = 1; i <= COMMITS; i++) {
    writeFileSync(path.join(remote, 'file.txt'), `${String(i)}\n`);
    git(remote, 'add', 'file.txt');
    git(remote, 'commit', '-q', '-m', `commit ${String(i)}`);
  }
  if (branch !== 'main') git(remote, 'branch', branch);
  const clone = path.join(base, 'clone');
  const depth = shallow ? ['--depth', '1'] : [];
  git(base, 'clone', '-q', ...depth, '--branch', branch, `file://${remote}`, clone);
  const root = linked ? path.join(base, 'linked') : clone;
  if (linked) git(clone, 'worktree', 'add', '-q', '-b', 'feat/linked', root);
  const stubs = path.join(base, 'stubs');
  mkdirSync(stubs);
  const log = path.join(base, 'git.log');
  writeFileSync(log, '');
  program(
    path.join(stubs, 'git'),
    `#!/bin/sh\nprintf '%s | prompt=%s\\n' "$*" "$GIT_TERMINAL_PROMPT" >> '${log}'\n` +
      `case " $* " in *" fetch "*)\n:\n${onFetch}\n;; esac\nexec '${REAL_GIT}' "$@"\n`,
  );
  program(path.join(stubs, 'pnpm'), `#!/bin/sh\necho ${PNPM}\n`);
  const env: Record<string, string | undefined> = {
    PATH: `${stubs}${path.delimiter}${process.env['PATH'] ?? ''}`,
    HOME: tmp(),
    CLAUDE_CODE_REMOTE: 'true',
    ...GIT_ENV,
  };
  return { base, remote, clone, root, env, log };
}

type World = ReturnType<typeof world>;

const shallow = (w: World) => git(w.root, 'rev-parse', '--is-shallow-repository') === 'true';
/** 0 when there is no origin/main. */
const mainCommits = (w: World) =>
  git(w.root, 'for-each-ref', 'refs/remotes/origin/main') === ''
    ? 0
    : Number(git(w.root, 'rev-list', '--count', 'refs/remotes/origin/main'));
const calls = (w: World) =>
  readFileSync(w.log, 'utf8')
    .split('\n')
    .filter((line) => line !== '');
const fetches = (w: World) => calls(w).filter((line) => / fetch /.test(` ${line} `));
const unreachable = (w: World) => git(w.clone, 'remote', 'set-url', 'origin', `file://${w.base}/gone`);

interface Extra {
  payload?: unknown;
  limitMs?: number;
  elapsedMs?: number;
}

/** The result of `completeHistory`; a throw becomes a text, so that the assertion on it fails. */
function complete(w: World, { payload = STARTUP, ...limits }: Extra = {}): string {
  try {
    return completeHistory(payload, { root: w.root, env: w.env, ...limits });
  } catch (error) {
    return `threw: ${error instanceof Error ? error.message : String(error)}`;
  }
}

describe('completeHistory on a shallow clone', () => {
  test.each([
    { name: 'a clone of main', setup: {} },
    { name: 'a single-branch clone of another branch', setup: { branch: 'claude/start' } },
    { name: 'a linked worktree', setup: { linked: true } },
  ])('cloud-toolchain-zelfherstel/AC-14 $name: complete history of origin/main and no output', ({ setup }) => {
    const w = world(setup);
    expect(shallow(w)).toBe(true);

    const result = complete(w);

    expect({ result, shallow: shallow(w), commits: mainCommits(w) }).toStrictEqual({
      result: '',
      shallow: false,
      commits: COMMITS,
    });
  });

  test('cloud-toolchain-zelfherstel/AC-14 one hardened fetch of main, without a terminal prompt', () => {
    const w = world();

    expect(complete(w)).toBe('');

    expect(fetches(w)).toHaveLength(1);
    const [line = ''] = fetches(w);
    expect(line).toContain('fetch --quiet --unshallow origin +refs/heads/main:refs/remotes/origin/main | prompt=0');
    for (const option of ['core.fsmonitor=', 'diff.external=', 'core.hooksPath=/dev/null'])
      expect(line).toContain(`-c ${option} `);
  });

  test.each([{ linked: false }, { linked: true }])(
    'cloud-toolchain-zelfherstel/AC-14 a clone that is not shallow starts no git process (linked worktree: $linked)',
    ({ linked }) => {
      const w = world({ shallow: false, linked });

      expect(complete(w)).toBe('');

      expect(calls(w)).toStrictEqual([]);
    },
  );

  test.each([
    { name: 'CLAUDE_CODE_REMOTE unset', remote: undefined, source: 'startup' },
    { name: 'CLAUDE_CODE_REMOTE false', remote: 'false', source: 'startup' },
    { name: 'resume', remote: 'true', source: 'resume' },
    { name: 'clear', remote: 'true', source: 'clear' },
    { name: 'compact', remote: 'true', source: 'compact' },
    { name: 'fork', remote: 'true', source: 'fork' },
  ])('cloud-toolchain-zelfherstel/AC-14 $name: the clone stays shallow, no git process', ({ remote, source }) => {
    const w = world();
    w.env['CLAUDE_CODE_REMOTE'] = remote;

    const result = complete(w, { payload: { source } });

    expect({ result, git: calls(w), shallow: shallow(w) }).toStrictEqual({ result: '', git: [], shallow: true });
  });

  test('cloud-toolchain-zelfherstel/AC-14 a remote that cannot be reached: the ! line, still shallow', () => {
    const w = world();
    unreachable(w);

    expect(complete(w)).toBe(LINE);
    expect(shallow(w)).toBe(true);
  });

  test.each([
    { name: 'limitMs', extra: { limitMs: 500 } },
    { name: 'the rest of BUDGET_MS (elapsedMs)', extra: { elapsedMs: BUDGET_MS - 1_500 } },
  ])('cloud-toolchain-zelfherstel/AC-14 a fetch that passes $name gets SIGTERM and gives the ! line', ({ extra }) => {
    const marker = path.join(tmp(), 'term');
    const w = world({ onFetch: `trap 'echo term > "${marker}"; kill $!; exit 143' TERM\nsleep 20 &\nwait $!` });
    const start = Date.now();

    const result = complete(w, extra);

    expect({ result, sigterm: existsSync(marker), shallow: shallow(w) }).toStrictEqual({
      result: LINE,
      sigterm: true,
      shallow: true,
    });
    expect(Date.now() - start).toBeLessThan(10_000);
  });

  test('cloud-toolchain-zelfherstel/AC-14 less than 1 s of BUDGET_MS left: the ! line and no fetch', () => {
    const w = world();

    const result = complete(w, { elapsedMs: BUDGET_MS - 999 });

    expect({ result, fetches: fetches(w), shallow: shallow(w) }).toStrictEqual({
      result: LINE,
      fetches: [],
      shallow: true,
    });
  });

  test('cloud-toolchain-zelfherstel/AC-14 a fetch that fails while the clone is complete gives no line', () => {
    const w = world({ onFetch: `'${REAL_GIT}' "$@"\nexit 1` });

    const result = complete(w);

    expect({ result, fetches: fetches(w).length, shallow: shallow(w) }).toStrictEqual({
      result: '',
      fetches: 1,
      shallow: false,
    });
  });

  test('cloud-toolchain-zelfherstel/AC-14 a reference-transaction hook from core.hooksPath does not run', () => {
    const w = world();
    const hooks = path.join(w.base, 'hooks');
    const marker = path.join(w.base, 'hook-ran');
    mkdirSync(hooks);
    program(path.join(hooks, 'reference-transaction'), `#!/bin/sh\ntouch '${marker}'\n`);
    git(w.clone, 'config', 'core.hooksPath', hooks);
    git(w.clone, 'update-ref', 'refs/probe', 'HEAD');
    expect(existsSync(marker), 'the hook runs under plain git').toBe(true);
    rmSync(marker);

    const result = complete(w);

    expect({ result, shallow: shallow(w), hookRan: existsSync(marker) }).toStrictEqual({
      result: '',
      shallow: false,
      hookRan: false,
    });
  });

  test('cloud-toolchain-zelfherstel/AC-14 a root that is no repository: no line, never a throw', () => {
    const w = world();

    expect(complete({ ...w, root: tmp() })).toBe('');
  });

  test('cloud-toolchain-zelfherstel/AC-14 a git directory that cannot be read: the line, never a throw', () => {
    const w = world();
    const root = tmp();
    writeFileSync(path.join(root, '.git'), `gitdir: ${root}\n`);
    mkdirSync(path.join(root, 'commondir'));

    expect(complete({ ...w, root })).toBe(LINE);
  });

  test('cloud-toolchain-zelfherstel/AC-14 no git program: the line, never a throw', () => {
    const w = world();

    expect(complete({ ...w, env: { ...w.env, PATH: tmp() } })).toBe(LINE);
  });
});

/** The toolchain files in the root, matching this Node and the pnpm stub unless `packageManager` or `node` differ. */
function toolchain(w: World, { packageManager = `pnpm@${PNPM}`, node = process.versions.node } = {}): void {
  writeFileSync(path.join(w.root, 'package.json'), JSON.stringify({ name: 'x', packageManager }));
  writeFileSync(path.join(w.root, 'mise.toml'), `[tools]\nnode = "${node}"\n`);
  mkdirSync(path.join(w.root, 'node_modules/typescript'), { recursive: true });
  writeFileSync(path.join(w.root, 'node_modules/.modules.yaml'), '{}');
  writeFileSync(path.join(w.root, 'node_modules/typescript/package.json'), '{}');
}

function entry(w: World, payload: Record<string, unknown> = STARTUP) {
  const script = path.join(REPO, 'rails/hooks/werkstraat.mjs');
  const r = spawnSync(process.execPath, [script, 'toolchain-herstel'], {
    cwd: w.root,
    input: JSON.stringify({ ...payload, cwd: w.root }),
    encoding: 'utf8',
    env: { ...w.env, CLAUDE_PROJECT_DIR: w.root },
    timeout: 25_000,
  });
  return { status: r.status, stdout: r.stdout };
}

describe('werkstraat toolchain-herstel and the history', () => {
  test.each([{ linked: false }, { linked: true }])(
    'cloud-toolchain-zelfherstel/AC-14 matching toolchain: completes the clone without output (linked worktree: $linked)',
    ({ linked }) => {
      const w = world({ linked });
      toolchain(w);

      const result = entry(w);

      expect({ ...result, shallow: shallow(w), commits: mainCommits(w) }).toStrictEqual({
        status: 0,
        stdout: '',
        shallow: false,
        commits: COMMITS,
      });
    },
  );

  test.each([
    { name: 'CLAUDE_CODE_REMOTE not true', remote: 'false', source: 'startup' },
    { name: 'source resume', remote: 'true', source: 'resume' },
  ])('cloud-toolchain-zelfherstel/AC-14 $name: the clone stays shallow', ({ remote, source }) => {
    const w = world();
    toolchain(w);
    w.env['CLAUDE_CODE_REMOTE'] = remote;

    const result = entry(w, { source });

    expect({ ...result, shallow: shallow(w) }).toStrictEqual({ status: 0, stdout: '', shallow: true });
  });

  test('cloud-toolchain-zelfherstel/AC-14 an unreachable remote: exit 0 and only the ! line', () => {
    const w = world();
    toolchain(w);
    unreachable(w);

    expect(entry(w)).toStrictEqual({ status: 0, stdout: LINE });
  });

  test('cloud-toolchain-zelfherstel/AC-14 a stopped toolchain part: its line stays and the clone is completed', () => {
    const w = world();
    toolchain(w, { packageManager: 'pnpm@12' });

    const result = entry(w);

    expect({ ...result, shallow: shallow(w) }).toStrictEqual({
      status: 0,
      stdout: '! toolchain not repaired: packageManager must hold an exact pnpm@x.y.z version\n',
      shallow: false,
    });
  });

  test('cloud-toolchain-zelfherstel/AC-14 a stopped toolchain part and an unreachable remote: two lines', () => {
    const w = world();
    toolchain(w, { packageManager: 'pnpm@12' });
    unreachable(w);

    expect(entry(w)).toStrictEqual({
      status: 0,
      stdout: `! toolchain not repaired: packageManager must hold an exact pnpm@x.y.z version\n${LINE}`,
    });
  });

  test('cloud-toolchain-zelfherstel/AC-14 a toolchain part that fails: the ✗ line, then the history line', () => {
    const w = world();
    // A deviating pin and an anchor that does not exist: the comparison with the anchor throws.
    toolchain(w, { node: '999.0.0' });
    w.env['RAILS_ANCHOR'] = 'a'.repeat(40);
    unreachable(w);

    const result = entry(w);

    expect(result.status).toBe(0);
    expect(result.stdout.split('\n')).toStrictEqual([
      expect.stringMatching(/^✗ toolchain-herstel failed: /),
      LINE.trimEnd(),
      '',
    ]);
  });

  test('cloud-toolchain-zelfherstel/AC-14 BUDGET_MS plus 20 s is below the 600 s of the settings entry', () => {
    const settings = readFileSync(path.join(REPO, '.claude/settings.json'), 'utf8');
    expect(settings).toContain('"timeout": 600');
    expect(BUDGET_MS + 20_000).toBeLessThan(600_000);
  });
});

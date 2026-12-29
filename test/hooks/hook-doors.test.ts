// english-conversion-names/AC-7: every hook works under its old and its new name. The test copies `rails/hooks` and the
// stub loader of the worktree into a temporary repo, records its main as the anchor and compares the two names through a
// stub, through the entry itself and through the door (rule 5, point 1: the old entry only imports the new file).
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  copyFileSync,
  cpSync,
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
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';
import { GIT_ENV } from '../support/git-env.ts';

const ROOT = process.cwd();
const HOOKS = [
  { old: 'rolhek', next: 'role-gate', closed: true },
  { old: 'werkstraat', next: 'workflow', closed: true },
  { old: 'melding', next: 'notification', closed: false },
  { old: 'meting', next: 'metrics', closed: false },
  { old: 'statusregel', next: 'status-line', closed: false },
] as const;
const dirs: string[] = [];
let repo = '';

function tmp(prefix: string) {
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), prefix)));
  dirs.push(dir);
  return dir;
}

function git(cwd: string, ...args: string[]) {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, ...GIT_ENV } });
  if (result.status !== 0) throw new Error(`git ${args.join(' ')}: ${result.stderr}`);
  return result.stdout.trim();
}

function write(dir: string, rel: string, content: string) {
  mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
  writeFileSync(path.join(dir, rel), content);
}

/** A repo whose main holds the hooks of this worktree, with a bare remote, stubs for both names and the anchor. */
function hookRepo() {
  const dir = tmp('doors-repo-');
  git(dir, 'init', '-q', '-b', 'main');
  cpSync(path.join(ROOT, 'rails/hooks'), path.join(dir, 'rails/hooks'), { recursive: true });
  for (const file of ['gates.json', 'settings.json', 'decisions.json'])
    write(dir, `.claude/${file}`, readFileSync(path.join(ROOT, '.claude', file), 'utf8'));
  write(dir, '.gitignore', '.claude/hooks/.cache/\n.claude/hooks/*.mjs\n');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'hooks');
  const bare = tmp('doors-bare-');
  git(bare, 'init', '-q', '--bare', '-b', 'main');
  git(dir, 'remote', 'add', 'origin', bare);
  git(dir, 'push', '-q', 'origin', 'main');
  git(dir, 'fetch', '-q', 'origin');
  git(dir, 'switch', '-q', '-c', 'feat/x');
  mkdirSync(path.join(dir, '.claude/hooks'), { recursive: true });
  copyFileSync(path.join(ROOT, '.claude/hooks/laden.mjs'), path.join(dir, '.claude/hooks/laden.mjs'));
  for (const { old, next, closed } of HOOKS)
    for (const name of [old, next])
      write(
        dir,
        `.claude/hooks/${name}.mjs`,
        `import { draai } from './laden.mjs';\ndraai('${name}', ${String(closed)});\n`,
      );
  write(dir, '.claude/hooks/.cache/main', git(dir, 'rev-parse', 'origin/main'));
  return dir;
}

beforeAll(() => {
  repo = hookRepo();
});

afterAll(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

interface Call {
  args?: string[];
  input?: string;
  env?: Record<string, string>;
}

function run(cwd: string, file: string, call: Call = {}) {
  const unset = ['RAILS_ANKER', 'RAILS_ANCHOR', 'CLAUDE_CODE_REMOTE', 'KIT_MELDING', 'KIT_NOTIFY'];
  const inherited = Object.entries({ ...process.env, ...GIT_ENV }).filter(([name]) => !unset.includes(name));
  const env = { ...Object.fromEntries(inherited), CLAUDE_PROJECT_DIR: cwd };
  const result = spawnSync(process.execPath, [path.resolve(cwd, file), ...(call.args ?? [])], {
    cwd,
    encoding: 'utf8',
    input: call.input ?? '',
    env: { ...env, ...call.env },
    timeout: 60_000,
  });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

/** The two ways to a hook: the stub of a running session, and the entry that a settings file names. */
const WAYS = ['.claude/hooks', 'rails/hooks'];

function bash(command: string) {
  return JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command }, cwd: repo });
}

describe.each(WAYS)('english-conversion-names/AC-7: the same hook under both names, through %s', (way) => {
  const both = (old: string, next: string, call: Call) => ({
    old: run(repo, `${way}/${old}.mjs`, call),
    next: run(repo, `${way}/${next}.mjs`, call),
  });

  test.each([
    { command: 'git push origin main', status: 2 },
    { command: 'ls', status: 0 },
  ])('english-conversion-names/AC-7: role gate on `$command`', ({ command, status }) => {
    const result = both('rolhek', 'role-gate', { input: bash(command) });

    expect(result.old.status, result.old.stderr).toBe(status);
    expect(result.next).toStrictEqual(result.old);
  });

  test.each([
    { name: 'a payload that is no JSON', args: ['post-edit'], input: '{', env: {}, status: 2 },
    { name: 'an unknown event', args: ['toolchain-repairs'], input: '{}', env: {}, status: 0 },
    {
      name: 'toolchain-herstel outside the cloud, silent like an unknown event',
      args: ['toolchain-herstel'],
      input: '{}',
      env: {},
      status: 0,
    },
  ])('english-conversion-names/AC-7: workflow, $name', ({ args, input, env, status }) => {
    const result = both('werkstraat', 'workflow', { args, input, env });

    expect(result.old.status, result.old.stderr).toBe(status);
    expect(result.next).toStrictEqual(result.old);
  });

  test('english-conversion-names/AC-7: notification runs the same command', async () => {
    const bin = tmp('doors-bin-');
    write(bin, 'notify-send', '#!/bin/sh\nprintf \'%s|\' "$@" > "$NOTIFY_LOG"\n');
    chmodSync(path.join(bin, 'notify-send'), 0o755);
    const sent: string[] = [];
    for (const name of ['melding', 'notification']) {
      const log = path.join(bin, `${name}.log`);
      const env = {
        PATH: `${bin}:${process.env['PATH'] ?? ''}`,
        NOTIFY_LOG: log,
        WSL_DISTRO_NAME: '',
        WSL_INTEROP: '',
      };
      const result = run(repo, `${way}/${name}.mjs`, { input: '{"title":"T","message":"M"}', env });
      expect(result, name).toStrictEqual({ status: 0, stdout: '', stderr: '' });
      await vi.waitFor(() => {
        expect(existsSync(log) ? readFileSync(log, 'utf8') : '').not.toBe('');
      });
      sent.push(readFileSync(log, 'utf8'));
    }

    expect(sent).toStrictEqual(['--app-name=Claude Code|--|T|M|', '--app-name=Claude Code|--|T|M|']);
  });

  test('english-conversion-names/AC-7: metrics writes the same line', () => {
    const payload = JSON.stringify({
      hook_event_name: 'PostToolUse',
      session_id: 's1',
      tool_name: 'Bash',
      tool_input: { command: 'ls' },
      cwd: repo,
    });
    const lines = ['meting', 'metrics'].map((name) => {
      const out = tmp('doors-metrics-');
      const result = run(repo, `${way}/${name}.mjs`, { input: payload, env: { METING_DIR: out } });
      expect(result, name).toStrictEqual({ status: 0, stdout: '', stderr: '' });
      const file = path.join(out, 's1.jsonl');
      return existsSync(file) ? readFileSync(file, 'utf8').replace(/"t":"[^"]*"/, '"t":""') : `${name}: nothing`;
    });

    expect(lines[0]).toContain('Bash');
    expect(lines[1]).toBe(lines[0]);
  });

  test('english-conversion-names/AC-7: status line', () => {
    const result = both('statusregel', 'status-line', {
      input: JSON.stringify({ cwd: repo, model: { display_name: 'Model' } }),
    });

    expect(result.old.stdout).toContain('Model');
    expect(result.next).toStrictEqual(result.old);
  });
});

/** A work directory that needs a repair, so the hook gets as far as its anchor check. */
function toolchainWork() {
  const dir = tmp('doors-toolchain-');
  git(dir, 'init', '-q', '-b', 'main');
  write(dir, 'package.json', JSON.stringify({ name: 'x', packageManager: 'pnpm@12.21.0' }));
  write(dir, 'mise.toml', '[tools]\nnode = "26.13.0"\n');
  write(dir, 'bin/pnpm', '#!/bin/sh\necho 11.28.2\n');
  chmodSync(path.join(dir, 'bin/pnpm'), 0o755);
  return dir;
}

describe('english-conversion-names/AC-7: the toolchain event without an anchor', () => {
  // Through the entry only: a stub always sets an anchor, and a repair with one may install tools.
  test.each(['werkstraat', 'workflow'])(
    'english-conversion-names/AC-7: %s knows both event names in the cloud',
    (name) => {
      const work = toolchainWork();
      const env = {
        CLAUDE_CODE_REMOTE: 'true',
        HOME: tmp('doors-home-'),
        PATH: `${path.join(work, 'bin')}${path.delimiter}${process.env['PATH'] ?? ''}`,
      };
      const input = JSON.stringify({ source: 'startup', cwd: work });
      const call = (event: string) =>
        run(work, path.join(repo, `rails/hooks/${name}.mjs`), { args: [event], input, env });
      const old = call('toolchain-herstel');

      expect(old.status, old.stderr).toBe(0);
      expect(old.stdout).toContain('! toolchain not repaired: no anchor');
      expect(call('toolchain-repair')).toStrictEqual(old);
    },
  );
});

describe('english-conversion-names/AC-7: the old entry is a door that only imports the new file', () => {
  test.each(HOOKS)('english-conversion-names/AC-7: $old runs $next', ({ old, next }) => {
    const dir = tmp('doors-copy-');
    cpSync(path.join(ROOT, 'rails/hooks'), path.join(dir, 'rails/hooks'), { recursive: true });
    write(
      dir,
      `rails/hooks/${next}.mjs`,
      "import { readFileSync } from 'node:fs';\n" +
        "process.stdout.write(`new ${process.argv.slice(2).join(' ')} ${readFileSync(0, 'utf8')}`);\n",
    );

    const result = run(dir, `rails/hooks/${old}.mjs`, { args: ['one', 'two'], input: 'in' });

    expect(result).toStrictEqual({ status: 0, stdout: 'new one two in', stderr: '' });
  });
});

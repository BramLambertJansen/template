import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test } from 'vitest';
import { envWith } from '../support/env-pairs.ts'; // GEWIJZIGD (english-conversion-expand/AC-44)

// The real entry script (rails/hooks/metrics.mjs) via stdin; only observes (ADR 0046).
const root = process.cwd();
const SESSION = 'sess-1';

function tmp(prefix: string): string {
  return mkdtempSync(path.join(tmpdir(), prefix));
}

function repo(head: string | null): string {
  const dir = tmp('meting-repo-');
  if (head !== null) {
    mkdirSync(path.join(dir, '.git'));
    writeFileSync(path.join(dir, '.git', 'HEAD'), head);
  }
  return dir;
}

function run(input: string, env: Record<string, string>) {
  const result = spawnSync('node', [path.join(root, 'rails/hooks/metrics.mjs')], {
    cwd: root,
    input,
    encoding: 'utf8',
    env: envWith(process.env, { METING_DIR: undefined, ...env }), // GEWIJZIGD (english-conversion-expand/AC-44)
  });
  return { status: result.status, stdout: result.stdout };
}

function isRecord(x: unknown): x is Record<string, unknown> {
  return typeof x === 'object' && x !== null && !Array.isArray(x);
}

function lines(dir: string, session = SESSION): Record<string, unknown>[] {
  const file = path.join(dir, `${session}.jsonl`);
  if (!existsSync(file)) return [];
  const out: Record<string, unknown>[] = [];
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    if (line === '') continue;
    const value: unknown = JSON.parse(line);
    if (isRecord(value)) out.push(value);
  }
  return out;
}

function event(cwd: string, extra: Record<string, unknown>) {
  return { session_id: SESSION, cwd, hook_event_name: 'PreToolUse', ...extra };
}

type TestCase = { name: string; payload: (cwd: string) => Record<string, unknown>; expected: Record<string, unknown> };

const keys: TestCase[] = [
  {
    name: 'Edit: path relative to cwd',
    payload: (cwd) =>
      event(cwd, {
        tool_name: 'Edit',
        tool_use_id: 'tu1',
        tool_input: { file_path: `${cwd}/src/a.ts`, old_string: 'SECRET', new_string: 'x' },
      }),
    expected: { e: 'PreToolUse', tool: 'Edit', id: 'tu1', k: 'src/a.ts', b: 'step-3', a: 'hoofdsessie' },
  },
  {
    name: 'Write: a path outside the repo becomes buiten-repo',
    payload: (cwd) => event(cwd, { tool_name: 'Write', tool_input: { file_path: '/etc/passwd', content: 'SECRET' } }),
    expected: { tool: 'Write', k: 'buiten-repo' },
  },
  {
    name: 'MultiEdit: relative path',
    payload: (cwd) => event(cwd, { tool_name: 'MultiEdit', tool_input: { file_path: `${cwd}/docs/x.md`, edits: [] } }),
    expected: { tool: 'MultiEdit', k: 'docs/x.md' },
  },
  {
    name: 'NotebookEdit: notebook_path',
    payload: (cwd) => event(cwd, { tool_name: 'NotebookEdit', tool_input: { notebook_path: `${cwd}/n.ipynb` } }),
    expected: { tool: 'NotebookEdit', k: 'n.ipynb' },
  },
  {
    name: 'Read: relative path',
    payload: (cwd) => event(cwd, { tool_name: 'Read', tool_input: { file_path: `${cwd}/package.json` } }),
    expected: { tool: 'Read', k: 'package.json' },
  },
  {
    name: 'Bash: first two words',
    payload: (cwd) => event(cwd, { tool_name: 'Bash', tool_input: { command: 'pnpm test:db --filter secret' } }),
    expected: { tool: 'Bash', k: 'pnpm test:db' },
  },
  {
    name: 'Bash: git push without the rest',
    payload: (cwd) => event(cwd, { tool_name: 'Bash', tool_input: { command: 'git push origin main' } }),
    expected: { k: 'git push' },
  },
  {
    name: 'Bash: a second word with a dash is left out',
    payload: (cwd) => event(cwd, { tool_name: 'Bash', tool_input: { command: 'rm -rf /tmp/x' } }),
    expected: { k: 'rm' },
  },
  {
    name: 'Bash: a second word with other characters is left out',
    payload: (cwd) => event(cwd, { tool_name: 'Bash', tool_input: { command: 'curl "https://x?token=abc"' } }),
    expected: { k: 'curl' },
  },
  {
    name: 'Bash: env assignment in front',
    payload: (cwd) => event(cwd, { tool_name: 'Bash', tool_input: { command: 'FOO=bar pnpm test' } }),
    expected: { k: 'env-toewijzing' },
  },
  {
    name: 'mcp__: the tool name',
    payload: (cwd) => event(cwd, { tool_name: 'mcp__github__get_me', tool_input: { q: 'SECRET' } }),
    expected: { tool: 'mcp__github__get_me', k: 'mcp__github__get_me' },
  },
  {
    name: 'other tool: empty key',
    payload: (cwd) => event(cwd, { tool_name: 'Grep', tool_input: { pattern: 'SECRET' } }),
    expected: { tool: 'Grep', k: '' },
  },
  {
    name: 'agent_type becomes a',
    payload: (cwd) => event(cwd, { tool_name: 'Grep', agent_type: 'tester', tool_input: {} }),
    expected: { a: 'tester' },
  },
];

const bashSecrets: [string, string, string[]][] = [
  ['echo hunter2 | sudo -S true', 'echo', ['hunter2']],
  ['printf secretpass', 'printf', ['secretpass']],
  ['htpasswd admin x', 'htpasswd', ['admin']],
  ['cd clientname-project', 'cd', ['clientname']],
  ['git push', 'git push', []],
  ['pnpm test:db', 'pnpm test:db', []],
  ['gh pr view 5', 'gh pr', []],
];

test.each(bashSecrets)('Bash %j gives key %j without secrets', (command, key, secrets) => {
  const dir = tmp('meting-dir-');

  run(JSON.stringify(event(repo(null), { tool_name: 'Bash', tool_input: { command } })), { METING_DIR: dir });

  expect(lines(dir)).toMatchObject([{ k: key }]);
  for (const secret of secrets) expect(readFileSync(path.join(dir, `${SESSION}.jsonl`), 'utf8')).not.toContain(secret);
});

test.each(keys)('$name', ({ payload, expected }) => {
  const dir = tmp('meting-dir-');
  const cwd = repo('ref: refs/heads/step-3\n');

  const result = run(JSON.stringify(payload(cwd)), { METING_DIR: dir });

  expect({ status: result.status, stdout: result.stdout }).toStrictEqual({ status: 0, stdout: '' });
  expect(lines(dir)).toHaveLength(1);
  expect(lines(dir)[0]).toMatchObject(expected);
  expect(readFileSync(path.join(dir, `${SESSION}.jsonl`), 'utf8')).not.toMatch(/SECRET|token=abc|FOO=bar|bar/);
});

test('line has ISO time, event and session', () => {
  const dir = tmp('meting-dir-');
  run(JSON.stringify(event(repo(null), { tool_name: 'Grep' })), { METING_DIR: dir });

  const [line] = lines(dir);

  expect(line).toMatchObject({ e: 'PreToolUse', s: SESSION });
  expect(new Date(String(line?.['t'])).toISOString()).toBe(line?.['t']);
});

test.each([
  ['PermissionRequest', 'Bash'],
  ['PermissionDenied', 'Bash'],
  ['PostToolUse', 'Bash'],
  ['PostToolUseFailure', 'Bash'],
])('%s is logged with a key', (name, tool) => {
  const dir = tmp('meting-dir-');
  const cwd = repo(null);

  run(JSON.stringify(event(cwd, { hook_event_name: name, tool_name: tool, tool_input: { command: 'pnpm lint' } })), {
    METING_DIR: dir,
  });

  expect(lines(dir)).toMatchObject([{ e: name, k: 'pnpm lint' }]);
});

test.each(['UserPromptSubmit', 'Stop', 'SessionEnd'])('%s: no k and no prompt text or answer', (name) => {
  const dir = tmp('meting-dir-');
  const payload = event(repo(null), {
    hook_event_name: name,
    prompt: 'MY-SECRET-PROMPT',
    last_assistant_message: 'MY-SECRET-ANSWER',
  });

  const result = run(JSON.stringify(payload), { METING_DIR: dir });
  const text = existsSync(path.join(dir, `${SESSION}.jsonl`))
    ? readFileSync(path.join(dir, `${SESSION}.jsonl`), 'utf8')
    : '';

  expect(result.status).toBe(0);
  expect(lines(dir)).toHaveLength(1);
  expect(lines(dir)[0]).toMatchObject({ e: name });
  expect(lines(dir)[0]).not.toHaveProperty('k');
  expect(text).not.toMatch(/MY-SECRET|"prompt"|last_assistant_message/);
});

test('other events: write nothing, exit 0', () => {
  const dir = tmp('meting-dir-');

  const result = run(JSON.stringify(event(repo(null), { hook_event_name: 'SessionStart' })), { METING_DIR: dir });

  expect({ status: result.status, stdout: result.stdout, files: readdirSync(dir) }).toStrictEqual({
    status: 0,
    stdout: '',
    files: [],
  });
});

test('several events: one line per event, appended', () => {
  const dir = tmp('meting-dir-');
  const cwd = repo(null);

  for (const name of ['PreToolUse', 'PostToolUse'])
    run(JSON.stringify(event(cwd, { hook_event_name: name })), { METING_DIR: dir });

  expect(lines(dir).map((line) => line['e'])).toStrictEqual(['PreToolUse', 'PostToolUse']);
});

test.each([
  ['ref: refs/heads/feat/x-y\n', 'feat/x-y'],
  ['0123456789abcdef0123456789abcdef01234567\n', 'detached'],
  [null, 'onbekend'],
])('branch from .git/HEAD %j gives %s', (head, branch) => {
  const dir = tmp('meting-dir-');

  run(JSON.stringify(event(repo(head), { tool_name: 'Grep' })), { METING_DIR: dir });

  expect(lines(dir)).toMatchObject([{ b: branch }]);
});

test('session_id with odd characters: file onbekend.jsonl', () => {
  const dir = tmp('meting-dir-');

  const result = run(JSON.stringify({ session_id: '../../evil', cwd: repo(null), hook_event_name: 'Stop' }), {
    METING_DIR: dir,
  });

  expect({ status: result.status, files: readdirSync(dir) }).toStrictEqual({
    status: 0,
    files: ['onbekend.jsonl'],
  });
});

function withoutDir(cwd: string) {
  return run(JSON.stringify(event(cwd, { hook_event_name: 'Stop' })), { METING_DIR: '' });
}

test('without METING_DIR, ordinary repo: <cwd>/.git/agent-meting/<session>.jsonl', () => {
  const cwd = repo('ref: refs/heads/step-3\n');

  const result = withoutDir(cwd);

  expect(result).toStrictEqual({ status: 0, stdout: '' });
  expect(lines(path.join(cwd, '.git', 'agent-meting'))).toMatchObject([{ e: 'Stop', b: 'step-3' }]);
});

test('without METING_DIR, worktree with gitdir and commondir: in the common dir', () => {
  const main = tmp('meting-main-');
  const gitdir = path.join(main, '.git', 'worktrees', 'wt');
  mkdirSync(gitdir, { recursive: true });
  writeFileSync(path.join(gitdir, 'commondir'), '../..\n');
  writeFileSync(path.join(gitdir, 'HEAD'), 'ref: refs/heads/wt-branch\n');
  const cwd = tmp('meting-wt-');
  writeFileSync(path.join(cwd, '.git'), `gitdir: ${gitdir}\n`);

  const result = withoutDir(cwd);

  expect(result).toStrictEqual({ status: 0, stdout: '' });
  expect(lines(path.join(main, '.git', 'agent-meting'))).toMatchObject([{ e: 'Stop', b: 'wt-branch' }]);
});

test('without METING_DIR and without .git: nothing written, exit 0', () => {
  const cwd = tmp('meting-nogit-');

  const result = withoutDir(cwd);

  expect({ ...result, files: readdirSync(cwd) }).toStrictEqual({ status: 0, stdout: '', files: [] });
});

test.each([
  ['empty stdin', ''],
  ['invalid json', 'not json'],
  ['json but not an object', '[1,2]'],
  ['empty payload', '{}'],
  ['unknown event', JSON.stringify({ session_id: SESSION, hook_event_name: 'Doesnotexist' })],
  ['missing fields', JSON.stringify({ hook_event_name: 'PreToolUse' })],
  ['tool_input of the wrong type', JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'Edit', tool_input: 5 })],
])('fail-open: %s gives exit 0 without stdout', (_name, input) => {
  const dir = tmp('meting-dir-');

  expect(run(input, { METING_DIR: dir })).toStrictEqual({ status: 0, stdout: '' });
});

test('fail-open: an unwritable directory gives exit 0 without stdout', () => {
  const block = path.join(tmp('meting-blok-'), 'file');
  writeFileSync(block, 'not a directory');

  const result = run(JSON.stringify(event(repo(null), { hook_event_name: 'Stop' })), {
    METING_DIR: path.join(block, 'sub'),
  });

  expect(result).toStrictEqual({ status: 0, stdout: '' });
  expect(existsSync(path.join(root, 'rails/hooks/metrics.mjs'))).toBe(true);
});

function subRepo(): { root: string; sub: string } {
  const root = repo('ref: refs/heads/step-3\n');
  const sub = path.join(root, 'sub');
  mkdirSync(sub);
  return { root, sub };
}

test.each([
  ['README.md in the repo root', (r: string) => `${r}/README.md`, 'README.md'],
  ['file in the subdirectory', (r: string) => `${r}/sub/x.ts`, 'sub/x.ts'],
  ['path outside the repo', () => '/etc/passwd', 'buiten-repo'],
])('cwd in a subdirectory: %s relative to the repo root', (_name, path, key) => {
  const dir = tmp('meting-dir-');
  const { root: repoRoot, sub } = subRepo();

  run(JSON.stringify(event(sub, { tool_name: 'Edit', tool_input: { file_path: path(repoRoot) } })), {
    METING_DIR: dir,
  });

  expect(lines(dir)).toMatchObject([{ k: key, b: 'step-3' }]);
});

test.each(['git push --dry-run', 'git push -n', 'git push origin main --dry-run'])(
  'Bash %j: fixed label git push --dry-run, no other arguments',
  (command) => {
    const dir = tmp('meting-dir-');

    run(JSON.stringify(event(repo(null), { tool_name: 'Bash', tool_input: { command } })), { METING_DIR: dir });

    expect(lines(dir)).toMatchObject([{ k: 'git push --dry-run' }]);
    expect(readFileSync(path.join(dir, `${SESSION}.jsonl`), 'utf8')).not.toContain('origin');
  },
);

test.each(['__proto__', 'constructor'])('branch name %s in .git/HEAD: logged as usual, exit 0', (name) => {
  const dir = tmp('meting-dir-');

  const result = run(JSON.stringify(event(repo(`ref: refs/heads/${name}\n`), { tool_name: 'Grep' })), {
    METING_DIR: dir,
  });

  expect(result.status).toBe(0);
  expect(lines(dir)).toMatchObject([{ b: name }]);
});

// Metrics per mode: `m` = permission_mode from the payload, letters only; otherwise left out.
test.each(['default', 'auto', 'acceptEdits', 'plan', 'bypassPermissions'])('permission_mode %s becomes m', (mode) => {
  const dir = tmp('meting-dir-');

  run(JSON.stringify(event(repo(null), { tool_name: 'Grep', permission_mode: mode })), { METING_DIR: dir });

  expect(lines(dir)).toMatchObject([{ m: mode }]);
});

test.each([
  ['with a dash', 'accept-edits'],
  ['with a space', 'auto mode'],
  ['with a digit', 'auto2'],
  ['with a path', '../../etc'],
  ['empty', ''],
  ['not a string', 5],
  ['null', null],
])('permission_mode %s: m is missing', (_name, mode) => {
  const dir = tmp('meting-dir-');

  run(JSON.stringify(event(repo(null), { tool_name: 'Grep', permission_mode: mode })), { METING_DIR: dir });

  expect(lines(dir)).toHaveLength(1);
  expect(lines(dir)[0]).not.toHaveProperty('m');
});

test('without permission_mode: no m', () => {
  const dir = tmp('meting-dir-');

  run(JSON.stringify(event(repo(null), { tool_name: 'Grep' })), { METING_DIR: dir });

  expect(lines(dir)).toHaveLength(1);
  expect(lines(dir)[0]).not.toHaveProperty('m');
});

test('m is logged for a PermissionRequest and for UserPromptSubmit too', () => {
  const dir = tmp('meting-dir-');
  const cwd = repo(null);

  for (const name of ['PermissionRequest', 'UserPromptSubmit'])
    run(JSON.stringify(event(cwd, { hook_event_name: name, tool_name: 'Bash', permission_mode: 'auto' })), {
      METING_DIR: dir,
    });

  expect(lines(dir)).toMatchObject([{ m: 'auto' }, { m: 'auto' }]);
});

// REMOVED with owner approval (spec schaduwmodus-weg, 2026-12-20): the schaduwmodus/AC-11 cases for schaduwRegel went
// with shadow mode.

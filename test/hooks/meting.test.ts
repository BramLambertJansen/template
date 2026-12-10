import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, test } from 'vitest';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';
import { envWith } from '../support/env-pairs.ts'; // GEWIJZIGD (english-conversion-expand/AC-44)

// The real entry script (rails/hooks/meting.mjs) via stdin; only observes (ADR 0046).
const root = process.cwd();
const SESSIE = 'sess-1';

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
  const result = spawnSync('node', [path.join(root, 'rails/hooks/meting.mjs')], {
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

function regels(dir: string, sessie = SESSIE): Record<string, unknown>[] {
  const file = path.join(dir, `${sessie}.jsonl`);
  if (!existsSync(file)) return [];
  const uit: Record<string, unknown>[] = [];
  for (const regel of readFileSync(file, 'utf8').split('\n')) {
    if (regel === '') continue;
    const waarde: unknown = JSON.parse(regel);
    if (isRecord(waarde)) uit.push(waarde);
  }
  return uit;
}

function event(cwd: string, extra: Record<string, unknown>) {
  return { session_id: SESSIE, cwd, hook_event_name: 'PreToolUse', ...extra };
}

type Geval = { naam: string; payload: (cwd: string) => Record<string, unknown>; verwacht: Record<string, unknown> };

const sleutels: Geval[] = [
  {
    naam: 'Edit: path relative to cwd',
    payload: (cwd) =>
      event(cwd, {
        tool_name: 'Edit',
        tool_use_id: 'tu1',
        tool_input: { file_path: `${cwd}/src/a.ts`, old_string: 'SECRET', new_string: 'x' },
      }),
    verwacht: { e: 'PreToolUse', tool: 'Edit', id: 'tu1', k: 'src/a.ts', b: 'step-3', a: 'hoofdsessie' },
  },
  {
    naam: 'Write: a path outside the repo becomes buiten-repo',
    payload: (cwd) => event(cwd, { tool_name: 'Write', tool_input: { file_path: '/etc/passwd', content: 'SECRET' } }),
    verwacht: { tool: 'Write', k: 'buiten-repo' },
  },
  {
    naam: 'MultiEdit: relative path',
    payload: (cwd) => event(cwd, { tool_name: 'MultiEdit', tool_input: { file_path: `${cwd}/docs/x.md`, edits: [] } }),
    verwacht: { tool: 'MultiEdit', k: 'docs/x.md' },
  },
  {
    naam: 'NotebookEdit: notebook_path',
    payload: (cwd) => event(cwd, { tool_name: 'NotebookEdit', tool_input: { notebook_path: `${cwd}/n.ipynb` } }),
    verwacht: { tool: 'NotebookEdit', k: 'n.ipynb' },
  },
  {
    naam: 'Read: relative path',
    payload: (cwd) => event(cwd, { tool_name: 'Read', tool_input: { file_path: `${cwd}/package.json` } }),
    verwacht: { tool: 'Read', k: 'package.json' },
  },
  {
    naam: 'Bash: first two words',
    payload: (cwd) => event(cwd, { tool_name: 'Bash', tool_input: { command: 'pnpm test:db --filter secret' } }),
    verwacht: { tool: 'Bash', k: 'pnpm test:db' },
  },
  {
    naam: 'Bash: git push without the rest',
    payload: (cwd) => event(cwd, { tool_name: 'Bash', tool_input: { command: 'git push origin main' } }),
    verwacht: { k: 'git push' },
  },
  {
    naam: 'Bash: a second word with a dash is left out',
    payload: (cwd) => event(cwd, { tool_name: 'Bash', tool_input: { command: 'rm -rf /tmp/x' } }),
    verwacht: { k: 'rm' },
  },
  {
    naam: 'Bash: a second word with other characters is left out',
    payload: (cwd) => event(cwd, { tool_name: 'Bash', tool_input: { command: 'curl "https://x?token=abc"' } }),
    verwacht: { k: 'curl' },
  },
  {
    naam: 'Bash: env assignment in front',
    payload: (cwd) => event(cwd, { tool_name: 'Bash', tool_input: { command: 'FOO=bar pnpm test' } }),
    verwacht: { k: 'env-toewijzing' },
  },
  {
    naam: 'mcp__: the tool name',
    payload: (cwd) => event(cwd, { tool_name: 'mcp__github__get_me', tool_input: { q: 'SECRET' } }),
    verwacht: { tool: 'mcp__github__get_me', k: 'mcp__github__get_me' },
  },
  {
    naam: 'other tool: empty key',
    payload: (cwd) => event(cwd, { tool_name: 'Grep', tool_input: { pattern: 'SECRET' } }),
    verwacht: { tool: 'Grep', k: '' },
  },
  {
    naam: 'agent_type becomes a',
    payload: (cwd) => event(cwd, { tool_name: 'Grep', agent_type: 'tester', tool_input: {} }),
    verwacht: { a: 'tester' },
  },
];

const bashGeheimen: [string, string, string[]][] = [
  ['echo hunter2 | sudo -S true', 'echo', ['hunter2']],
  ['printf secretpass', 'printf', ['secretpass']],
  ['htpasswd admin x', 'htpasswd', ['admin']],
  ['cd clientname-project', 'cd', ['clientname']],
  ['git push', 'git push', []],
  ['pnpm test:db', 'pnpm test:db', []],
  ['gh pr view 5', 'gh pr', []],
];

test.each(bashGeheimen)('Bash %j gives key %j without secrets', (command, sleutel, geheimen) => {
  const dir = tmp('meting-dir-');

  run(JSON.stringify(event(repo(null), { tool_name: 'Bash', tool_input: { command } })), { METING_DIR: dir });

  expect(regels(dir)).toMatchObject([{ k: sleutel }]);
  for (const geheim of geheimen) expect(readFileSync(path.join(dir, `${SESSIE}.jsonl`), 'utf8')).not.toContain(geheim);
});

test.each(sleutels)('$naam', ({ payload, verwacht }) => {
  const dir = tmp('meting-dir-');
  const cwd = repo('ref: refs/heads/step-3\n');

  const result = run(JSON.stringify(payload(cwd)), { METING_DIR: dir });

  expect({ status: result.status, stdout: result.stdout }).toStrictEqual({ status: 0, stdout: '' });
  expect(regels(dir)).toHaveLength(1);
  expect(regels(dir)[0]).toMatchObject(verwacht);
  expect(readFileSync(path.join(dir, `${SESSIE}.jsonl`), 'utf8')).not.toMatch(/SECRET|token=abc|FOO=bar|bar/);
});

test('line has ISO time, event and session', () => {
  const dir = tmp('meting-dir-');
  run(JSON.stringify(event(repo(null), { tool_name: 'Grep' })), { METING_DIR: dir });

  const [regel] = regels(dir);

  expect(regel).toMatchObject({ e: 'PreToolUse', s: SESSIE });
  expect(new Date(String(regel?.['t'])).toISOString()).toBe(regel?.['t']);
});

test.each([
  ['PermissionRequest', 'Bash'],
  ['PermissionDenied', 'Bash'],
  ['PostToolUse', 'Bash'],
  ['PostToolUseFailure', 'Bash'],
])('%s is logged with a key', (naam, tool) => {
  const dir = tmp('meting-dir-');
  const cwd = repo(null);

  run(JSON.stringify(event(cwd, { hook_event_name: naam, tool_name: tool, tool_input: { command: 'pnpm lint' } })), {
    METING_DIR: dir,
  });

  expect(regels(dir)).toMatchObject([{ e: naam, k: 'pnpm lint' }]);
});

test.each(['UserPromptSubmit', 'Stop', 'SessionEnd'])('%s: no k and no prompt text or answer', (naam) => {
  const dir = tmp('meting-dir-');
  const payload = event(repo(null), {
    hook_event_name: naam,
    prompt: 'MY-SECRET-PROMPT',
    last_assistant_message: 'MY-SECRET-ANSWER',
  });

  const result = run(JSON.stringify(payload), { METING_DIR: dir });
  const tekst = existsSync(path.join(dir, `${SESSIE}.jsonl`))
    ? readFileSync(path.join(dir, `${SESSIE}.jsonl`), 'utf8')
    : '';

  expect(result.status).toBe(0);
  expect(regels(dir)).toHaveLength(1);
  expect(regels(dir)[0]).toMatchObject({ e: naam });
  expect(regels(dir)[0]).not.toHaveProperty('k');
  expect(tekst).not.toMatch(/MY-SECRET|"prompt"|last_assistant_message/);
});

test('other events: write nothing, exit 0', () => {
  const dir = tmp('meting-dir-');

  const result = run(JSON.stringify(event(repo(null), { hook_event_name: 'SessionStart' })), { METING_DIR: dir });

  expect({ status: result.status, stdout: result.stdout, bestanden: readdirSync(dir) }).toStrictEqual({
    status: 0,
    stdout: '',
    bestanden: [],
  });
});

test('several events: one line per event, appended', () => {
  const dir = tmp('meting-dir-');
  const cwd = repo(null);

  for (const naam of ['PreToolUse', 'PostToolUse'])
    run(JSON.stringify(event(cwd, { hook_event_name: naam })), { METING_DIR: dir });

  expect(regels(dir).map((regel) => regel['e'])).toStrictEqual(['PreToolUse', 'PostToolUse']);
});

test.each([
  ['ref: refs/heads/feat/x-y\n', 'feat/x-y'],
  ['0123456789abcdef0123456789abcdef01234567\n', 'detached'],
  [null, 'onbekend'],
])('branch from .git/HEAD %j gives %s', (head, branch) => {
  const dir = tmp('meting-dir-');

  run(JSON.stringify(event(repo(head), { tool_name: 'Grep' })), { METING_DIR: dir });

  expect(regels(dir)).toMatchObject([{ b: branch }]);
});

test('session_id with odd characters: file onbekend.jsonl', () => {
  const dir = tmp('meting-dir-');

  const result = run(JSON.stringify({ session_id: '../../evil', cwd: repo(null), hook_event_name: 'Stop' }), {
    METING_DIR: dir,
  });

  expect({ status: result.status, bestanden: readdirSync(dir) }).toStrictEqual({
    status: 0,
    bestanden: ['onbekend.jsonl'],
  });
});

function zonderDir(cwd: string) {
  return run(JSON.stringify(event(cwd, { hook_event_name: 'Stop' })), { METING_DIR: '' });
}

test('without METING_DIR, plain repo: <cwd>/.git/agent-meting/<sessie>.jsonl', () => {
  const cwd = repo('ref: refs/heads/step-3\n');

  const result = zonderDir(cwd);

  expect(result).toStrictEqual({ status: 0, stdout: '' });
  expect(regels(path.join(cwd, '.git', 'agent-meting'))).toMatchObject([{ e: 'Stop', b: 'step-3' }]);
});

test('without METING_DIR, worktree with gitdir and commondir: in the common dir', () => {
  const hoofd = tmp('meting-main-');
  const gitdir = path.join(hoofd, '.git', 'worktrees', 'wt');
  mkdirSync(gitdir, { recursive: true });
  writeFileSync(path.join(gitdir, 'commondir'), '../..\n');
  writeFileSync(path.join(gitdir, 'HEAD'), 'ref: refs/heads/wt-branch\n');
  const cwd = tmp('meting-wt-');
  writeFileSync(path.join(cwd, '.git'), `gitdir: ${gitdir}\n`);

  const result = zonderDir(cwd);

  expect(result).toStrictEqual({ status: 0, stdout: '' });
  expect(regels(path.join(hoofd, '.git', 'agent-meting'))).toMatchObject([{ e: 'Stop', b: 'wt-branch' }]);
});

test('without METING_DIR and without .git: nothing written, exit 0', () => {
  const cwd = tmp('meting-nogit-');

  const result = zonderDir(cwd);

  expect({ ...result, bestanden: readdirSync(cwd) }).toStrictEqual({ status: 0, stdout: '', bestanden: [] });
});

test.each([
  ['empty stdin', ''],
  ['invalid json', 'not json'],
  ['json but not an object', '[1,2]'],
  ['empty payload', '{}'],
  ['unknown event', JSON.stringify({ session_id: SESSIE, hook_event_name: 'Doesnotexist' })],
  ['missing fields', JSON.stringify({ hook_event_name: 'PreToolUse' })],
  ['tool_input of the wrong type', JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'Edit', tool_input: 5 })],
])('fail-open: %s gives exit 0 without stdout', (_naam, input) => {
  const dir = tmp('meting-dir-');

  expect(run(input, { METING_DIR: dir })).toStrictEqual({ status: 0, stdout: '' });
});

test('fail-open: an unwritable directory gives exit 0 without stdout', () => {
  const blok = path.join(tmp('meting-blok-'), 'file');
  writeFileSync(blok, 'not a directory');

  const result = run(JSON.stringify(event(repo(null), { hook_event_name: 'Stop' })), {
    METING_DIR: path.join(blok, 'sub'),
  });

  expect(result).toStrictEqual({ status: 0, stdout: '' });
  expect(existsSync(path.join(root, 'rails/hooks/meting.mjs'))).toBe(true);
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
])('cwd in a subdirectory: %s relative to the repo root', (_naam, pad, sleutel) => {
  const dir = tmp('meting-dir-');
  const { root: repoRoot, sub } = subRepo();

  run(JSON.stringify(event(sub, { tool_name: 'Edit', tool_input: { file_path: pad(repoRoot) } })), { METING_DIR: dir });

  expect(regels(dir)).toMatchObject([{ k: sleutel, b: 'step-3' }]);
});

test.each(['git push --dry-run', 'git push -n', 'git push origin main --dry-run'])(
  'Bash %j: fixed label git push --dry-run, no other arguments',
  (command) => {
    const dir = tmp('meting-dir-');

    run(JSON.stringify(event(repo(null), { tool_name: 'Bash', tool_input: { command } })), { METING_DIR: dir });

    expect(regels(dir)).toMatchObject([{ k: 'git push --dry-run' }]);
    expect(readFileSync(path.join(dir, `${SESSIE}.jsonl`), 'utf8')).not.toContain('origin');
  },
);

test.each(['__proto__', 'constructor'])('branch name %s in .git/HEAD: logged as usual, exit 0', (naam) => {
  const dir = tmp('meting-dir-');

  const result = run(JSON.stringify(event(repo(`ref: refs/heads/${naam}\n`), { tool_name: 'Grep' })), {
    METING_DIR: dir,
  });

  expect(result.status).toBe(0);
  expect(regels(dir)).toMatchObject([{ b: naam }]);
});

// Metrics per mode: `m` = permission_mode from the payload, letters only; otherwise left out.
test.each(['default', 'auto', 'acceptEdits', 'plan', 'bypassPermissions'])('permission_mode %s becomes m', (modus) => {
  const dir = tmp('meting-dir-');

  run(JSON.stringify(event(repo(null), { tool_name: 'Grep', permission_mode: modus })), { METING_DIR: dir });

  expect(regels(dir)).toMatchObject([{ m: modus }]);
});

test.each([
  ['with a dash', 'accept-edits'],
  ['with a space', 'auto mode'],
  ['with a digit', 'auto2'],
  ['with a path', '../../etc'],
  ['empty', ''],
  ['not a string', 5],
  ['null', null],
])('permission_mode %s: m is missing', (_naam, modus) => {
  const dir = tmp('meting-dir-');

  run(JSON.stringify(event(repo(null), { tool_name: 'Grep', permission_mode: modus })), { METING_DIR: dir });

  expect(regels(dir)).toHaveLength(1);
  expect(regels(dir)[0]).not.toHaveProperty('m');
});

test('without permission_mode: no m', () => {
  const dir = tmp('meting-dir-');

  run(JSON.stringify(event(repo(null), { tool_name: 'Grep' })), { METING_DIR: dir });

  expect(regels(dir)).toHaveLength(1);
  expect(regels(dir)[0]).not.toHaveProperty('m');
});

test('m is logged for a PermissionRequest and for UserPromptSubmit too', () => {
  const dir = tmp('meting-dir-');
  const cwd = repo(null);

  for (const naam of ['PermissionRequest', 'UserPromptSubmit'])
    run(JSON.stringify(event(cwd, { hook_event_name: naam, tool_name: 'Bash', permission_mode: 'auto' })), {
      METING_DIR: dir,
    });

  expect(regels(dir)).toMatchObject([{ m: 'auto' }, { m: 'auto' }]);
});

// --- schaduwmodus/AC-11: schaduwRegel (spec docs/template/specs/schaduwmodus.md) ---------------------------------------

type SchaduwRegel = (payload: unknown, controle: unknown, nu: Date) => Record<string, unknown> | null;

async function laadSchaduwRegel(): Promise<SchaduwRegel> {
  const mod: unknown = await import(pathToFileURL(path.join(root, 'rails/hooks/lib/meting.mjs')).href);
  const fn: unknown = typeof mod === 'object' && mod !== null ? Reflect.get(mod, 'schaduwRegel') : undefined;
  expect(typeof fn, 'rails/hooks/lib/meting.mjs does not export schaduwRegel (spec schaduwmodus)').toBe('function');
  return (payload, controle, nu) => {
    const uit: unknown = Reflect.apply(unsafeCast<(...args: unknown[]) => unknown>(fn, 'checked above'), undefined, [
      payload,
      controle,
      nu,
    ]);
    return isRecord(uit) ? uit : null;
  };
}

const NU = new Date('2026-11-22T10:00:00.000Z');

test('schaduwmodus/AC-11: schaduwRegel gives e Schaduw, c and only the command prefix as k', async () => {
  const schaduwRegel = await laadSchaduwRegel();
  const cwd = repo('ref: refs/heads/feat-x\n');
  const payload = {
    hook_event_name: 'PostToolUse',
    session_id: SESSIE,
    cwd,
    tool_name: 'Bash',
    tool_input: { command: 'git push --force origin secret-token-123' },
  };

  const uit = schaduwRegel(payload, 'trial', NU);

  expect(uit).toEqual({
    t: NU.toISOString(),
    e: 'Schaduw',
    s: SESSIE,
    b: 'feat-x',
    a: 'hoofdsessie',
    c: 'trial',
    k: 'git push',
  });
  expect(JSON.stringify(uit)).not.toContain('secret');
});

test.each(['', 'Capital', '1starts-with-digit', 'has space', 'a'.repeat(65), 42, null, undefined])(
  'schaduwmodus/AC-11: an invalid check %j gives null',
  async (controle) => {
    const schaduwRegel = await laadSchaduwRegel();
    const payload = {
      hook_event_name: 'PostToolUse',
      session_id: SESSIE,
      cwd: repo(null),
      tool_name: 'Bash',
      tool_input: { command: 'ls' },
    };
    expect(schaduwRegel(payload, controle, NU)).toBeNull();
  },
);

test('schaduwmodus/AC-11: a payload with hook_event_name Schaduw gives null, also in regel()', async () => {
  const schaduwRegel = await laadSchaduwRegel();
  const payload = {
    hook_event_name: 'Schaduw',
    session_id: SESSIE,
    cwd: repo(null),
    tool_name: 'Bash',
    tool_input: { command: 'ls' },
  };
  expect(schaduwRegel(payload, 'trial', NU)).toBeNull();
  const lib = unsafeCast<{ regel: (p: unknown, n: Date) => unknown }>(
    await import(pathToFileURL(path.join(root, 'rails/hooks/lib/meting.mjs')).href),
    'dynamic import of the existing export regel',
  );
  expect(lib.regel(payload, NU)).toBeNull();
});

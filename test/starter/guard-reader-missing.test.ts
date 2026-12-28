import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, symlinkSync } from 'node:fs';
import path from 'node:path';
import { afterAll, describe, expect, test } from 'vitest';
import { commitAll, git, ROOT, tempDir, write } from '../support/schema-from-ci.ts';

// Spec guard-one-reader, AC-10, AC-11 and AC-14: the guard as a process in a throwaway app, with its reader in place,
// missing or broken, and started through a link. Every command is only judged by the guard, never run.

const REFUSED =
  'guard: the reader of the guard (.claude/hooks/lib/shell-exact.mjs) is missing or does not work, so no command is read: every command is refused. Route: the owner runs git restore --staged --worktree .claude/hooks in a terminal of their own (#12)\n';
const LESSON = 'pnpm issue:leerpunt create .pr-text/a .pr-text/b --opens-app=no';
const READER = '.claude/hooks/lib/shell-exact.mjs';
/** Its own bound: a reader that never finishes loading must not hold the run. */
const PROCESS_TIMEOUT = 10_000;

const source = (name: string): string => readFileSync(path.join(ROOT, name), 'utf8');

const made: string[] = [];
afterAll(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** A throwaway app with the guard of the starter; `reader` is the text of its reader file, null for none. */
function appWith(reader: string | null): { base: string; app: string } {
  const base = tempDir('guard-reader-');
  made.push(base);
  const app = path.join(base, 'app');
  mkdirSync(app);
  git(app, 'init', '-q', '-b', 'feat/x');
  write(app, '.claude/hooks/guard.mjs', source('starter/hooks/guard.mjs'));
  write(app, '.claude/hooks/lib/real.mjs', source('starter/hooks/lib/shell-exact.mjs'));
  if (reader !== null) write(app, READER, reader);
  write(app, 'README.md', 'app\n');
  commitAll(app);
  return { base, app };
}

const inPlace = (): string => source('starter/hooks/lib/shell-exact.mjs');

/** A reader that changes the tokens of the real one. */
const changed = (without: string): string =>
  [
    "import { readExactly as real } from './real.mjs';",
    'export function readExactly(script) {',
    '  const found = real(script);',
    `  return { ...found, tokens: found.tokens.map(({ ${without}, ...token }) => (${without === '_' ? '{ ...token, _ }' : 'token'})) };`,
    '}',
  ].join('\n');

interface Call {
  readonly tool: string;
  readonly input: Record<string, unknown>;
}

const bash = (command: string): Call => ({ tool: 'Bash', input: { command } });
const LS = bash('ls');

/** `from`: the folder and the guard file that the hook is started with. */
function hook({ tool, input }: Call, app: string, from: { cwd: string; guard: string } | null = null) {
  const { cwd, guard } = from ?? { cwd: app, guard: path.join(app, '.claude/hooks/guard.mjs') };
  const ran = spawnSync(process.execPath, [guard], {
    cwd,
    encoding: 'utf8',
    input: JSON.stringify({ tool_name: tool, tool_input: input, cwd }),
    env: { HOME: path.dirname(app), PATH: '/usr/bin:/bin', TMPDIR: '/tmp' },
    timeout: PROCESS_TIMEOUT,
  });
  return { status: ran.status, stdout: ran.stdout, stderr: ran.stderr };
}

const ALLOWED = { status: 0, stdout: '', stderr: '' };
const NO_READER = { status: 2, stdout: '', stderr: REFUSED };
const ASK_JSON: unknown = expect.stringContaining('"permissionDecision":"ask"');
const asks = { status: 0, stdout: ASK_JSON, stderr: '' };

const BROKEN = [
  { state: 'missing', reader: null },
  { state: 'empty', reader: '' },
  { state: 'with a syntax error', reader: 'export function readExactly( {\n' },
  { state: 'that throws while it loads', reader: "throw new Error('broken');\nexport function readExactly() {}\n" },
  { state: 'without readExactly', reader: 'export const other = 1;\n' },
  { state: 'whose tokens have no at and end', reader: changed('at, end') },
  { state: 'whose tokens have no raw', reader: changed('raw') },
  { state: 'whose delimiter has no body', reader: changed('body') },
];

describe('guard-one-reader/AC-10 with the reader in place', () => {
  test.each([
    { state: 'as it ships', reader: inPlace },
    // The same wrapper as in the broken cases, but it takes nothing away.
    { state: 'behind a wrapper that changes nothing', reader: () => changed('_') },
  ])('guard-one-reader/AC-10 a reader $state: ls is allowed', ({ reader }) => {
    expect(hook(LS, appWith(reader()).app)).toStrictEqual(ALLOWED);
  });
});

describe('guard-one-reader/AC-10 a reader that does not work refuses every command', () => {
  test.each(BROKEN)('guard-one-reader/AC-10 a reader $state', ({ reader }) => {
    const { app } = appWith(reader);

    expect(hook(LS, app)).toStrictEqual(NO_READER);
    expect(hook(bash(LESSON), app)).toStrictEqual(NO_READER);
    // Before any other rule on commands: no second line beside it.
    expect(hook(bash('git push origin main'), app)).toStrictEqual(NO_READER);
  });

  test('guard-one-reader/AC-10 a reader that never finishes loading: exit 2, for every tool', () => {
    const { app } = appWith('await new Promise(() => {});\nexport function readExactly() {}\n');

    expect(hook(LS, app).status).toBe(2);
    expect(hook({ tool: 'Read', input: { file_path: path.join(app, 'README.md') } }, app).status).toBe(2);
  }, 30_000);

  test('guard-one-reader/AC-10 a script that imports the guard gets the refusal too', () => {
    const { app } = appWith(null);
    const script = [
      `const { decide } = await import(${JSON.stringify(path.join(app, '.claude/hooks/guard.mjs'))});`,
      `const env = { root: '/repo', cwd: '/repo', tmp: '/tmp/t', migrations: () => [], branch: () => 'feat/x' };`,
      `const out = decide({ tool_name: 'Bash', tool_input: { command: 'ls' } }, env);`,
      'process.stdout.write(JSON.stringify(out));',
    ].join('\n');
    const ran = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
      cwd: app,
      encoding: 'utf8',
      timeout: PROCESS_TIMEOUT,
    });

    expect({ status: ran.status, stderr: ran.stderr }).toStrictEqual({ status: 0, stderr: '' });
    expect(JSON.parse(ran.stdout)).toStrictEqual({ deny: [REFUSED.slice('guard: '.length, -1)], ask: [] });
  });
});

describe('guard-one-reader/AC-11 without the reader the other tools keep their rules', () => {
  const fileCall = (tool: string, app: string, file: string): Call => ({
    tool,
    input: { file_path: path.join(app, file) },
  });

  test('guard-one-reader/AC-11 a Read of README.md is allowed and a Read of .env is refused', () => {
    const { app } = appWith(null);

    expect(hook(fileCall('Read', app, 'README.md'), app)).toStrictEqual(ALLOWED);
    const env = hook(fileCall('Read', app, '.env'), app);
    expect(env.status).toBe(2);
    expect(env.stderr).toBe('guard: secrets and .env files are not read (#1)\n');
  });

  test.each(['Edit', 'Write'])('guard-one-reader/AC-11 %s of the reader file asks', (tool) => {
    const { app } = appWith(null);

    expect(hook(fileCall(tool, app, READER), app)).toStrictEqual(asks);
  });

  test('guard-one-reader/AC-11 with the file put back, ls is allowed', () => {
    const { app } = appWith(null);
    write(app, READER, inPlace());

    expect(hook(LS, app)).toStrictEqual(ALLOWED);
  });
});

const LINKS = [
  {
    through: 'a folder that is a link to the app',
    from: (base: string) => {
      symlinkSync('app', path.join(base, 'linked'));
      const cwd = path.join(base, 'linked');
      return { cwd, guard: path.join(cwd, '.claude/hooks/guard.mjs') };
    },
  },
  {
    through: 'a link to guard.mjs itself',
    from: (base: string) => {
      symlinkSync('app/.claude/hooks/guard.mjs', path.join(base, 'guard.mjs'));
      return { cwd: path.join(base, 'app'), guard: path.join(base, 'guard.mjs') };
    },
  },
];

const PUSH_REFUSED = {
  status: 2,
  stdout: '',
  stderr: 'guard: push to main is refused: use a branch and a pull request (#7)\n',
};

describe('guard-one-reader/AC-14 started through a link the guard gives the same verdicts', () => {
  test.each(LINKS)('guard-one-reader/AC-14 through $through', ({ from }) => {
    const { base, app } = appWith(inPlace());
    const linked = from(base);

    expect(hook(bash('git push origin main'), app, linked)).toStrictEqual(PUSH_REFUSED);
    expect(hook(LS, app, linked)).toStrictEqual(ALLOWED);
  });

  test.each(LINKS)('guard-one-reader/AC-14 through $through, without the reader file', ({ from }) => {
    const { base, app } = appWith(null);

    expect(hook(LS, app, from(base))).toStrictEqual(NO_READER);
  });
});

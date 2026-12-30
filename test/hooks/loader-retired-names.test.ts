// english-conversion-contract/AC-6: an anchor with this PR and a branch whose stubs ask for an old hook name. Each
// prints the line of today for a hook that is not found. The branch is one from before the rename, so its stubs run its
// own old loader; that loader is read from history, because the files leave the tree. The hooks on main of the temporary
// repository carry the file names of `rails/hooks/` in this worktree, so no rule of a real hook is involved.
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { GIT_ENV } from '../support/git-env.ts';

const ROOT = path.join(import.meta.dirname, '../..');
// The last commit that holds the old loader (on main since PR 2).
const OLD_LOADER = 'c8911b4394ca843dd6adcbcdf50b453dcfe6e29a:.claude/hooks/laden.mjs';

interface Ask {
  readonly hook: string;
  readonly closed: boolean;
  readonly args: readonly string[];
}

// Exit 2: the role gate, the workflow gates and session start.
const BLOCKED: readonly Ask[] = [
  { hook: 'rolhek', closed: true, args: [] },
  { hook: 'werkstraat', closed: true, args: ['post-edit'] },
  { hook: 'werkstraat', closed: true, args: ['stop'] },
  { hook: 'werkstraat', closed: true, args: ['subagent-stop'] },
  { hook: 'werkstraat', closed: true, args: ['session-start'] },
];
// Exit 0: metrics, notification and status line.
const SILENT: readonly Ask[] = [
  { hook: 'meting', closed: false, args: [] },
  { hook: 'melding', closed: false, args: [] },
  { hook: 'statusregel', closed: false, args: [] },
];

// The same loader and anchor with a name that main has: a broken setup would give the line of a missing hook too.
const CONTROL: Ask = { hook: 'role-gate', closed: true, args: [] };

const dirs: string[] = [];
let checkout = '';

function tmp(prefix: string): string {
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), prefix)));
  dirs.push(dir);
  return dir;
}

function git(cwd: string, ...args: string[]): string {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, ...GIT_ENV } });
  if (result.status !== 0) throw new Error(`git ${args.join(' ')}: ${result.stderr}`);
  return result.stdout;
}

function write(file: string, content: string): void {
  mkdirSync(path.dirname(path.join(checkout, file)), { recursive: true });
  writeFileSync(path.join(checkout, file), content);
}

const mainHooks = (): string[] => readdirSync(path.join(ROOT, 'rails/hooks')).filter((name) => name.endsWith('.mjs'));

beforeAll(() => {
  const loader = git(ROOT, 'show', OLD_LOADER);
  checkout = tmp('retired-loader-repo-');
  git(checkout, 'init', '-q', '-b', 'main');
  for (const file of mainHooks()) write(`rails/hooks/${file}`, `process.stdout.write('ran ${file}');\n`);
  write('.gitignore', '.claude/\n');
  git(checkout, 'add', '-A');
  git(checkout, 'commit', '-q', '-m', 'hooks of main');
  const bare = tmp('retired-loader-bare-');
  git(bare, 'init', '-q', '--bare', '-b', 'main');
  git(checkout, 'remote', 'add', 'origin', bare);
  git(checkout, 'push', '-q', 'origin', 'main');
  write('.claude/hooks/laden.mjs', loader);
  for (const { hook, closed } of [...BLOCKED, ...SILENT, CONTROL])
    write(`.claude/hooks/${hook}.mjs`, `import { draai } from './laden.mjs';\ndraai('${hook}', ${String(closed)});\n`);
  write('.claude/hooks/.cache/main', git(checkout, 'rev-parse', 'HEAD').trim());
});

afterAll(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function run({ hook, args }: Ask): { status: number | null; stdout: string; stderr: string } {
  const env: NodeJS.ProcessEnv = { ...process.env, ...GIT_ENV };
  delete env['RAILS_ANKER'];
  delete env['RAILS_ANCHOR'];
  delete env['CLAUDE_CODE_REMOTE'];
  const result = spawnSync(process.execPath, [path.join(checkout, `.claude/hooks/${hook}.mjs`), ...args], {
    cwd: checkout,
    env,
    input: '{}',
    encoding: 'utf8',
  });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

const notFound = (hook: string): string =>
  `hook ${hook} (ADR 0045): no valid anchor with rails/hooks/${hook}.mjs; a new session with network records it`;

describe('english-conversion-contract/AC-6: an old stub finds no hook on main', () => {
  test('english-conversion-contract/AC-6: main has its hooks, so the cases are not empty', () => {
    expect(mainHooks()).toEqual(
      expect.arrayContaining(['metrics.mjs', 'notification.mjs', 'role-gate.mjs', 'status-line.mjs', 'workflow.mjs']),
    );
  });

  test('english-conversion-contract/AC-6: the same loader runs a hook that main has', () => {
    expect(run(CONTROL)).toStrictEqual({ status: 0, stdout: 'ran role-gate.mjs', stderr: '' });
  });

  test.each(BLOCKED)('english-conversion-contract/AC-6: old name $hook $args exits 2 with the line', (ask) => {
    const ran = run(ask);
    expect(ran.stderr.trim(), `old hook name ${ask.hook} still runs: ${ran.stdout}`).toBe(
      `${notFound(ask.hook)}; the hook fails closed`,
    );
    expect([ran.status, ran.stdout]).toStrictEqual([2, '']);
  });

  test.each(SILENT)('english-conversion-contract/AC-6: old name $hook exits 0 with the line', (ask) => {
    const ran = run(ask);
    expect(ran.stderr.trim(), `old hook name ${ask.hook} still runs: ${ran.stdout}`).toBe(notFound(ask.hook));
    expect([ran.status, ran.stdout]).toStrictEqual([0, '']);
  });

  test('english-conversion-contract/AC-6: old toolchain repair werkstraat toolchain-herstel exits 0', () => {
    const ran = run({ hook: 'werkstraat', closed: true, args: ['toolchain-herstel'] });
    expect(ran.stdout.trim(), 'old hook name werkstraat still runs').toBe(
      '! toolchain-herstel not started (ADR 0045): no valid anchor with rails/hooks/werkstraat.mjs; ' +
        'a new session with network records it',
    );
    expect([ran.status, ran.stderr]).toStrictEqual([0, '']);
  });
});

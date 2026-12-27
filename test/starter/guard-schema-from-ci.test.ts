import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { z } from 'zod';
import { decide } from '../../starter/hooks/guard.mjs';
import { commitAll, git, ROOT, tempDir, write } from '../support/schema-from-ci.ts';

// Spec kit-schema-from-ci, "Running it without a question" (ADR 0131): only the bare `pnpm schema:from-ci` passes the
// guard and runs outside the sandbox.
const env = {
  root: '/repo',
  cwd: '/repo',
  tmp: '/tmp/t',
  migrations: () => ['db/migrations/20260101000000_init.sql'],
  branch: () => 'feat/x',
  ownRoot: () => true,
};

function verdict(command: string, role?: string) {
  const out = decide(
    { tool_name: 'Bash', tool_input: { command }, ...(role === undefined ? {} : { agent_type: role }) },
    env,
  );
  if (out.deny.length > 0) return 'deny';
  return out.ask.length > 0 ? 'ask' : 'allow';
}

describe('the guard of the starter and schema:from-ci', () => {
  test.each([
    { who: 'the main session', role: undefined },
    { who: 'the developer', role: 'developer' },
  ])('kit-schema-from-ci/AC-36: pnpm schema:from-ci passes without a question for $who', ({ role }) => {
    expect(verdict('pnpm schema:from-ci', role)).toBe('allow');
  });

  test.each(['tester', 'reviewer'])('kit-schema-from-ci/AC-37: pnpm schema:from-ci is refused to the %s', (role) => {
    expect(verdict('pnpm schema:from-ci', role)).toBe('deny');
  });

  // The shell keeps a no-break space in the word; trim() would not.
  test('kit-schema-from-ci/AC-40: a no-break space behind it asks, a line end does not', () => {
    expect(verdict('pnpm schema:from-ci\u00A0')).toBe('ask');
    expect(verdict('pnpm schema:from-ci\n')).toBe('allow');
  });

  test.each([
    'pnpm schema:from-ci 5',
    'pnpm run schema:from-ci',
    'npm run schema:from-ci',
    'yarn schema:from-ci',
    'pnpm schema:from-ci > src/x.ts',
    'pnpm schema:from-ci | cat',
    'git status && pnpm schema:from-ci',
    'TZ=x pnpm schema:from-ci',
    'timeout 5 pnpm schema:from-ci',
    './pnpm schema:from-ci',
  ])('kit-schema-from-ci/AC-40: %s asks', (command) => {
    // The neighbour shows that the question is about this script, not about the form.
    expect(verdict(command.replace('schema:from-ci', 'lint').replace(/ 5$/, ''))).toBe('allow');
    expect(verdict(command)).toBe('ask');
  });
});

// Through the real process: which repository a folder belongs to is read from git, not given by the test.
describe('the folder in which the bare command passes', () => {
  let dir = '';
  beforeAll(() => {
    dir = tempDir('guard-schema-from-ci-');
    for (const repo of ['app', 'app/clone']) {
      mkdirSync(path.join(dir, repo), { recursive: true });
      git(path.join(dir, repo), 'init', '-q', '-b', 'main');
    }
    const guard = readFileSync(path.join(ROOT, 'starter/hooks/guard.mjs'), 'utf8');
    write(path.join(dir, 'app'), '.claude/hooks/guard.mjs', guard);
    // CHANGED (guard-one-reader, "Tests that change"): the guard imports its reader from lib/, so the copy gets it too.
    const reader = 'hooks/lib/shell-exact.mjs';
    write(path.join(dir, 'app'), `.claude/${reader}`, readFileSync(path.join(ROOT, 'starter', reader), 'utf8'));
    write(path.join(dir, 'app'), '.gitignore', 'clone\n');
    write(path.join(dir, 'app'), 'sub/a.txt', 'a\n');
    write(path.join(dir, 'plain'), 'a.txt', 'a\n');
    commitAll(path.join(dir, 'app'));
    write(path.join(dir, 'app'), 'pointer/.git', 'gitdir: ../.git\n');
    git(path.join(dir, 'app'), 'worktree', 'add', '-q', '--detach', '../linked');
  });
  afterAll(() => {
    if (dir !== '') rmSync(dir, { recursive: true, force: true });
  });

  test.each([
    { where: 'the root of the app', folder: 'app', asks: false },
    { where: 'a linked worktree of the app', folder: 'linked', asks: false },
    { where: 'a subfolder', folder: 'app/sub', asks: true },
    { where: 'a repository cloned inside the app', folder: 'app/clone', asks: true },
    { where: 'a folder with a .git file that points to the app', folder: 'app/pointer', asks: true },
    { where: 'a folder outside git', folder: 'plain', asks: true },
    { where: 'a subfolder, with GIT_DIR and GIT_WORK_TREE set', folder: 'app/sub', asks: true, inGit: true },
  ])('kit-schema-from-ci/AC-42: the bare command in $where', ({ folder, asks, inGit }) => {
    const cwd = path.join(dir, folder);
    const gitEnv = inGit === true ? { GIT_DIR: path.join(dir, 'app/.git'), GIT_WORK_TREE: cwd } : {};
    const run = (command: string) =>
      spawnSync(process.execPath, [path.join(dir, 'app/.claude/hooks/guard.mjs')], {
        cwd,
        encoding: 'utf8',
        input: JSON.stringify({ tool_name: 'Bash', tool_input: { command }, cwd }),
        env: { HOME: dir, PATH: '/usr/bin:/bin', TMPDIR: '/tmp', ...gitEnv },
      });
    // The neighbour shows that the folder itself is no reason for a question.
    expect(run('pnpm lint')).toMatchObject({ status: 0, stdout: '', stderr: '' });

    const result = run('pnpm schema:from-ci');
    expect({ status: result.status, stderr: result.stderr }).toStrictEqual({ status: 0, stderr: '' });
    expect(result.stdout.includes('"permissionDecision":"ask"')).toBe(asks);
    expect(result.stdout === '').toBe(!asks);
  });
});

describe('the settings of the starter and schema:from-ci', () => {
  test('kit-schema-from-ci/AC-38: one excluded command and one allow rule name it, both without *', () => {
    const settings = z
      .looseObject({
        permissions: z.looseObject({ allow: z.array(z.string()) }),
        sandbox: z.looseObject({ excludedCommands: z.array(z.string()) }),
      })
      .parse(JSON.parse(readFileSync(path.join(import.meta.dirname, '../../starter/.claude/settings.json'), 'utf8')));
    const named = (entries: string[]) => entries.filter((entry) => entry.includes('schema:from-ci'));

    expect(named(settings.sandbox.excludedCommands)).toStrictEqual(['pnpm schema:from-ci']);
    expect(named(settings.permissions.allow)).toStrictEqual(['Bash(pnpm schema:from-ci)']);
    // Nor a wider entry that covers it, such as `pnpm *`.
    const wide = [...settings.sandbox.excludedCommands, ...settings.permissions.allow].filter((entry) =>
      /^(?:Bash\()?(?:\*|pnpm(?: s[\w:-]*)? ?:?\*)/.test(entry),
    );
    expect(wide).toStrictEqual([]);
  });
});

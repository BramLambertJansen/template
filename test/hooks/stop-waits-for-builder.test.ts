import { spawnSync } from 'node:child_process';
import { mkdtempSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { stop, subagentStop } from '../../rails/hooks/lib/werkstraat.mjs';

// Spec stop-waits-for-builder: the Stop of the main session checks nothing while a developer or tester still works in
// the background. SubagentStop does not change.

// An entry of `background_tasks` as Claude Code sends it; only a subagent has `agent_type`.
function task(type: string, agentType?: string) {
  const entry = { id: `${type}-${agentType ?? 'x'}`, type, status: 'running', description: 'background work' };
  return agentType === undefined ? entry : { ...entry, agent_type: agentType };
}

const DEVELOPER = task('subagent', 'developer');
const TESTER = task('subagent', 'tester');

function fakeDeps(options: { failing?: readonly string[] } = {}) {
  const calls: string[] = [];
  const changedCalls: string[] = [];
  const remembered: string[] = [];
  return {
    calls,
    changedCalls,
    remembered,
    deps: {
      run: (command: string, args: readonly string[]) => {
        const line = [command, ...args].join(' ');
        calls.push(line);
        const failed = (options.failing ?? []).some((part) => line.includes(part));
        return { code: failed ? 1 : 0, output: failed ? `error in ${line}` : '' };
      },
      changed: () => {
        changedCalls.push('changed');
        return ['src/a.ts'];
      },
      read: () => null,
      onthoud: (key: string) => {
        if (remembered.includes(key)) return false;
        remembered.push(key);
        return true;
      },
    },
  };
}

const redTypecheck = () => fakeDeps({ failing: ['tsc'] });

const CHECKS = [
  'pnpm exec tsc -b',
  'pnpm exec eslint --max-warnings 0 --no-warn-ignored src/a.ts',
  'pnpm exec vitest related --run --project unit --project web src/a.ts',
];

function reason(result: { stdout?: string }): string {
  if (result.stdout === undefined) return '';
  const parsed: unknown = JSON.parse(result.stdout);
  return typeof parsed === 'object' && parsed !== null && 'reason' in parsed ? String(parsed.reason) : '';
}

const stopPayload = (backgroundTasks: unknown) => ({
  hook_event_name: 'Stop',
  session_id: 's1',
  stop_hook_active: false,
  background_tasks: backgroundTasks,
});

test.each([
  { name: 'developer', tasks: [DEVELOPER] },
  { name: 'tester', tasks: [TESTER] },
  {
    name: 'developer after a reviewer, a shell task and a null entry',
    tasks: [task('subagent', 'reviewer'), task('shell'), null, DEVELOPER],
  },
])('stop-waits-for-builder/AC-1: a builder entry ($name): stop checks nothing', ({ tasks }) => {
  const fake = redTypecheck();

  const result = stop(stopPayload(tasks), fake.deps);

  expect({ result, run: fake.calls, changed: fake.changedCalls }).toStrictEqual({ result: {}, run: [], changed: [] });
});

test('stop-waits-for-builder/AC-2: the docs-drift reminder is not used up by the pause and comes at the next stop', () => {
  const fake = fakeDeps();

  const paused = stop(stopPayload([DEVELOPER]), fake.deps);

  expect({ result: paused, remembered: fake.remembered }).toStrictEqual({ result: {}, remembered: [] });
  expect(reason(stop(stopPayload([]), fake.deps))).toContain('docs-drift');
});

test.each([
  { name: 'empty list', tasks: [] },
  { name: 'subagent reviewer', tasks: [task('subagent', 'reviewer')] },
  { name: 'subagent general-purpose', tasks: [task('subagent', 'general-purpose')] },
  { name: 'subagent without agent_type', tasks: [task('subagent')] },
  { name: 'shell', tasks: [task('shell')] },
  { name: 'monitor', tasks: [task('monitor')] },
  { name: 'teammate with agent_type developer', tasks: [task('teammate', 'developer')] },
])('stop-waits-for-builder/AC-3: no builder entry ($name): stop checks and blocks', ({ tasks }) => {
  const fake = redTypecheck();

  const result = stop(stopPayload(tasks), fake.deps);

  expect(reason(result)).toContain('✗ typecheck');
  expect(fake.calls).toStrictEqual(CHECKS);
});

test.each([
  { name: 'missing', payload: { hook_event_name: 'Stop', session_id: 's1', stop_hook_active: false } },
  { name: 'null', payload: stopPayload(null) },
  { name: 'a string', payload: stopPayload('developer') },
  { name: 'a single object in the shape of a builder entry', payload: stopPayload(DEVELOPER) },
  { name: 'a list of null, a string and a number', payload: stopPayload([null, 'developer', 1]) },
])('stop-waits-for-builder/AC-4: unreadable background_tasks ($name): stop checks and blocks', ({ payload }) => {
  const fake = redTypecheck();

  expect(reason(stop(payload, fake.deps))).toContain('✗ typecheck');
  expect(fake.calls).toStrictEqual(CHECKS);
});

// The developer shares its feedback with `stop`: a condition there instead of in `stop` would skip its own check.
test.each(['developer', 'tester', 'reviewer'])(
  'stop-waits-for-builder/AC-5: subagent-stop of the %s still blocks while a builder runs',
  (role) => {
    const payload = {
      hook_event_name: 'SubagentStop',
      agent_type: role,
      stop_hook_active: false,
      last_assistant_message: 'done',
    };
    const without = redTypecheck();
    const expected = subagentStop(payload, without.deps);
    expect(reason(expected)).not.toBe('');

    for (const entry of [DEVELOPER, TESTER]) {
      const withEntry = redTypecheck();
      const result = subagentStop({ ...payload, background_tasks: [entry] }, withEntry.deps);

      expect({ result, calls: withEntry.calls }).toStrictEqual({ result: expected, calls: without.calls });
    }
  },
);

describe('the real script', () => {
  const root = process.cwd();

  // Shape of `tempRepo` plus `withTypecheck` in werkstraat-script.test.ts: a real tsc via the node_modules of this repo.
  function repoWithTypeError(): string {
    const dir = mkdtempSync(path.join(tmpdir(), 'werkstraat-waits-'));
    const git = (...args: string[]) =>
      spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { cwd: dir });
    writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'tmp' }));
    git('init', '-b', 'worktree-branch');
    git('add', '.');
    git('commit', '-m', 'init');
    writeFileSync(
      path.join(dir, 'tsconfig.json'),
      JSON.stringify({ compilerOptions: { strict: true, noEmit: true }, include: ['*.ts'] }),
    );
    symlinkSync(path.join(root, 'node_modules'), path.join(dir, 'node_modules'));
    writeFileSync(path.join(dir, 'new.ts'), 'export const x: number = "not a number";\n');
    return dir;
  }

  function runStop(dir: string, backgroundTasks: unknown) {
    const result = spawnSync('node', [path.join(root, 'rails/hooks/werkstraat.mjs'), 'stop'], {
      cwd: root,
      input: JSON.stringify({ ...stopPayload(backgroundTasks), cwd: dir }),
      encoding: 'utf8',
      env: { ...process.env, CLAUDE_PROJECT_DIR: dir },
    });
    return { status: result.status, stdout: result.stdout, stderr: result.stderr };
  }

  test('stop-waits-for-builder/AC-6: silent with a developer entry, blocks on TS2322 with an empty list', () => {
    const dir = repoWithTypeError();

    expect(runStop(dir, [DEVELOPER])).toStrictEqual({ status: 0, stdout: '', stderr: '' });
    const checked = runStop(dir, []);
    expect(checked.stdout).toContain('"decision":"block"');
    expect(checked.stdout).toContain('TS2322');
  });
});

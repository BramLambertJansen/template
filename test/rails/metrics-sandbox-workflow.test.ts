import { spawnSync } from 'node:child_process';
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { metricsFile, storageDir, line } from '../../rails/hooks/lib/metrics.mjs';
import { envWith } from '../support/env-pairs.ts'; // GEWIJZIGD (english-conversion-expand/AC-44)

// claude-sandbox-werkstraat/AC-9 (metrics protocol part): compare received hook events per session and checkout branch.
// This tests the metrics engine with event fixtures; runtime versions, real commits/pushes/PRs and CI require native PR
// evidence.
const script = path.resolve('scripts/kit/metrics.mjs');
const dirs: string[] = [];
type Context = { cwd: string; session: string; time: Date };
type BashCall = { id: string; command: string; events: string[] };

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function fixture() {
  const root = mkdtempSync(path.join(tmpdir(), 'metrics-sandbox-workflow-'));
  dirs.push(root);
  const primary = path.join(root, 'primary');
  const worktree = path.join(root, 'worktree');
  const gitdir = path.join(primary, '.git/worktrees/na');
  mkdirSync(gitdir, { recursive: true });
  mkdirSync(worktree);
  writeFileSync(path.join(primary, '.git/HEAD'), 'ref: refs/heads/claude/sandbox-before\n');
  writeFileSync(path.join(gitdir, 'HEAD'), 'ref: refs/heads/claude/sandbox-after\n');
  writeFileSync(path.join(gitdir, 'commondir'), '../..\n');
  writeFileSync(path.join(worktree, '.git'), `gitdir: ${gitdir}\n`);
  return { primary, worktree };
}

function write(context: Context, event: Record<string, unknown>) {
  const payload = { cwd: context.cwd, session_id: context.session, permission_mode: 'acceptEdits', ...event };
  const entry = line(payload, context.time);
  const file = metricsFile(payload, {});
  if (entry === null || file === null) throw new Error('Metrics fixture must yield a valid metrics line');
  mkdirSync(path.dirname(file), { recursive: true });
  appendFileSync(file, `${JSON.stringify(entry)}\n`);
}

function bash(context: Context, call: BashCall) {
  for (const hook_event_name of call.events)
    write(context, {
      hook_event_name,
      tool_name: 'Bash',
      tool_use_id: call.id,
      tool_input: { command: call.command },
    });
}

function overview(cwd: string, args: string[]) {
  const result = spawnSync(process.execPath, [script, ...args], {
    cwd,
    encoding: 'utf8',
    timeout: 2500,
    // No real gh or network: a missing CLI must keep yielding unknown CI.
    env: envWith(process.env, {
      METING_DIR: '',
      METING_GH: path.join(cwd, 'gh-missing'),
      METING_GH_TIMEOUT_MS: undefined,
    }), // GEWIJZIGD (english-conversion-expand/AC-44)
  });
  expect(result.error).toBeUndefined();
  expect(result.status, result.stdout + result.stderr).toBe(0);
  return result.stdout;
}

test('shared worktree storage keeps before/after and reused tool IDs apart, without excusing missing evidence', () => {
  const f = fixture();
  const before = { cwd: f.primary, session: 'voor', time: new Date('2026-10-29T09:00:00Z') };
  const after = { cwd: f.worktree, session: 'na', time: new Date('2026-10-29T10:00:00Z') };
  expect(storageDir(before.cwd, {})).toBe(storageDir(after.cwd, {}));
  bash(before, {
    id: 'check',
    command: 'pnpm format:check',
    events: ['PreToolUse', 'PermissionRequest', 'PermissionDenied'],
  });
  bash(before, { id: 'commit', command: 'git commit -m "test: before"', events: ['PreToolUse'] });
  bash(before, { id: 'push', command: 'git push --dry-run origin HEAD', events: ['PreToolUse', 'PostToolUse'] });
  write(before, { hook_event_name: 'Stop' });
  for (const [id, command] of [
    ['check', 'pnpm format:check'],
    ['commit', 'git commit -m "test: after"'],
    ['push', 'git push origin HEAD'],
  ])
    bash(after, { id: id ?? '', command: command ?? '', events: ['PreToolUse', 'PostToolUse'] });
  write(after, { hook_event_name: 'Stop' });

  const data: unknown = JSON.parse(overview(f.worktree, ['--json']));
  expect(data).toMatchObject({
    sessions: {
      voor: {
        prompts: 1,
        promptsPerKey: { 'pnpm format:check': 1 },
        promptsPerMode: { acceptEdits: 1 },
        refusals: 2,
        refusalsPerKey: { 'pnpm format:check': 1, 'git commit': 1 },
        pushes: 0,
        ciRounds: 'onbekend',
        turns: 1,
        branches: { 'claude/sandbox-before': { prompts: 1, refusals: 2, pushes: 0, ciRounds: 'onbekend' } },
      },
      na: {
        prompts: 0,
        promptsPerMode: {},
        refusals: 0,
        pushes: 1,
        ciRounds: 'onbekend',
        turns: 1,
        branches: { 'claude/sandbox-after': { prompts: 0, refusals: 0, pushes: 1, ciRounds: 'onbekend' } },
      },
    },
  });
  const missing: unknown = JSON.parse(overview(f.primary, ['--json', '--session', 'missing']));
  expect(missing).toEqual({ sessions: {} });
  const text = overview(f.primary, ['--session', 'missing']);
  expect(text).toContain('No measurements');
  expect(text).not.toMatch(/prompts 0|pushes 0|ci-rondes 0/);
});

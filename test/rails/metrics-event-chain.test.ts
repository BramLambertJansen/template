import { existsSync } from 'node:fs';
import { expect, test } from 'vitest';
import { branch, cli, fixture, json, log, send, field } from './metrics-semantics-kit.ts';

// Only the events supplied below are tested; this proves no event coverage by a runtime.
// The gh stub is process isolation for the CLI script; hook and overview are the real scripts.
test.each(['PostToolUse', 'PostToolUseFailure'])(
  'an unfinished PreToolUse is an upper bound: %s finishes its own measurement',
  (rounding) => {
    const f = fixture();
    send(f, {
      hook_event_name: 'PreToolUse',
      tool_name: 'Bash',
      tool_use_id: 'docker',
      tool_input: { command: 'docker inspect secret-argument' },
    });
    send(f, {
      hook_event_name: 'PreToolUse',
      tool_name: 'Bash',
      tool_use_id: 'overview',
      tool_input: { command: 'pnpm metrics --json' },
    });
    const first = json(f);
    expect(first).toMatchObject({
      sessions: {
        sessie: {
          refusals: 2,
          refusalsPerKey: { docker: 1, 'pnpm metrics': 1 },
          branches: { 'feat/een': { refusals: 2 } },
          ciRounds: 0,
        },
      },
    });
    const before = log(f);
    expect(json(f)).toStrictEqual(first);
    expect(log(f)).toBe(before);
    send(f, {
      hook_event_name: rounding,
      tool_name: 'Bash',
      tool_use_id: 'overview',
      tool_input: { command: 'pnpm metrics --json' },
    });
    expect(json(f)).toMatchObject({
      sessions: {
        sessie: {
          refusals: 1,
          refusalsPerKey: { docker: 1 },
          branches: { 'feat/een': { refusals: 1 } },
        },
      },
    });
    expect(existsSync(f.sentinel)).toBe(true);
  },
);

test('owner messages after the first prompt are not permission requests or evidence of a mode', () => {
  const f = fixture();
  for (const permission_mode of ['auto', 'plan', 'default'])
    send(f, { hook_event_name: 'UserPromptSubmit', permission_mode, prompt: 'SECRET_OWNER_TEXT' });

  const out = json(f);
  expect(out).toMatchObject({
    sessions: {
      sessie: {
        ownerMessages: 2,
        prompts: 0,
        promptsPerMode: {},
        branches: { 'feat/een': { ownerMessages: 2, prompts: 0, promptsPerMode: {} } },
      },
    },
  });
  expect(field(out, 'sessions', 'sessie', 'promptsPerMode')).toStrictEqual({});
  expect(field(out, 'sessions', 'sessie', 'branches', 'feat/een', 'promptsPerMode')).toStrictEqual({});
  expect(log(f)).not.toContain('SECRET_OWNER_TEXT');
});

test('only PermissionRequest counts modes, with a missing mode as onbekend, also per branch', () => {
  const f = fixture();
  for (const permission_mode of ['auto', 'auto', 'default'])
    send(f, { hook_event_name: 'PermissionRequest', permission_mode, tool_name: 'Read' });
  branch(f, 'feat/twee');
  send(f, { hook_event_name: 'PermissionRequest', permission_mode: 'plan', tool_name: 'Read' });
  send(f, { hook_event_name: 'PermissionRequest', tool_name: 'Read' });
  send(f, { hook_event_name: 'Stop', permission_mode: 'bypassPermissions' });

  const out = json(f);
  expect(out).toMatchObject({
    sessions: {
      sessie: {
        prompts: 5,
        promptsPerMode: { auto: 2, default: 1, plan: 1, onbekend: 1 },
        branches: {
          'feat/een': { prompts: 3, promptsPerMode: { auto: 2, default: 1 } },
          'feat/twee': { prompts: 2, promptsPerMode: { plan: 1, onbekend: 1 } },
        },
      },
    },
  });
  expect(field(out, 'sessions', 'sessie', 'promptsPerMode')).toStrictEqual({
    auto: 2,
    default: 1,
    plan: 1,
    onbekend: 1,
  });
  expect(field(out, 'sessions', 'sessie', 'branches', 'feat/een', 'promptsPerMode')).toStrictEqual({
    auto: 2,
    default: 1,
  });
  expect(field(out, 'sessions', 'sessie', 'branches', 'feat/twee', 'promptsPerMode')).toStrictEqual({
    plan: 1,
    onbekend: 1,
  });
  const filtered = cli(f, ['--json', '--session', 'sessie', '--branch', 'feat/twee']);
  expect(filtered.status).toBe(0);
  const value: unknown = JSON.parse(filtered.stdout);
  expect(value).toMatchObject({ sessions: { sessie: { prompts: 2, promptsPerMode: { plan: 1, onbekend: 1 } } } });
});

test('a registered Read denial counts once for Pre plus Denied and keeps no secret content', () => {
  const f = fixture();
  const tool = {
    tool_name: 'Read',
    tool_use_id: 'read-refused',
    tool_input: { file_path: '.env.local', content: 'SECRET_FILE_CONTENT' },
    tool_response: { content: 'SECRET_RESPONSE_TEXT' },
  };
  for (const hook_event_name of ['PreToolUse', 'PermissionDenied']) send(f, { hook_event_name, ...tool });

  expect(json(f)).toMatchObject({
    sessions: {
      sessie: {
        refusals: 1,
        refusalsPerKey: { '.env.local': 1 },
        prompts: 0,
        branches: { 'feat/een': { refusals: 1, refusalsPerKey: { '.env.local': 1 } } },
      },
    },
  });
  expect(log(f)).not.toMatch(/SECRET_FILE_CONTENT|SECRET_RESPONSE_TEXT|tool_input|tool_response/);
});

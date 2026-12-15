import { existsSync } from 'node:fs';
import { expect, test } from 'vitest';
import { branch, cli, fixture, json, log, stuur, veld } from './meting-semantiek-kit';

// Only the events supplied below are tested; this proves no event coverage by a runtime.
// The gh stub is process isolation for the CLI script; hook and overview are the real scripts.
test.each(['PostToolUse', 'PostToolUseFailure'])(
  'an unfinished PreToolUse is an upper bound: %s finishes its own measurement',
  (afronding) => {
    const f = fixture();
    stuur(f, {
      hook_event_name: 'PreToolUse',
      tool_name: 'Bash',
      tool_use_id: 'docker',
      tool_input: { command: 'docker inspect secret-argument' },
    });
    stuur(f, {
      hook_event_name: 'PreToolUse',
      tool_name: 'Bash',
      tool_use_id: 'overview',
      tool_input: { command: 'pnpm meting --json' },
    });
    const eerste = json(f);
    expect(eerste).toMatchObject({
      sessies: {
        sessie: {
          weigeringen: 2,
          weigeringenPerSleutel: { docker: 1, 'pnpm meting': 1 },
          branches: { 'feat/een': { weigeringen: 2 } },
          ciRondes: 0,
        },
      },
    });
    const voor = log(f);
    expect(json(f)).toStrictEqual(eerste);
    expect(log(f)).toBe(voor);
    stuur(f, {
      hook_event_name: afronding,
      tool_name: 'Bash',
      tool_use_id: 'overview',
      tool_input: { command: 'pnpm meting --json' },
    });
    expect(json(f)).toMatchObject({
      sessies: {
        sessie: {
          weigeringen: 1,
          weigeringenPerSleutel: { docker: 1 },
          branches: { 'feat/een': { weigeringen: 1 } },
        },
      },
    });
    expect(existsSync(f.sentinel)).toBe(true);
  },
);

test('owner messages after the first prompt are no permission requests and no evidence of a mode', () => {
  const f = fixture();
  for (const permission_mode of ['auto', 'plan', 'default'])
    stuur(f, { hook_event_name: 'UserPromptSubmit', permission_mode, prompt: 'SECRET_OWNER_TEXT' });

  const uit = json(f);
  expect(uit).toMatchObject({
    sessies: {
      sessie: {
        eigenaarberichten: 2,
        prompts: 0,
        promptsPerModus: {},
        branches: { 'feat/een': { eigenaarberichten: 2, prompts: 0, promptsPerModus: {} } },
      },
    },
  });
  expect(veld(uit, 'sessies', 'sessie', 'promptsPerModus')).toStrictEqual({});
  expect(veld(uit, 'sessies', 'sessie', 'branches', 'feat/een', 'promptsPerModus')).toStrictEqual({});
  expect(log(f)).not.toContain('SECRET_OWNER_TEXT');
});

test('only PermissionRequest counts modes, with a missing mode as onbekend, also per branch', () => {
  const f = fixture();
  for (const permission_mode of ['auto', 'auto', 'default'])
    stuur(f, { hook_event_name: 'PermissionRequest', permission_mode, tool_name: 'Read' });
  branch(f, 'feat/twee');
  stuur(f, { hook_event_name: 'PermissionRequest', permission_mode: 'plan', tool_name: 'Read' });
  stuur(f, { hook_event_name: 'PermissionRequest', tool_name: 'Read' });
  stuur(f, { hook_event_name: 'Stop', permission_mode: 'bypassPermissions' });

  const uit = json(f);
  expect(uit).toMatchObject({
    sessies: {
      sessie: {
        prompts: 5,
        promptsPerModus: { auto: 2, default: 1, plan: 1, onbekend: 1 },
        branches: {
          'feat/een': { prompts: 3, promptsPerModus: { auto: 2, default: 1 } },
          'feat/twee': { prompts: 2, promptsPerModus: { plan: 1, onbekend: 1 } },
        },
      },
    },
  });
  expect(veld(uit, 'sessies', 'sessie', 'promptsPerModus')).toStrictEqual({
    auto: 2,
    default: 1,
    plan: 1,
    onbekend: 1,
  });
  expect(veld(uit, 'sessies', 'sessie', 'branches', 'feat/een', 'promptsPerModus')).toStrictEqual({
    auto: 2,
    default: 1,
  });
  expect(veld(uit, 'sessies', 'sessie', 'branches', 'feat/twee', 'promptsPerModus')).toStrictEqual({
    plan: 1,
    onbekend: 1,
  });
  const gefilterd = cli(f, ['--json', '--sessie', 'sessie', '--branch', 'feat/twee']);
  expect(gefilterd.status).toBe(0);
  const value: unknown = JSON.parse(gefilterd.stdout);
  expect(value).toMatchObject({ sessies: { sessie: { prompts: 2, promptsPerModus: { plan: 1, onbekend: 1 } } } });
});

test('a registered Read denial counts once for Pre plus Denied and keeps no secret content', () => {
  const f = fixture();
  const tool = {
    tool_name: 'Read',
    tool_use_id: 'read-refused',
    tool_input: { file_path: '.env.local', content: 'SECRET_FILE_CONTENT' },
    tool_response: { content: 'SECRET_RESPONSE_TEXT' },
  };
  for (const hook_event_name of ['PreToolUse', 'PermissionDenied']) stuur(f, { hook_event_name, ...tool });

  expect(json(f)).toMatchObject({
    sessies: {
      sessie: {
        weigeringen: 1,
        weigeringenPerSleutel: { '.env.local': 1 },
        prompts: 0,
        branches: { 'feat/een': { weigeringen: 1, weigeringenPerSleutel: { '.env.local': 1 } } },
      },
    },
  });
  expect(log(f)).not.toMatch(/SECRET_FILE_CONTENT|SECRET_RESPONSE_TEXT|tool_input|tool_response/);
});

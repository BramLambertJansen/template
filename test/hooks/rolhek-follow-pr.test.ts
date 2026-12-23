import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { ruleIdsOf } from '../../rails/hooks/lib/refusal-rules.mjs';
import { decide, loadConfig } from '../../rails/hooks/lib/rolhek.mjs';
import { uitvoer } from '../../rails/hooks/lib/rolhek-uitvoer.mjs';

// Spec cloud-netwerkvorm (AC-18 to AC-27, ADR 0125): the main session follows a PR and handles its own check-in
// without a prompt. The config is
// the real `.claude/gates.json`, so also the real `mcpLezen`.
const config = loadConfig(readFileSync(path.resolve(import.meta.dirname, '../../.claude/gates.json'), 'utf8'));

const VOLGEN = [
  'mcp__claude-code-remote__subscribe_pr_activity',
  'mcp__claude-code-remote__unsubscribe_pr_activity',
] as const;
const ANDERE_NAMEN = [
  'mcp__claude-code-remote__send_message',
  'mcp__claude-code-remote__subscribe_pr_activity_all',
  'mcp__claude-code-remote__resubscribe_pr_activity',
  'mcp__other__subscribe_pr_activity',
] as const;
const SUBAGENTS = ['architect', 'developer', 'tester', 'reviewer', 'docs', 'general-purpose'] as const;

/** `agentType` undefined is the main session. */
function beslis(tool: string, agentType?: string, input: Record<string, unknown> = {}) {
  const payload = {
    tool_name: tool,
    tool_input: input,
    ...(agentType === undefined ? {} : { agent_type: agentType }),
  };
  return decide(payload, {
    root: '/repo',
    cwd: '/repo',
    config,
    read: () => null,
    committed: () => false,
    isDir: () => false,
    branch: 'feat/x',
  });
}

describe('cloud-netwerkvorm/AC-18 the main session follows a PR without a prompt', () => {
  test.each(VOLGEN)('cloud-netwerkvorm/AC-18 %s: allow, no ask, no deny, hook output allow', (tool) => {
    const decision = beslis(tool);
    expect({ deny: decision.deny, ask: decision.ask, allow: decision.allow }).toStrictEqual({
      deny: [],
      ask: [],
      allow: true,
    });
    const { exitCode, stdout } = uitvoer(decision);
    expect(exitCode).toBe(0);
    expect(JSON.parse(stdout)).toMatchObject({
      hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'allow' },
    });
  });
});

describe('cloud-netwerkvorm/AC-19 a subagent may not follow a PR', () => {
  const gevallen = VOLGEN.flatMap((tool) => SUBAGENTS.map((rol) => [rol, tool] as const));

  test.each(gevallen)('cloud-netwerkvorm/AC-19 %s gets a deny for %s', (rol, tool) => {
    const decision = beslis(tool, rol);
    expect(decision.deny.join('\n')).toContain(`${tool} is not in mcpLezen`);
    expect([decision.allow]).not.toContain(true);
  });
});

describe('cloud-netwerkvorm/AC-20 every other name keeps its outcome', () => {
  test.each(ANDERE_NAMEN)('cloud-netwerkvorm/AC-20 %s: ask for the main session, no allow', (tool) => {
    const decision = beslis(tool);
    expect(decision.deny).toStrictEqual([]);
    expect(decision.ask.join('\n')).toContain(`${tool} is not in mcpLezen`);
    expect([decision.allow]).not.toContain(true);
  });

  const gevallen = ANDERE_NAMEN.flatMap((tool) => SUBAGENTS.map((rol) => [rol, tool] as const));

  test.each(gevallen)('cloud-netwerkvorm/AC-20 %s gets a deny for %s', (rol, tool) => {
    const decision = beslis(tool, rol);
    expect(decision.deny.join('\n')).toContain(`${tool} is not in mcpLezen`);
    expect([decision.allow]).not.toContain(true);
  });
});

const SEND_LATER = 'mcp__claude-code-remote__send_later';
const DELETE_TRIGGER = 'mcp__claude-code-remote__delete_trigger';
const TRIGGER_ID = 'trig_01';

/** Read by name: it typechecks with and without the field on `Decision`. */
function updatedInputVan(decision: object): unknown {
  return 'updatedInput' in decision ? decision.updatedInput : undefined;
}

function verwachtAllow(decision: ReturnType<typeof beslis>) {
  expect({ deny: decision.deny, ask: decision.ask, allow: decision.allow }).toStrictEqual({
    deny: [],
    ask: [],
    allow: true,
  });
  const { exitCode, stdout } = uitvoer(decision);
  expect(exitCode).toBe(0);
  expect(JSON.parse(stdout)).toMatchObject({
    hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'allow' },
  });
}

describe('cloud-netwerkvorm/AC-21 the main session sets its own check-in without a prompt', () => {
  test.each([
    ['initiation own_followup', { initiation: 'own_followup' }],
    ['initiation human_request', { initiation: 'human_request' }],
    ['an empty input', {}],
  ])('cloud-netwerkvorm/AC-21 send_later with %s: allow, no ask, no deny, hook output allow', (_naam, input) => {
    verwachtAllow(beslis(SEND_LATER, undefined, input));
  });
});

describe('cloud-netwerkvorm/AC-22 the main session cancels its own check-in without a prompt', () => {
  test('cloud-netwerkvorm/AC-22 delete_trigger with own_check_in true: allow, no ask, no deny, hook output allow', () => {
    verwachtAllow(beslis(DELETE_TRIGGER, undefined, { trigger_id: TRIGGER_ID, own_check_in: true }));
  });
});

describe('cloud-netwerkvorm/AC-23 delete_trigger without own_check_in is refused', () => {
  const REDEN =
    'Cancelling a scheduled task: pass own_check_in: true for a check-in this session set itself, or ' +
    'own_check_in: false for any other task; the owner then gets the question';

  test.each([
    ['only trigger_id', { trigger_id: TRIGGER_ID }],
    ['an empty input', {}],
  ])('cloud-netwerkvorm/AC-23 delete_trigger with %s: deny with the reason and rule id, no ask', (_naam, input) => {
    const decision = beslis(DELETE_TRIGGER, undefined, input);
    expect({ deny: decision.deny, ask: decision.ask }).toStrictEqual({ deny: [REDEN], ask: [] });
    expect(ruleIdsOf(decision)).toStrictEqual(['mcp-not-read-only']);
    expect([decision.allow]).not.toContain(true);
  });
});

describe('cloud-netwerkvorm/AC-24 any other value of own_check_in stays a question', () => {
  test.each([
    ['false', false],
    ['the string "false"', 'false'],
    ['the string "True"', 'True'],
    ['the string " true"', ' true'],
    ['null', null],
    ['1', 1],
  ])('cloud-netwerkvorm/AC-24 delete_trigger with own_check_in %s: ask, no deny, no allow', (_naam, waarde) => {
    // The string "true" left these rows for AC-27 (R-TEST-02: F19, F20).
    const decision = beslis(DELETE_TRIGGER, undefined, { trigger_id: TRIGGER_ID, own_check_in: waarde });
    expect(decision.deny).toStrictEqual([]);
    expect(decision.ask.join('\n')).toContain(`${DELETE_TRIGGER} is not in mcpLezen`);
    expect(updatedInputVan(decision)).toBeUndefined();
    expect([decision.allow]).not.toContain(true);
  });
});

describe('cloud-netwerkvorm/AC-25 a subagent may not set or cancel a check-in', () => {
  const aanroepen = [
    ['send_later', SEND_LATER, {}],
    ['delete_trigger own_check_in true', DELETE_TRIGGER, { trigger_id: TRIGGER_ID, own_check_in: true }],
    ['delete_trigger own_check_in "true"', DELETE_TRIGGER, { trigger_id: TRIGGER_ID, own_check_in: 'true' }],
    ['delete_trigger own_check_in false', DELETE_TRIGGER, { trigger_id: TRIGGER_ID, own_check_in: false }],
    ['delete_trigger own_check_in absent', DELETE_TRIGGER, { trigger_id: TRIGGER_ID }],
  ] as const;
  const gevallen = aanroepen.flatMap(([naam, tool, input]) =>
    SUBAGENTS.map((rol) => [rol, naam, { tool, input }] as const),
  );

  test.each(gevallen)('cloud-netwerkvorm/AC-25 %s gets a deny for %s', (rol, _naam, { tool, input }) => {
    const decision = beslis(tool, rol, input);
    expect(decision.deny.join('\n')).toContain(`${tool} is not in mcpLezen`);
    expect(updatedInputVan(decision)).toBeUndefined();
    expect([decision.allow]).not.toContain(true);
  });
});

describe('cloud-netwerkvorm/AC-26 other scheduling tools keep their outcome', () => {
  const namen = [
    'mcp__claude-code-remote__create_trigger',
    'mcp__claude-code-remote__update_trigger',
    'mcp__claude-code-remote__fire_trigger',
    'mcp__other__send_later',
    'mcp__other__delete_trigger',
  ] as const;
  const input = { trigger_id: TRIGGER_ID, own_check_in: true };

  test.each(namen)('cloud-netwerkvorm/AC-26 %s: ask for the main session, no allow', (tool) => {
    const decision = beslis(tool, undefined, input);
    expect(decision.deny).toStrictEqual([]);
    expect(decision.ask.join('\n')).toContain(`${tool} is not in mcpLezen`);
    expect([decision.allow]).not.toContain(true);
  });

  const gevallen = namen.flatMap((tool) => SUBAGENTS.map((rol) => [rol, tool] as const));

  test.each(gevallen)('cloud-netwerkvorm/AC-26 %s gets a deny for %s', (rol, tool) => {
    const decision = beslis(tool, rol, input);
    expect(decision.deny.join('\n')).toContain(`${tool} is not in mcpLezen`);
    expect([decision.allow]).not.toContain(true);
  });
});

describe('cloud-netwerkvorm/AC-27 the string "true" is allowed and replaced by the boolean', () => {
  test('cloud-netwerkvorm/AC-27 delete_trigger with own_check_in "true": allow with updatedInput, input unchanged', () => {
    const input = { trigger_id: TRIGGER_ID, own_check_in: 'true', note: 'x' };
    const decision = beslis(DELETE_TRIGGER, undefined, input);
    expect({ deny: decision.deny, ask: decision.ask, allow: decision.allow }).toStrictEqual({
      deny: [],
      ask: [],
      allow: true,
    });
    expect(updatedInputVan(decision)).toStrictEqual({ trigger_id: TRIGGER_ID, own_check_in: true, note: 'x' });
    expect(input).toStrictEqual({ trigger_id: TRIGGER_ID, own_check_in: 'true', note: 'x' });
  });

  test('cloud-netwerkvorm/AC-27 delete_trigger with the boolean true: no updatedInput', () => {
    const decision = beslis(DELETE_TRIGGER, undefined, { trigger_id: TRIGGER_ID, own_check_in: true });
    expect(decision.allow).toBe(true);
    expect(updatedInputVan(decision)).toBeUndefined();
  });
});

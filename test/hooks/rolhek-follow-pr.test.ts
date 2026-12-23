import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { decide, loadConfig } from '../../rails/hooks/lib/rolhek.mjs';
import { uitvoer } from '../../rails/hooks/lib/rolhek-uitvoer.mjs';

// Spec cloud-netwerkvorm (AC-18 to AC-20, ADR 0125): the main session follows a PR without a prompt. The config is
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
function beslis(tool: string, agentType?: string) {
  const payload = {
    tool_name: tool,
    tool_input: {},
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

  test('cloud-netwerkvorm/AC-20 a file-writing tool of another server still asks the main session', () => {
    const decision = beslis('mcp__x__push_files');
    expect(decision.deny).toStrictEqual([]);
    expect(decision.ask.join('\n')).toContain('mcp__x__push_files is not in mcpLezen');
    expect([decision.allow]).not.toContain(true);
  });

  const gevallen = ANDERE_NAMEN.flatMap((tool) => SUBAGENTS.map((rol) => [rol, tool] as const));

  test.each(gevallen)('cloud-netwerkvorm/AC-20 %s gets a deny for %s', (rol, tool) => {
    const decision = beslis(tool, rol);
    expect(decision.deny.join('\n')).toContain(`${tool} is not in mcpLezen`);
    expect([decision.allow]).not.toContain(true);
  });
});

import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { decide, loadConfig } from '../../rails/hooks/lib/role-gate.mjs';

// Step 1 of .claude/agents/reviewer.md: the reviewer asks for the facts (gates, specs, phase), otherwise read-only.
const ROOT = '/repo';
const config = loadConfig(readFileSync('.claude/gates.json', 'utf8'));

function verdict(command: string) {
  const decision = decide(
    { tool_name: 'Bash', tool_input: { command }, agent_type: 'reviewer' },
    {
      root: ROOT,
      cwd: ROOT,
      config,
      read: () => null,
      committed: () => false,
      isDir: () => false,
      branch: 'feat/x',
    },
  );
  if (decision.deny.length > 0) return 'deny';
  if (decision.ask.length > 0) return 'ask';
  return decision.context.length > 0 ? 'context' : 'allow';
}

describe('reviewer: node scripts/kit/facts.mjs', () => {
  test.each(['node scripts/kit/facts.mjs', 'node scripts/kit/facts.mjs gates specs fase'])('%s → allow', (command) => {
    expect(verdict(command)).toBe('allow');
  });

  test.each([
    { name: 'another script', command: 'node scripts/kit/new-resource.mjs x' },
    { name: 'node -e', command: 'node -e 1' },
    { name: 'a redirect to a file', command: 'node scripts/kit/facts.mjs fase > docs/x.md' },
    { name: 'a second command', command: 'node scripts/kit/facts.mjs fase && touch a' },
    { name: 'a node with a path', command: '/tmp/x/node scripts/kit/facts.mjs fase' },
    { name: 'another path with the same name', command: 'node /tmp/scripts/kit/facts.mjs' },
  ])('$name → deny', ({ command }) => {
    expect(verdict(command)).toBe('deny');
  });
});

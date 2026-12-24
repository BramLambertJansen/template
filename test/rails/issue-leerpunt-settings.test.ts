// Spec issue-leerpunt/AC-1 (ADR 0120), settings half: the lesson script runs outside the sandbox without a permission
// rule, and no allow rule invites a `gh issue` command that the role gate refuses.
import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { z } from 'zod';

const rules = z.array(z.string()).default([]);
const settingsShape = z.object({
  permissions: z.object({ allow: rules, ask: rules }),
  sandbox: z.object({ excludedCommands: rules }),
});
const read = (file: string) => settingsShape.parse(JSON.parse(readFileSync(file, 'utf8')));

describe('.claude/settings.json', () => {
  const settings = read('.claude/settings.json');
  const { allow, ask } = settings.permissions;

  test('issue-leerpunt/AC-1: excludedCommands holds pnpm issue:leerpunt *', () => {
    expect(settings.sandbox.excludedCommands).toContain('pnpm issue:leerpunt *');
  });

  test('issue-leerpunt/AC-1: issue:leerpunt is in neither allow nor ask', () => {
    expect([...allow, ...ask].filter((rule) => rule.includes('issue:leerpunt'))).toStrictEqual([]);
  });

  test('issue-leerpunt/AC-1: no gh issue allow rule', () => {
    expect(allow.length).toBeGreaterThan(0);
    expect(allow.filter((rule) => /^Bash\(gh issue\b/.test(rule))).toStrictEqual([]);
  });
});

// The starter has neither the script nor the anchor check, so an exclusion there would run an unchecked command.
test('issue-leerpunt/AC-1: the starter settings do not name the script', () => {
  const starter = readFileSync('starter/.claude/settings.json', 'utf8');
  expect(['issue:leerpunt', 'issue-leerpunt'].filter((name) => starter.includes(name))).toStrictEqual([]);
});

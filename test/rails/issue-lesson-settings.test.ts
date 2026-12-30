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

  test('issue-leerpunt/AC-1: excludedCommands holds pnpm issue:lesson *', () => {
    expect(settings.sandbox.excludedCommands).toContain('pnpm issue:lesson *');
  });

  test('issue-leerpunt/AC-1: issue:lesson and its old name are in neither allow nor ask', () => {
    expect([...allow, ...ask].filter((rule) => /issue:(?:lesson|leerpunt)/.test(rule))).toStrictEqual([]);
  });

  test('issue-leerpunt/AC-1: no gh issue allow rule', () => {
    expect(allow.length).toBeGreaterThan(0);
    expect(allow.filter((rule) => /^Bash\(gh issue\b/.test(rule))).toStrictEqual([]);
  });
});

// Changed by app-lessons/AC-30, which changes issue-leerpunt/AC-1: the app has the script now, with rules of its own.
test('app-lessons/AC-30: the starter settings name the script twice: allowed, and outside the sandbox', () => {
  const file = 'starter/.claude/settings.json';
  const { permissions, sandbox } = read(file);
  expect(permissions.allow).toContain('Bash(pnpm issue:lesson *)');
  expect(sandbox.excludedCommands).toContain('pnpm issue:lesson *');
  const named = readFileSync(file, 'utf8').match(/issue[:-](?:leerpunt|lesson)|app-lesson/g) ?? [];
  expect(named).toStrictEqual(['issue:lesson', 'issue:lesson']);
});

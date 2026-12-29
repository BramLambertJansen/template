import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { decide, loadConfig } from '../../rails/hooks/lib/rolhek.mjs';

// Decision of the owner (2026-11-12): the check AFTERWARDS on effect ("rolhek-effect") goes; the check BEFOREHAND
// (`decide`, PreToolUse) and the write access per role stay. This file holds what stays, per role.
// CHANGED (ADR 0100 point 4, R-TEST-02): the cases that only stated that its modules, exports and words are gone went. The cases
// for the placeholders of `verifyWorktree` and for the Stop checks went too: sandbox-plaatshouders.test.ts (AC-4) and
// werkstraat-script.test.ts hold the same cases.
const ROOT = path.resolve(import.meta.dirname, '../..');
const read = (rel: string): string => readFileSync(path.join(ROOT, rel), 'utf8');

const FILES: Record<string, string> = {
  'package.json': JSON.stringify({ name: 'x', scripts: { lint: 'eslint .' } }, null, 2),
  'src/api/routes/a.test.ts': "test('a', () => {});\n",
  'src/core/web/ui/button.tsx': 'export {}',
};
const config = loadConfig(read('.claude/gates.json'));
const ctx = {
  root: '/repo',
  cwd: '/repo',
  config,
  read: (rel: string) => FILES[rel] ?? null,
  committed: (rel: string) => rel in FILES,
  isDir: (rel: string) => ['src/core', 'src/core/web', 'scripts'].includes(rel),
  branch: 'feat/x',
};
const bash = (command: string, agent?: string) => ({
  tool_name: 'Bash',
  tool_input: { command },
  ...(agent === undefined ? {} : { agent_type: agent }),
});
const result = (payload: unknown): 'deny' | 'ask' | 'allow' => {
  const decision = decide(payload, ctx);
  if (decision.deny.length > 0) return 'deny';
  return decision.ask.length > 0 ? 'ask' : 'allow';
};

describe('effecttoets-weg: the role gate beforehand (decide) is unchanged at its core', () => {
  const write = (rel: string, content: string, agent?: string) => ({
    tool_name: 'Write',
    tool_input: { file_path: `/repo/${rel}`, content },
    ...(agent === undefined ? {} : { agent_type: agent }),
  });

  test.each([
    ['developer writes with a redirect to a protected path', bash('echo x > scripts/x.ts', 'developer'), 'deny'],
    ['developer writes with Write to a protected path', write('scripts/kit/x.mjs', 'x', 'developer'), 'deny'],
    ['reviewer writes a file with Write', write('src/web/features/a/page.tsx', 'x', 'reviewer'), 'deny'],
    ['reviewer runs an arbitrary command', bash('node -e 1', 'reviewer'), 'deny'],
    ['reviewer chains a write command to a read command', bash('git status && touch a', 'reviewer'), 'deny'],
    ['reviewer reads with git diff (allowed)', bash('git diff main...HEAD', 'reviewer'), 'allow'],
    ['developer runs an ordinary check (allowed)', bash('pnpm lint', 'developer'), 'allow'],
    ['main session writes ordinary code (allowed)', write('src/web/features/a/page.tsx', 'x'), 'allow'],
  ] as const)('effecttoets-weg: %s -> %s', (_name, payload, expected) => {
    expect(result(payload)).toBe(expected);
  });
});

// ---- checks per role ---------------------------------------------------------------------------------------------

const ROLES = [
  { name: 'main session', agent: undefined },
  { name: 'developer', agent: 'developer' },
  { name: 'tester', agent: 'tester' },
  { name: 'reviewer', agent: 'reviewer' },
  { name: 'architect', agent: 'architect' },
] as const;

// The outcome of `decide` per role for two ordinary checks. `reviewer` by itself refuses every command outside the read
// list (framework §8), with one notice.
const CHECKS = ['pnpm pr:verify 1', 'pnpm ratchet'] as const;

describe.each(ROLES)('effecttoets-weg: an ordinary check for $naam', ({ name, agent }) => {
  test.each(CHECKS)('%s: only the reviewer gets a deny, nobody an ask', (command) => {
    const decision = decide(bash(command, agent), ctx);
    expect({ deny: decision.deny.length, ask: decision.ask.length }).toStrictEqual({
      deny: name === 'reviewer' ? 1 : 0,
      ask: 0,
    });
  });
});

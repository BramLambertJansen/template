// Issue #1307, review finding B1: `pnpm format` now runs `node scripts/kit/format-check.mjs --write`.
// The role gate asks the main session for approval and denies subagents for `pnpm format`, because it writes the
// whole repository including protected paths. The new `--write` mode must not become a bypass of that rule.
import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { decide, loadConfig } from '../../rails/hooks/lib/rolhek.mjs';

const ctx = {
  root: '/repo',
  cwd: '/repo',
  config: loadConfig(readFileSync('.claude/gates.json', 'utf8')),
  read: () => null,
  committed: () => false,
  isDir: () => false,
  branch: 'feat/example',
};

function run(command: string, role?: string) {
  return decide(
    { tool_name: 'Bash', tool_input: { command }, ...(role === undefined ? {} : { agent_type: role }) },
    ctx,
  );
}

const BYPASS_FORMS = [
  'node scripts/kit/format-check.mjs --write',
  'node ./scripts/kit/format-check.mjs --write',
  'node /repo/scripts/kit/format-check.mjs --write',
  'node -r x scripts/kit/format-check.mjs --write',
  'node --import y scripts/kit/format-check.mjs --write',
  'pnpm format:check --write',
  'pnpm run format:check -- --write',
];

const CONTROL_FORMS = ['node scripts/kit/format-check.mjs', 'pnpm format:check'];

describe('format-check --write follows the same rule as pnpm format', () => {
  test('control: the plain pnpm format asks the main session and is denied for a subagent', () => {
    expect(run('pnpm format').ask.length).toBeGreaterThan(0);
    expect(run('pnpm format', 'developer').deny.length).toBeGreaterThan(0);
  });

  test.each(BYPASS_FORMS)('main session is asked for approval: %s', (command) => {
    expect(run(command).ask.length).toBeGreaterThan(0);
  });

  test.each(BYPASS_FORMS)('a developer subagent is denied: %s', (command) => {
    expect(run(command, 'developer').deny.length).toBeGreaterThan(0);
  });

  test.each(['tester', 'architect', 'docs'])('role %s is denied the node write form', (role) => {
    expect(run('node scripts/kit/format-check.mjs --write', role).deny.length).toBeGreaterThan(0);
  });

  test.each(CONTROL_FORMS)('read-only check stays allowed for the main session: %s', (command) => {
    const decision = run(command);
    expect(decision.ask).toEqual([]);
    expect(decision.deny).toEqual([]);
  });

  test.each(CONTROL_FORMS)('read-only check stays allowed for a developer: %s', (command) => {
    expect(run(command, 'developer').deny).toEqual([]);
  });
});

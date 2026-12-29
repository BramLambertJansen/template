import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { decide, loadConfig } from '../../rails/hooks/lib/role-gate.mjs';

// claude-sandbox-werkstraat/AC-6: role gate decisions for the daily HEAD form and general branch names.
// Force/hook bypass/merge/self-review: role-gate.test.ts; gh/API bypasses and local merges: role-gate-gh-allowlist.test.ts.
const config = loadConfig(readFileSync('.claude/gates.json', 'utf8'));

function result(command: string, branch = 'claude/sandbox-runtime', role = 'main-session') {
  return decide(
    { tool_name: 'Bash', tool_input: { command }, ...(role === 'main-session' ? {} : { agent_type: role }) },
    { root: '/repo', cwd: '/repo', config, branch, read: () => null, committed: () => false, isDir: () => false },
  );
}

test('the exact daily HEAD push stays refused from main', () => {
  expect(result('git push origin HEAD', 'main').deny.length).toBeGreaterThan(0);
});

test.each(['feat/x', 'fix/x', 'docs/x', 'chore/x', 'test/x', 'refactor/x', 'claude/x', 'feature/x', 'task'])(
  'HEAD push from %s asks for no new branch name format',
  (branch) => {
    const decision = result('git push origin HEAD', branch);
    expect(decision.deny).toEqual([]);
    expect(decision.ask).toEqual([]);
  },
);

test.each(['git push origin --delete main', 'git push origin :main', 'git push --all origin', 'git branch -D main'])(
  'existing main and bulk bans still apply: %s',
  (command) => {
    expect(result(command).deny.length).toBeGreaterThan(0);
  },
);

test.each(['developer', 'tester', 'architect', 'reviewer'])(
  '%s gets no HEAD push or PR creation from the new Bash permission',
  (role) => {
    expect(result('git push origin HEAD', 'claude/sandbox-runtime', role).deny.length).toBeGreaterThan(0);
    expect(
      result('gh pr create --head claude/sandbox-runtime --body-file /tmp/pr.md', 'claude/sandbox-runtime', role).deny
        .length,
    ).toBeGreaterThan(0);
  },
);

test('safe task branch cleanup stays allowed', () => {
  const decision = result('git branch -d claude/afgerond');
  expect(decision.deny).toEqual([]);
  expect(decision.ask).toEqual([]);
});

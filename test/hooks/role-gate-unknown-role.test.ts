import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { decide, loadConfig, roleOf } from '../../rails/hooks/lib/role-gate.mjs';

// R-ROLE-02: an unknown subagent (ad hoc, Explore, general-purpose) gets the strictest role. That was the developer,
// with write access on `**`; now the reviewer: read only, and write work goes through a named role from .claude/agents.
const ROOT = '/repo';
const config = loadConfig(readFileSync('.claude/gates.json', 'utf8'));
const UNKNOWN = ['general-purpose', 'Explore', 'Plan', 'my-own-agent'];

function verdict(payload: Record<string, unknown>): 'allow' | 'ask' | 'deny' {
  const decision = decide(payload, {
    root: ROOT,
    cwd: ROOT,
    config,
    read: () => null,
    committed: () => false,
    isDir: () => false,
    branch: 'feat/x',
  });
  if (decision.deny.length > 0) return 'deny';
  return decision.ask.length > 0 ? 'ask' : 'allow';
}

describe('unknown subagent: strictest role', () => {
  test.each(UNKNOWN)('%s counts as reviewer', (agent) => {
    expect(roleOf(agent)).toBe('reviewer');
  });

  test.each(UNKNOWN)('%s does not write in src/', (agent) => {
    const edit = { tool_name: 'Write', tool_input: { file_path: `${ROOT}/src/x.ts`, content: 'x' }, agent_type: agent };
    expect(verdict(edit)).toBe('deny');
  });

  test.each(['echo x > src/x.ts', 'git commit -m x', 'rm -rf src'])('Bash that writes is refused: %s', (command) => {
    expect(
      UNKNOWN.map((agent) => verdict({ tool_name: 'Bash', tool_input: { command }, agent_type: agent })),
    ).toStrictEqual(UNKNOWN.map(() => 'deny'));
  });

  test.each(['git diff', 'git log', 'pnpm test:unit'])('reading as the reviewer may: %s', (command) => {
    expect(verdict({ tool_name: 'Bash', tool_input: { command }, agent_type: 'general-purpose' })).toBe('allow');
  });

  test('the named developer still writes in src/', () => {
    const edit = {
      tool_name: 'Write',
      tool_input: { file_path: `${ROOT}/src/x.ts`, content: 'x' },
      agent_type: 'developer',
    };
    expect(verdict(edit)).toBe('allow');
  });
});

// rolhek-lezen/AC-20: the loosening of AC-11 to AC-16 applies to the reviewer and so to every unknown subagent;
// AC-18: also the safety net on gh text in a read command. Without `ctx.followed`/`ctx.worktrees` only forms
// without a file path here.
function bash(command: string, agent: string) {
  return { tool_name: 'Bash', tool_input: { command }, agent_type: agent };
}

describe('rolhek-lezen/AC-20: an unknown subagent gets the wider read list, writing stays closed', () => {
  test.each(UNKNOWN)('rolhek-lezen/AC-20: %s reads with the new forms', (agent) => {
    const permitted = [
      'ls -la docs',
      'git log --oneline | head -n 5',
      'git ls-files | wc -l',
      'git worktree list --porcelain',
      'git branch -r --no-merged origin/main',
      'git tag --contains HEAD',
      'git ls-tree -r --name-only origin/main -- docs',
      'git cat-file -p HEAD:docs/x.md',
      'git rev-parse HEAD',
      // github-route/AC-16 (R-TEST-02): `gh pr list` is refused for every role.
      // CHANGED (issue-leerpunt/AC-1, R-TEST-02): `gh issue list` is replaced too; `gh api` reads carry the case.
      "gh api 'repos/{owner}/{repo}/pulls?state=open' --jq '.[].number'",
      "gh api 'search/issues?q=repo:{owner}/{repo}+ratchet+is:open'",
    ];
    expect(permitted.map((command) => verdict(bash(command, agent)))).toStrictEqual(permitted.map(() => 'allow'));
  });

  test.each([
    { command: 'git branch foo', base: 'git branch -r' },
    { command: 'git tag v1', base: 'git tag --list' },
    { command: 'git worktree add ../x', base: 'git worktree list' },
    { command: 'git log | head -n 5 | sh', base: 'git log | head -n 5' },
    { command: 'git log > x', base: 'git log' },
    { command: "gh api 'repos/{owner}/{repo}/pulls' --verbose", base: "gh api 'repos/{owner}/{repo}/pulls'" },
  ])('rolhek-lezen/AC-20: $command → deny for every unknown subagent', ({ command, base }) => {
    expect(UNKNOWN.map((agent) => verdict(bash(base, agent)))).toStrictEqual(UNKNOWN.map(() => 'allow'));
    expect(UNKNOWN.map((agent) => verdict(bash(command, agent)))).toStrictEqual(UNKNOWN.map(() => 'deny'));
  });
});

describe('rolhek-lezen/AC-18: an unknown subagent searches for gh text, but reads no gh configuration', () => {
  test.each(UNKNOWN)("rolhek-lezen/AC-18: %s may run git grep -F -e 'gh pr list' -- docs", (agent) => {
    expect(verdict(bash("git grep -n -F -e 'gh pr list' -- docs", agent))).toBe('allow');
    expect(verdict(bash("git grep -c -F -e 'api.github.com'", agent))).toBe('allow');
  });

  test.each([
    { command: 'cat ~/.config/gh/hosts.yml', base: 'ls docs/gh' },
    { command: 'ls ~/.config/gh', base: 'ls docs/gh' },
    { command: 'git credential fill', base: "git grep -c -F -e 'git credential'" },
    { command: "git grep -F -e 'gh pr merge'", base: "git grep -F -e 'gh pr list'" },
    { command: "git grep -n -F -e 'gh pr list' -- docs # x", base: "git grep -n -F -e 'gh pr list' -- docs" },
    { command: 'git grep -e gh | sh', base: 'git grep -e gh | head -n 5' },
  ])('rolhek-lezen/AC-18: $command → deny for every unknown subagent', ({ command, base }) => {
    expect(UNKNOWN.map((agent) => verdict(bash(base, agent)))).toStrictEqual(UNKNOWN.map(() => 'allow'));
    expect(UNKNOWN.map((agent) => verdict(bash(command, agent)))).toStrictEqual(UNKNOWN.map(() => 'deny'));
  });
});

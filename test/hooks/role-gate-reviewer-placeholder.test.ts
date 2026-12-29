// Spec issue-leerpunt (review item of PR b): gh fills its old placeholders `:owner`, `:repo` and `:branch` in the whole
// endpoint, so the reviewer's own `gh api` list refuses them in a query or a search too.
import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { decide, loadConfig } from '../../rails/hooks/lib/role-gate.mjs';

const config = loadConfig(readFileSync('.claude/gates.json', 'utf8'));

function reasons(command: string, agent = 'reviewer') {
  return decide(
    { tool_name: 'Bash', tool_input: { command }, agent_type: agent },
    {
      root: '/repo',
      cwd: '/repo',
      config,
      read: () => null,
      committed: () => false,
      isDir: () => false,
      branch: 'feat/x',
    },
  ).deny;
}

const PULLS = 'repos/{owner}/{repo}/pulls';
const SEARCH = 'search/issues?q=repo:{owner}/{repo}';

describe('issue-leerpunt: the reviewer list refuses the old gh placeholders', () => {
  test.each([`${PULLS}?head=o:topic`, `${SEARCH}+ratchet`, `${SEARCH}+label:leerpunt`])(
    'the same endpoint without a placeholder passes: %s',
    (endpoint) => {
      expect(reasons(`gh api "${endpoint}"`)).toStrictEqual([]);
    },
  );

  test.each([
    `${PULLS}?head=:owner`,
    `${PULLS}?head=o::repo`,
    `${PULLS}?base=:branch`,
    `${SEARCH}+:owner`,
    `${SEARCH}+:repo`,
    `${SEARCH}+head::branch`,
  ])('%s is refused', (endpoint) => {
    expect(reasons(`gh api "${endpoint}"`)).not.toStrictEqual([]);
    expect(reasons(`gh api "${endpoint}"`, 'unknown-role')).not.toStrictEqual([]);
  });
});

// Spec github-route AC-18 (ADR 0120), build PR b: the reviewer reads check-runs under the rules of rolhek-lezen/AC-21.
// Black box: `decide` with a stub context, because only the form of the command counts.
import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { decide, loadConfig } from '../../rails/hooks/lib/role-gate.mjs';

const config = loadConfig(readFileSync('.claude/gates.json', 'utf8'));

function run(command: string, agent = 'reviewer') {
  const decision = decide(
    { tool_name: 'Bash', tool_input: { command }, agent_type: agent },
    {
      root: '/repo',
      cwd: '/repo',
      config,
      read: () => null,
      committed: () => false,
      isDir: () => false,
      branch: 'feat/x',
      networkForms: [],
    },
  );
  return { deny: decision.deny, ask: decision.ask };
}

const RUNS = 'repos/{owner}/{repo}/commits/0123abc/check-runs';
const SHA40 = '0123456789abcdef0123456789abcdef01234567';

describe('the reviewer reads check-runs', () => {
  test.each([
    `gh api "${RUNS}"`,
    `gh api '${RUNS}'`,
    `gh api "repos/{owner}/{repo}/commits/${SHA40}/check-runs"`,
    `gh api --paginate "${RUNS}" --jq '.check_runs[] | {id, name, status, conclusion}'`,
    `gh api "${RUNS}" --jq '[.check_runs[] | select(.conclusion=="failure") | {id, name}]'`,
    `gh api "${RUNS}?per_page=100"`,
  ])('github-route/AC-18: passes (%s)', (command) => {
    expect(run(command)).toStrictEqual({ deny: [], ask: [] });
  });

  test('github-route/AC-18: passes for an unknown subagent too', () => {
    expect(run(`gh api "${RUNS}"`, 'unknown')).toStrictEqual({ deny: [], ask: [] });
  });
});

describe('what stays refused on check-runs', () => {
  test.each([
    `gh api -X POST "${RUNS}"`,
    `gh api --method PATCH "${RUNS}"`,
    `gh api -f name=x "${RUNS}"`,
    `gh api -F name=x "${RUNS}"`,
    `gh api --field name=x "${RUNS}"`,
    `gh api --raw-field name=x "${RUNS}"`,
    `gh api --input body.json "${RUNS}"`,
    'gh api -X POST "repos/{owner}/{repo}/check-runs"',
    'gh api --method PATCH "repos/{owner}/{repo}/check-runs/1"',
    // the rules of rolhek-lezen/AC-21 hold for this path too
    `gh api ${RUNS}`,
    `gh api "${RUNS}" --jq env`,
    `gh api -q .total_count "${RUNS}"`,
    'gh api "repos/other/repo/commits/0123abc/check-runs"',
    'gh api "repos/{owner}/{repo}/commits/main/check-runs"',
    `gh api "${RUNS}/extra"`,
    'gh api "repos/{owner}/{repo}/check-runs/1"',
  ])('github-route/AC-18: refused (%s)', (command) => {
    expect(run(command).deny).not.toStrictEqual([]);
  });
});

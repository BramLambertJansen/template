import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { dekt } from '../../scripts/kit/zonder-prompt.mjs';

// Spec agent-recepten/AC-9: the gh api deny rules name the endpoint or mutation, not a bare word, so a PR title with
// "statuses" or a read filter like --jq .merge_commit_sha is not refused. The role gate stays the primary defence.
const SETTINGS_PATH = path.resolve(import.meta.dirname, '../../.claude/settings.json');

function denyPatronen(): string[] {
  const data: unknown = JSON.parse(readFileSync(SETTINGS_PATH, 'utf8'));
  const permissions: unknown = typeof data === 'object' && data !== null ? Reflect.get(data, 'permissions') : undefined;
  const deny: unknown =
    typeof permissions === 'object' && permissions !== null ? Reflect.get(permissions, 'deny') : undefined;
  if (!Array.isArray(deny)) throw new Error('permissions.deny missing');
  return deny.flatMap((regel: unknown) =>
    typeof regel === 'string' && regel.startsWith('Bash(') && regel.endsWith(')') ? [regel.slice(5, -1)] : [],
  );
}

function dekkendeRegels(commando: string): string[] {
  return denyPatronen().filter((patroon) => dekt(patroon, commando));
}

const GRAPHQL_MUTATIONS = ['mergePullRequest', 'enablePullRequestAutoMerge', 'mergeBranch', 'enqueuePullRequest'];

const COVERED: string[] = [
  'gh api -X PUT "repos/{owner}/{repo}/pulls/1/merge"',
  'gh api -X POST "repos/{owner}/{repo}/merges" -f base=main',
  'gh api -X POST "repos/{owner}/{repo}/merge-upstream" -f branch=main',
  'gh api -X PUT "repos/{owner}/{repo}/pulls/1/ccr/auto_merge"',
  ...GRAPHQL_MUTATIONS.flatMap((m) => [
    `gh api graphql -f query='mutation{${m}(input:{})}'`,
    `gh api -f query='mutation{${m}(input:{})}' graphql`,
  ]),
  'gh api -X POST "repos/{owner}/{repo}/statuses/abc1234" -f state=success',
  'gh api -X POST "repos/{owner}/{repo}/check-runs" -f name=x',
  // Owner decision 2026-12-18 (plan Appendix B item 13): only writes to check-runs are refused; every write form of gh
  // api, before, between or after the endpoint.
  'gh api "repos/{owner}/{repo}/check-runs" -X POST -f name=x',
  'gh api --method POST "repos/{owner}/{repo}/check-runs"',
  'gh api "repos/{owner}/{repo}/check-runs" --method=POST',
  'gh api -XPATCH "repos/{owner}/{repo}/check-runs/1"',
  'gh api "repos/{owner}/{repo}/check-runs" -f name=x',
  'gh api -F name=x "repos/{owner}/{repo}/check-runs"',
  'gh api --paginate -F name=x "repos/{owner}/{repo}/check-runs"',
  'gh api "repos/{owner}/{repo}/check-runs" --field name=x',
  'gh api "repos/{owner}/{repo}/check-runs" --raw-field name=x',
  'gh api --input body.json "repos/{owner}/{repo}/check-runs"',
  'gh api -X POST "repos/{owner}/{repo}/pulls/1/reviews" -f event=APPROVE',
];

const NOT_COVERED: string[] = [
  'gh api "repos/{owner}/{repo}/pulls" -f title="read statuses and reviews" -f head=x -f base=main',
  'gh api "repos/{owner}/{repo}/pulls/1" --jq .merge_commit_sha',
  'gh api "repos/{owner}/{repo}/pulls/1" --jq .merged_at',
  'gh api --paginate "repos/{owner}/{repo}/issues/1/events" --jq \'.[] | select(.event == "merged")\'',
  'gh api "repos/{owner}/{repo}/pulls/1" --jq .auto_merge',
  'gh api "repos/{owner}/{repo}/commits/abc1234/status"',
  // Reads of check runs are allowed (owner decision 2026-12-18, plan Appendix B item 13).
  'gh api "repos/{owner}/{repo}/commits/abc1234/check-runs" --jq .total_count',
  'gh api --paginate "repos/{owner}/{repo}/commits/abc1234/check-runs" --jq \'.check_runs[] | {name, conclusion}\'',
  'gh api "repos/{owner}/{repo}/check-runs/1" --jq .conclusion',
  // A write whose field value contains check-runs, not its endpoint (review finding B1).
  'gh api "repos/{owner}/{repo}/pulls" -f title=x -f head=fix/narrow-check-runs-deny -f base=main',
  'gh api "repos/{owner}/{repo}/issues/5/comments" -f body="the check-runs read works"',
];

describe('gh api deny rules (agent-recepten/AC-9)', () => {
  test.each(COVERED)('agent-recepten/AC-9: covered by a deny rule: %s', (commando) => {
    expect(dekkendeRegels(commando).length).toBeGreaterThan(0);
  });

  test.each(NOT_COVERED)('agent-recepten/AC-9: not covered by any deny rule: %s', (commando) => {
    expect(dekkendeRegels(commando)).toEqual([]);
  });
});

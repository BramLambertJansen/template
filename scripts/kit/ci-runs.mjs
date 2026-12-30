// The `gh api` REST read of the CI runs of a branch, shared by metrics.mjs and metrics-trend.mjs (spec github-route): REST
// also works in cloud sessions, the GraphQL reads of gh do not.

/**
 * The `gh` arguments for one page of 100 runs; each run as `{ createdAt, headSha, conclusion, runAttempt }`.
 * With a period only the runs created in it.
 * @param {string} branch @param {number} page @param {{ from: string, to: string }} [period]
 */
export function runsArgs(branch, page, period) {
  const created = period === undefined ? '' : `&created=${encodeURIComponent(`${period.from}..${period.to}`)}`;
  return [
    'api',
    `repos/{owner}/{repo}/actions/runs?branch=${encodeURIComponent(branch)}&per_page=100&page=${String(page)}${created}`,
    '--jq',
    '[.workflow_runs[] | {createdAt: .created_at, headSha: .head_sha, conclusion, runAttempt: .run_attempt}]',
  ];
}

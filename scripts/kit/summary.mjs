// Notices on the PR (ADR 0070 point 3, meting-stuurt/AC-3): when $GITHUB_STEP_SUMMARY is set (in GitHub Actions), the
// text goes into the summary of the CI job, which shows on the PR; also when the job is red. Without that variable it does nothing.
import { appendFileSync } from 'node:fs';

/** @param {string} title @param {readonly string[]} lines */
export function toSummary(title, lines) {
  const file = process.env['GITHUB_STEP_SUMMARY'];
  if (file === undefined || file === '' || lines.length === 0) return;
  appendFileSync(file, `### ${title}\n\n\`\`\`text\n${lines.join('\n')}\n\`\`\`\n\n`);
}

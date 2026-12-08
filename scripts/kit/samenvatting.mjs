// Notices on the PR (ADR 0070 point 3, meting-stuurt/AC-3): when $GITHUB_STEP_SUMMARY is set (in GitHub Actions), the
// text goes into the summary of the CI job, which shows on the PR; also when the job is red. Without that variable it does nothing.
import { appendFileSync } from 'node:fs';

/** @param {string} titel @param {readonly string[]} regels */
export function naarSamenvatting(titel, regels) {
  const bestand = process.env['GITHUB_STEP_SUMMARY'];
  if (bestand === undefined || bestand === '' || regels.length === 0) return;
  appendFileSync(bestand, `### ${titel}\n\n\`\`\`text\n${regels.join('\n')}\n\`\`\`\n\n`);
}

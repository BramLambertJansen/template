import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';

// github-route/AC-1: the measurement record holds its recipe, a row per measured step for local and cloud, and one
// conclusion line that agrees with the rows of the last run.
// CHANGED (spec github-route Test plan 1, R-TEST-02): the conclusion rests on the cloud run of 2026-12-22, not on the first
// local run, whose deviations ADR 0120 answered; that column stays as it was measured.
const DOC = 'docs/operations/github-rest-metrics.md';

/** The section under `## <heading>` up to the next level-2 heading. */
function section(text: string, heading: string): string {
  const start = text.indexOf(`\n## ${heading}\n`);
  if (start === -1) throw new Error(`heading "## ${heading}" is missing`);
  const end = text.indexOf('\n## ', start + 1);
  return text.slice(start, end === -1 ? undefined : end);
}

const text = readFileSync(DOC, 'utf8');
const rows = section(text, 'Results')
  .split('\n')
  .filter((line) => line.startsWith('| ') && !line.startsWith('| Step') && !line.startsWith('|---'))
  .map((line) => line.split('|').slice(1, -1).map((cell) => cell.trim()));

const STEPS = [
  'POST `pulls`',
  'line 2',
  'line 3',
  '`subject_type` `file`',
  'GET `pulls/{n}/comments` after the push',
  'POST reply on own comment',
  '`user.type` `Bot`',
  '`env.TMPDIR`',
  'file under the sandbox `TMPDIR`',
  'GET `actions/jobs/{id}/logs`',
  'POST `issues`',
  'POST `issues/{n}/comments`',
  'PATCH `issues/{n}` closed as duplicate',
  '`lesson-check` run conclusion',
  'PATCH `pulls/{n}` closed',
];

describe('github-route/AC-1: measurement record', () => {
  test('github-route/AC-1: the recipe has one gh api call per step, bodies via --input', () => {
    const recipe = section(text, 'Recipe');

    expect(recipe).toContain('gh api -X POST "repos/{repo}/pulls" --input');
    expect(recipe).toContain('gh api -X POST "repos/{repo}/pulls/<n>/comments" --input');
    expect(recipe).toContain('/replies" --input');
    expect(recipe).toContain('actions/jobs/<id>/logs');
    expect(recipe).toContain('"state_reason":"duplicate"');
    expect(recipe).toContain('gh api -X PATCH "repos/{repo}/pulls/<n>" --input');
    expect(recipe).toContain("--jq 'env.TMPDIR'");
    expect(recipe).toContain('gh api -X POST "repos/{repo}/issues" --input');
    expect(recipe).toContain('issues/<dup>/comments');
    expect(recipe).toContain('commits/<sha>/check-runs');
  });

  test('github-route/AC-1: every step has a row with a local and a cloud result', () => {
    for (const step of STEPS) {
      const row = rows.find((cells) => cells[1]?.includes(step));
      expect(row, `row for ${step}`).toBeDefined();
      expect(row?.[2], `local result of ${step}`).not.toBe('');
      expect(row?.[3], `cloud result of ${step}`).not.toBe('');
    }
  });

  test('github-route/AC-1: one conclusion line, build follows or stop, agreeing with the cloud rows', () => {
    const conclusion = section(text, 'Conclusion')
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line === 'build follows' || line === 'stop');

    expect(conclusion).toHaveLength(1);

    // The TMPDIR comparison is recorded, not judged (github-route/AC-1 after the 2026-12-18 revision): a difference there is a finding.
    const deviation = rows
      .filter((cells) => !(cells[1] ?? '').includes('`env.TMPDIR`'))
      .some((cells) => /\b(fail|differs|refused)\b/i.test(cells[3] ?? ''));
    if (deviation) expect(conclusion[0]).toBe('stop');
  });

  test('github-route/AC-1: the local column keeps exactly the deviations ADR 0120 answered', () => {
    const deviating = rows.filter((cells) => /^(?:\*\*(?:fail|differs)|not measured)/.test(cells[2] ?? ''));
    expect(deviating.map((cells) => cells[0])).toEqual(['4', '6', '7']);
  });

  test('github-route/AC-1: not measured cloud cells are allowed only under a stop conclusion', () => {
    const open = rows.some((cells) => (cells[3] ?? '').startsWith('not measured'));
    const stop = /\nstop\n/.test(section(text, 'Conclusion'));

    if (open) expect(stop).toBe(true);
  });
});

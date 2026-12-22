import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';

// github-route/AC-1: the measurement record holds its recipe, a row per measured step for local and cloud, and one
// conclusion line that agrees with the rows of the last run.
// CHANGED (spec github-route Test plan 1, R-TEST-02): the conclusion rests on the cloud run of 2026-12-22, not on the first
// local run, whose deviations ADR 0120 answered; that column stays as it was measured.
const DOC = 'docs/operations/github-rest-meting.md';

/** The section under `## <kop>` up to the next level-2 heading. */
function sectie(tekst: string, kop: string): string {
  const start = tekst.indexOf(`\n## ${kop}\n`);
  if (start === -1) throw new Error(`heading "## ${kop}" is missing`);
  const einde = tekst.indexOf('\n## ', start + 1);
  return tekst.slice(start, einde === -1 ? undefined : einde);
}

const tekst = readFileSync(DOC, 'utf8');
const rijen = sectie(tekst, 'Results')
  .split('\n')
  .filter((regel) => regel.startsWith('| ') && !regel.startsWith('| Step') && !regel.startsWith('|---'))
  .map((regel) => regel.split('|').slice(1, -1).map((cel) => cel.trim()));

const STAPPEN = [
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
  '`leerpunt-check` run conclusion',
  'PATCH `pulls/{n}` closed',
];

describe('github-route/AC-1: measurement record', () => {
  test('github-route/AC-1: the recipe has one gh api call per step, bodies via --input', () => {
    const recept = sectie(tekst, 'Recipe');

    expect(recept).toContain('gh api -X POST "repos/{repo}/pulls" --input');
    expect(recept).toContain('gh api -X POST "repos/{repo}/pulls/<n>/comments" --input');
    expect(recept).toContain('/replies" --input');
    expect(recept).toContain('actions/jobs/<id>/logs');
    expect(recept).toContain('"state_reason":"duplicate"');
    expect(recept).toContain('gh api -X PATCH "repos/{repo}/pulls/<n>" --input');
    expect(recept).toContain("--jq 'env.TMPDIR'");
    expect(recept).toContain('gh api -X POST "repos/{repo}/issues" --input');
    expect(recept).toContain('issues/<dup>/comments');
    expect(recept).toContain('commits/<sha>/check-runs');
  });

  test('github-route/AC-1: every step has a row with a local and a cloud result', () => {
    for (const stap of STAPPEN) {
      const rij = rijen.find((cellen) => cellen[1]?.includes(stap));
      expect(rij, `row for ${stap}`).toBeDefined();
      expect(rij?.[2], `local result of ${stap}`).not.toBe('');
      expect(rij?.[3], `cloud result of ${stap}`).not.toBe('');
    }
  });

  test('github-route/AC-1: one conclusion line, build follows or stop, agreeing with the cloud rows', () => {
    const conclusie = sectie(tekst, 'Conclusion')
      .split('\n')
      .map((regel) => regel.trim())
      .filter((regel) => regel === 'build follows' || regel === 'stop');

    expect(conclusie).toHaveLength(1);

    // The TMPDIR comparison is recorded, not judged (github-route/AC-1 after the 2026-12-18 revision): a difference there is a finding.
    const afwijking = rijen
      .filter((cellen) => !(cellen[1] ?? '').includes('`env.TMPDIR`'))
      .some((cellen) => /\b(fail|differs|refused)\b/i.test(cellen[3] ?? ''));
    if (afwijking) expect(conclusie[0]).toBe('stop');
  });

  test('github-route/AC-1: the local column keeps exactly the deviations ADR 0120 answered', () => {
    const deviating = rijen.filter((cellen) => /^(?:\*\*(?:fail|differs)|not measured)/.test(cellen[2] ?? ''));
    expect(deviating.map((cellen) => cellen[0])).toEqual(['4', '6', '7']);
  });

  test('github-route/AC-1: not measured cloud cells are allowed only under a stop conclusion', () => {
    const open = rijen.some((cellen) => (cellen[3] ?? '').startsWith('not measured'));
    const stop = /\nstop\n/.test(sectie(tekst, 'Conclusion'));

    if (open) expect(stop).toBe(true);
  });
});

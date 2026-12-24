import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';

// Spec ontwerp-overnemen (5b): the UX mode of the reviewer. Each test looks only in its own section, so that a term
// elsewhere in the file does not count. The tests on wording in the skill `nieuw-scherm` and framework §8 are gone
// (refactor plan step 3b, R-TEST-02).
const reviewer = readFileSync('.claude/agents/reviewer.md', 'utf8');
// CHANGED (sharper-reviewer/AC-3): the checklist, the widths and the sentence on screenshots moved with every check kept from the
// UX mode to a file that the reviewer reads only for a screen, so these tests read them there. The mode itself must name it.
const uxChecklist = readFileSync('.claude/review/ux.md', 'utf8');

// From the heading `## <titel>` (at the start of a line) to the next level-2 heading, or the end.
function section(text: string, heading: string): string {
  const lines = text.split('\n');
  const start = lines.indexOf(heading);
  if (start === -1) return '';
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => line.startsWith('## '));
  return rest.slice(0, end === -1 ? rest.length : end).join('\n');
}

// GEWIJZIGD (english-conversion-rulebook/AC-14): the reviewer instruction is English; the headings are
// "## Spec review mode" and "## UX mode", the checklist terms English.
const modusUx = section(reviewer, '## UX mode');
const frontmatter = /^---\n([\s\S]*?)\n---\n/.exec(reviewer)?.[1] ?? '';

describe('reviewer: section UX mode', () => {
  test('ontwerp-overnemen/AC-11 english-conversion-rulebook/AC-14: heading "## UX mode" comes after "## Spec review mode"', () => {
    const lines = reviewer.split('\n');
    const specReview = lines.indexOf('## Spec review mode');
    const ux = lines.indexOf('## UX mode');

    expect(specReview, '## Spec review mode exists').toBeGreaterThan(-1);
    expect(ux, '## UX mode exists').toBeGreaterThan(-1);
    expect(ux).toBeGreaterThan(specReview);
  });

  test.each(['hierarchy', 'rhythm', 'consistency', 'empty', 'loading', 'error', '44 px', 'focus', 'text', 'reference'])(
    'ontwerp-overnemen/AC-11 english-conversion-rulebook/AC-14: UX mode names checklist term "%s"',
    (term) => {
      expect(uxChecklist.toLowerCase()).toContain(term);
    },
  );

  test.each([
    ['docs/ontwerp/', modusUx],
    ['.claude/review/ux.md', modusUx],
    ['375', uxChecklist],
    ['1280', uxChecklist],
    ['UX zonder screenshots: alleen op code getoetst', uxChecklist],
  ])('ontwerp-overnemen/AC-11: UX mode names "%s"', (term, text) => {
    expect(text).toContain(term);
  });

  test('ontwerp-overnemen/AC-12: tools stay Read, Grep, Glob, Bash and the report is under "## Bevindingen"', () => {
    expect(frontmatter).toMatch(/^tools: Read, Grep, Glob, Bash$/m);
    expect(reviewer).toContain('## Bevindingen');
    expect(modusUx.length, 'section UX mode exists').toBeGreaterThan(0);
  });
});

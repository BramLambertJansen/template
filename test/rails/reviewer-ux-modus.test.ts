import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';

// Spec ontwerp-overnemen (5b): the UX mode of the reviewer. Each test looks only in its own section, so that a term
// elsewhere in the file does not count. The tests on wording in the skill `nieuw-scherm` and framework §8 are gone
// (refactor plan step 3b, R-TEST-02).
const reviewer = readFileSync('.claude/agents/reviewer.md', 'utf8');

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

describe('reviewer: sectie UX mode', () => {
  test('ontwerp-overnemen/AC-11 english-conversion-rulebook/AC-14: kop "## UX mode" staat na "## Spec review mode"', () => {
    const lines = reviewer.split('\n');
    const specReview = lines.indexOf('## Spec review mode');
    const ux = lines.indexOf('## UX mode');

    expect(specReview, '## Spec review mode bestaat').toBeGreaterThan(-1);
    expect(ux, '## UX mode bestaat').toBeGreaterThan(-1);
    expect(ux).toBeGreaterThan(specReview);
  });

  test.each(['hierarchy', 'rhythm', 'consistency', 'empty', 'loading', 'error', '44 px', 'focus', 'text', 'reference'])(
    'ontwerp-overnemen/AC-11 english-conversion-rulebook/AC-14: UX mode noemt checklistterm "%s"',
    (term) => {
      expect(modusUx.toLowerCase()).toContain(term);
    },
  );

  test.each(['docs/ontwerp/', '375', '1280', 'UX zonder screenshots: alleen op code getoetst'])(
    'ontwerp-overnemen/AC-11: UX mode noemt "%s"',
    (term) => {
      expect(modusUx).toContain(term);
    },
  );

  test('ontwerp-overnemen/AC-12: tools blijven Read, Grep, Glob, Bash en het rapport staat onder "## Bevindingen"', () => {
    expect(frontmatter).toMatch(/^tools: Read, Grep, Glob, Bash$/m);
    expect(reviewer).toContain('## Bevindingen');
    expect(modusUx.length, 'sectie UX mode bestaat').toBeGreaterThan(0);
  });
});

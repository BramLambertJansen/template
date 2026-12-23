// Spec issue-leerpunt/AC-10 (ADR 0120), skill half: the cleanup of `opleveren` files the lessons that a landed PR carries
// in its body.
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

const skill = readFileSync('.claude/skills/opleveren/SKILL.md', 'utf8');

/** The numbered steps of the section `## Cleanup`, the last section of the skill. */
function cleanupSteps(): string[] {
  const from = skill.search(/^## Cleanup$/m);
  if (from === -1) return [];
  return skill
    .slice(from)
    .split(/^(?=\d+\. )/m)
    .slice(1)
    .map((step) => step.replace(/\s+/g, ' '));
}

test('issue-leerpunt/AC-10: a cleanup step files each "## Lesson (to file)" section of a landed PR', () => {
  const filing = cleanupSteps().filter((step) => step.includes('## Lesson (to file)'));
  expect(filing).toHaveLength(1);
  expect(filing[0]).toContain('pnpm issue:leerpunt create <title-file> <body-file>');
  expect(filing[0]).toMatch(/\b(?:each|every)\b/i);
});

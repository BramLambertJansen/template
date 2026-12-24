// Spec issue-leerpunt/AC-10 (ADR 0120), skill half: the cleanup of `deliver` files the lessons that a landed PR carries
// in its body.
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

const skill = readFileSync('.claude/skills/deliver/cleanup.md', 'utf8');

// CHANGED (deliver/AC-9, R-TEST-02): the filing stands in the first paragraph of `## Cleanup`, no longer in a numbered step.
/** The paragraphs of the section `## Cleanup`, the last section of the file; a numbered step is one of its own. */
function cleanupParts(): string[] {
  const from = skill.search(/^## Cleanup$/m);
  if (from === -1) return [];
  return skill
    .slice(from)
    .split(/^(?=\d+\. )|\n\n/m)
    .map((part) => part.replace(/\s+/g, ' '));
}

test('issue-leerpunt/AC-10: a cleanup step files each "## Lesson (to file)" section of a landed PR', () => {
  const filing = cleanupParts().filter((step) => step.includes('## Lesson (to file)'));
  expect(filing).toHaveLength(1);
  expect(filing[0]).toContain('pnpm issue:leerpunt create <title-file> <body-file>');
  expect(filing[0]).toMatch(/\b(?:each|every)\b/i);
});

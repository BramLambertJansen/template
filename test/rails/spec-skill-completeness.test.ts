import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from 'vitest';

// Lesson #1145: a check that asks a scan whether the scan found everything is green by construction.
const SKILL = path.join(import.meta.dirname, '../../.claude/skills/spec/SKILL.md');

/** The bullet of step 6 (closing check) that cites lesson #1145; '' when there is none. */
function bullet(): string {
  const step = /^6\. Closing check[\s\S]*?(?=^7\. )/m.exec(readFileSync(SKILL, 'utf8'))?.[0] ?? '';
  return step.split(/^\s*- /m).find((text) => /#1145\b/.test(text)) ?? '';
}

test('the closing check of the skill spec asks for proof from outside the scan when a scan claims to find every item', () => {
  const text = bullet();

  expect(text).toMatch(/\bscan\b[\s\S]*\bevery\b/i);
  expect(text).toMatch(/\boutside\b[^;:]*\bscan\b/i);
  expect(text).toMatch(/\bindependent/i);
  expect(text).toMatch(/\b(?:frozen|freezes?)\b/i);
  expect(text).toMatch(/\bfixture\b/i);
  expect(text).toMatch(/\bown form\b/i);
  expect(text).toMatch(/\bexception list\b/i);
});

test('the closing check of the skill spec holds a list derived from that proof to the same rule', () => {
  const derived =
    bullet()
      .split(';')
      .find((clause) => /\bderived\b/i.test(clause)) ?? '';

  expect(derived).toMatch(/\bfixture\b/i);
  expect(derived).toMatch(/\bsame\b/i);
});

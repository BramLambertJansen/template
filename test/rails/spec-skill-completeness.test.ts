import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';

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

describe('the skill spec on a criterion that refuses something (lesson #1890)', () => {
  const skill = readFileSync(SKILL, 'utf8');
  const rule = /^ {3}- (an AC that refuses[^\n]*#1890\);)$/m.exec(skill)?.[1] ?? '';

  test('the skill spec asks for the whole class or what alone is allowed, never the list of the request', () => {
    expect(rule).toContain('names the whole class');
    expect(rule).toContain('or what alone is allowed');
    expect(rule).toContain('are examples, never the list');
  });

  test('the skill spec refuses a form that the request left out, or puts it to the owner with the wider class as recommendation', () => {
    expect(rule).toContain(
      'is refused too, or goes to the owner as an open question with that wider class as the `Recommendation:`',
    );
  });

  test('the skill spec asks for a comparison with the other program that reads the input, before the build', () => {
    expect(rule).toMatch(
      /Another program reads the same input[^:]*: the Test plan compares both on generated input before the build/,
    );
  });

  test('the brief follows the same rule for a line that refuses something', () => {
    const brief = skill.split('\n## Brief (full)\n')[1]?.split('\n## Spec (ultra)\n')[0] ?? '';
    expect(brief).toMatch(
      /^- A line that refuses something follows the same rule as on ultra: the whole class, or what alone is allowed \(step 6\)\.$/m,
    );
  });
});

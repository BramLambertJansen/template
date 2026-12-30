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

const REFUSAL_FILES = ['.claude/skills/spec/SKILL.md', 'starter/.claude/skills/spec/SKILL.md'];

describe.each(REFUSAL_FILES)('a criterion that refuses something, in %s (lesson #1890)', (file) => {
  const skill = readFileSync(path.join(import.meta.dirname, '../..', file), 'utf8');
  const rule = /^ {3}- (an AC that refuses something [^\n]*;)$/m.exec(skill)?.[1] ?? '';

  test('the skill spec asks for the whole class or what alone is allowed, and reads the forms of the request as examples', () => {
    expect(rule).toContain('names the whole class');
    expect(rule).toContain('or what alone is allowed');
    expect(rule).toContain('are examples, unless the owner says the list is complete');
  });

  test('the skill spec refuses what is clearly the same thing, and asks the owner about a class that also stops harmless input', () => {
    expect(rule).toContain('What is clearly the same thing is refused too');
    expect(rule).toContain(
      'a class that also stops harmless input names that input and goes to the owner as an open question with a `Recommendation:`',
    );
  });

  test('the skill spec asks for a test before the code that compares the refusal with the other program that reads the input', () => {
    expect(rule).toMatch(
      /Another program reads the same input[^:]*: a test, written before the code, gives generated input to the refusal and to that program and compares the answers/,
    );
  });

  test('the brief follows the same rule for a line that refuses something', () => {
    const brief = skill.split('\n## Brief (full)\n')[1]?.split('\n## Spec (ultra)\n')[0] ?? '';
    const line = /^- A line that refuses something [^\n]*$/m.exec(brief)?.[0] ?? '';
    expect(line).toContain('names the whole class or what alone is allowed, as in step 6');
    expect(line).toContain('ask the owner before the build');
    expect(line).toContain('is a "Done when" line of its own');
  });
});

test('the skill spec of the template puts the limits of the role gate before the wider class', () => {
  const rule = /^ {3}- an AC that refuses something [^\n]*$/m.exec(readFileSync(SKILL, 'utf8'))?.[0] ?? '';
  expect(rule).toContain('For the role gate R-ROLE-10 and R-ROLE-11 go first');
});

test('skill-additions/AC-6: in step 6 of the skill spec of the template the line on a hook in queries.ts stands directly under the one on stubs, and equals the line in the starter skill', () => {
  const read = (file: string) => readFileSync(path.join(import.meta.dirname, '../..', file), 'utf8');
  const step = /^6\. Closing check[\s\S]*?(?=^7\. )/m.exec(read('.claude/skills/spec/SKILL.md'))?.[0] ?? '';
  const lines = step.split('\n');
  const stubs = lines.findIndex((line) => line.startsWith('   - after spec review, the developer stubs new modules'));
  const under = lines[stubs + 1] ?? '';
  const starter = read('starter/.claude/skills/spec/SKILL.md')
    .split('\n')
    .filter((line) => line.includes('hook in `queries.ts`'));
  const bound = /^```text\n( {3}- a new or changed hook[^\n]*)\n```$/m.exec(
    read('docs/template/specs/skill-additions.md'),
  )?.[1];

  expect(stubs).toBeGreaterThanOrEqual(0);
  expect(starter).toHaveLength(1);
  expect(bound).toBe(starter[0]);
  expect(under).toContain('a new or changed hook in `queries.ts` (query or mutation)');
  expect(under).toContain('the spec gives its name, input and result under "Reuse and UX"');
  expect(under).toContain('the tester and the developer both build on it');
  expect(under).toBe(starter[0]);
});

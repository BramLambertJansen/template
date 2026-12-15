import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';

// Lesson #1081: the tester's tests contradicted each other for ACs that apply together (a ban in one AC broke the
// exception from another). Spec, tester and reviewer only looked per AC. Structure test on lesson number and key word,
// not on the sentence (pattern of test/hooks/agent-teksten.test.ts, heeftRegel).
const lees = (pad: string): string => readFileSync(pad, 'utf8');

/** Point `n` of a numbered list: the line that starts with `n. `. */
function punt(tekst: string, n: number): string {
  return tekst.split('\n').find((regel) => regel.startsWith(`${String(n)}. `)) ?? '';
}

const heeftRegel = (tekst: string, delen: readonly string[]): boolean =>
  tekst.split('\n').some((regel) => delen.every((deel) => regel.includes(deel)));

describe('lesson #1081: ACs that apply together over the same output', () => {
  // GEWIJZIGD (english-conversion-rulebook/AC-16): the spec skill is English; the same key words in English.
  test('lesson #1081 english-conversion-rulebook/AC-16 the closing check of the skill spec requires that a ban names the exception with its AC id', () => {
    const spec = lees('.claude/skills/spec/SKILL.md');
    const regels = spec.split('\n').filter((regel) => regel.startsWith('   - '));
    expect(heeftRegel(regels.join('\n'), ['#1081', 'exception', 'id of that AC'])).toBe(true);
  });

  // GEWIJZIGD (english-conversion-rulebook/AC-14): the tester instruction is English; the same key words in English.
  test('lesson #1081 english-conversion-rulebook/AC-14 tester point 2 limits a ban to the object of the AC and lays absence assertions side by side', () => {
    const twee = punt(lees('.claude/agents/tester.md'), 2);
    expect(heeftRegel(twee, ['#1081', 'object of that AC', 'absence assertion', 'contradiction'])).toBe(true);
  });

  // GEWIJZIGD (english-conversion-rulebook/AC-14): the reviewer instruction is English; the same key words in English.
  test('lesson #1081 english-conversion-rulebook/AC-14 reviewer point 3 checks the tests per AC and against each other', () => {
    const drie = punt(lees('.claude/agents/reviewer.md'), 3);
    expect(heeftRegel(drie, ['#1081', 'against each other', 'same data'])).toBe(true);
  });
});

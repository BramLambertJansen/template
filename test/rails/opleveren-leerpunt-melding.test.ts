import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { expectAbsent } from '../support/absence.ts';

// Lesson #560 (owner decision 26-11-2026, option b; spec leerlus AC-3): the lesson step of `deliver` reports only the
// issue number of a lesson, not the text, and the skill ends with a fixed line that the session is done.
const PARTS = ['SKILL', 'pull-request', 'landing', 'cleanup', 'lessons'];
const part = (name: string): string => {
  const file = `.claude/skills/deliver/${name}.md`;
  return existsSync(file) ? readFileSync(file, 'utf8') : '';
};
const skill = PARTS.map(part).join('\n');
const SPEC = readFileSync('docs/template/specs/leerlus.md', 'utf8');
// GEWIJZIGD (english-conversion-rulebook/AC-18): the skill and the quote in spec leerlus are English. SESSIEREGEL and
// MELDING take the English sentences (were 'Werkstraat schoon; begin een nieuwe sessie voor nieuw werk.' and 'meld
// alleen het issuenummer (#<nr>), niet de tekst'); the Dutch absence check TOON keeps its place with SHOW_EN beside it.
const SESSION_LINE = 'Workflow clean; start a new session for new work.';
const MESSAGE = 'report only the issue number (#<nr>), not the text';
const SHOW = /toon de (?:hele )?(?:leerpunt)?tekst/i;
const EXAMPLES = {
  recognizes: ['--label leerpunt) en toon de tekst.', 'toon de hele tekst', 'toon de leerpunttekst'],
  allows: ['meld alleen het issuenummer (#<nr>), niet de tekst', MESSAGE, 'toon de PR'],
} as const;
const SHOW_EN = /show the (?:whole |full )?(?:lesson )?text/i;
const EXAMPLES_EN = {
  recognizes: ['--label leerpunt) and show the text.', 'show the whole text', 'show the lesson text'],
  allows: [MESSAGE, 'show the PR', 'shows the text'],
} as const;

/** Backticks removed and whitespace collapsed (line breaks in markdown). */
const flat = (text: string): string => text.replace(/`/g, '').replace(/\s+/g, ' ');

describe('leerlus/AC-3 lesson #560: report the lesson only by number', () => {
  test('leerlus/AC-3 the final step reports only the issue number', () => {
    const text = flat(part('lessons'));
    // CHANGED (deliver/AC-9, R-TEST-02): read from lessons.md, from its first line; was step `8. Lesson`.
    const start = text.indexOf('Lesson (ADR 0059)');
    expect(start).toBeGreaterThanOrEqual(0);
    expect(text.slice(start)).toContain(MESSAGE);
  });

  test('leerlus/AC-3 the skill nowhere says that the agent shows the text of the lesson', () => {
    expectAbsent(flat(skill), SHOW, EXAMPLES);
    expectAbsent(flat(skill), SHOW_EN, EXAMPLES_EN);
  });

  test('leerlus/AC-3 the spec names the same final step and does not show the text', () => {
    expect(flat(SPEC)).toContain(MESSAGE);
    expectAbsent(flat(SPEC), SHOW, EXAMPLES);
    expectAbsent(flat(SPEC), SHOW_EN, EXAMPLES_EN);
  });
});

describe('leerlus/AC-3 lesson #560: the skill ends with the fixed session line', () => {
  // CHANGED (deliver/AC-9, R-TEST-02): the last line of cleanup.md, the last file that a delivery reads.
  test('leerlus/AC-3 the last line of cleanup.md names the session line, after the final report', () => {
    const lines = part('cleanup')
      .split('\n')
      .filter((line) => line.trim() !== '');
    expect(flat(lines.at(-1) ?? '')).toContain(SESSION_LINE);
    expect(lines.findIndex((line) => line.startsWith('7. Final report'))).toBeGreaterThanOrEqual(0);
    expect(PARTS.filter((name) => part(name).includes(SESSION_LINE))).toStrictEqual(['cleanup']);
  });
});

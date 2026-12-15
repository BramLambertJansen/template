import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { expectAbsent } from '../support/absence.ts';

// Lesson #560 (owner decision 26-11-2026, option b; spec leerlus AC-3): the final step of `opleveren` reports only the
// issue number of a lesson, not the text, and the skill ends with a fixed line that the session is done.
const SKILL = '.claude/skills/opleveren/SKILL.md';
const skill = existsSync(SKILL) ? readFileSync(SKILL, 'utf8') : '';
const SPEC = readFileSync('docs/template/specs/leerlus.md', 'utf8');
// GEWIJZIGD (english-conversion-rulebook/AC-18): the skill and the quote in spec leerlus are English. SESSIEREGEL and
// MELDING take the English sentences (were 'Werkstraat schoon; begin een nieuwe sessie voor nieuw werk.' and 'meld
// alleen het issuenummer (#<nr>), niet de tekst'); the Dutch absence check TOON keeps its place with TOON_EN beside it.
const SESSIEREGEL = 'Workflow clean; start a new session for new work.';
const MELDING = 'report only the issue number (#<nr>), not the text';
const TOON = /toon de (?:hele )?(?:leerpunt)?tekst/i;
const VOORBEELDEN = {
  recognizes: ['--label leerpunt) en toon de tekst.', 'toon de hele tekst', 'toon de leerpunttekst'],
  allows: ['meld alleen het issuenummer (#<nr>), niet de tekst', MELDING, 'toon de PR'],
} as const;
const TOON_EN = /show the (?:whole |full )?(?:lesson )?text/i;
const VOORBEELDEN_EN = {
  recognizes: ['--label leerpunt) and show the text.', 'show the whole text', 'show the lesson text'],
  allows: [MELDING, 'show the PR', 'shows the text'],
} as const;

/** Backticks removed and whitespace collapsed (line breaks in markdown). */
const flat = (text: string): string => text.replace(/`/g, '').replace(/\s+/g, ' ');

/** Text from the heading `## Cleanup` to the next level-2 heading, or to the end. */
function opruimen(text: string): string {
  // GEWIJZIGD (english-conversion-rulebook/AC-18): the heading is English; was /^## Opruimen/m.
  const from = text.search(/^## Cleanup/m);
  if (from === -1) return '';
  const rest = text.slice(from);
  const kop = rest.indexOf('\n') + 1;
  const to = rest.slice(kop).search(/^## /m);
  return to === -1 ? rest : rest.slice(0, kop + to);
}

describe('leerlus/AC-3 lesson #560: report the lesson only by number', () => {
  test('leerlus/AC-3 the final step reports only the issue number', () => {
    const text = flat(skill);
    // GEWIJZIGD (english-conversion-rulebook/AC-18): the slice starts at step `8. Lesson`; was 'Loop de signaalmomenten'.
    const start = text.indexOf('8. Lesson');
    expect(start).toBeGreaterThanOrEqual(0);
    expect(text.slice(start)).toContain(MELDING);
  });

  test('leerlus/AC-3 the skill nowhere says that the agent shows the text of the lesson', () => {
    expectAbsent(flat(skill), TOON, VOORBEELDEN);
    expectAbsent(flat(skill), TOON_EN, VOORBEELDEN_EN);
  });

  test('leerlus/AC-3 the spec names the same final step and does not show the text', () => {
    expect(flat(SPEC)).toContain(MELDING);
    expectAbsent(flat(SPEC), TOON, VOORBEELDEN);
    expectAbsent(flat(SPEC), TOON_EN, VOORBEELDEN_EN);
  });
});

describe('leerlus/AC-3 lesson #560: the skill ends with the fixed session line', () => {
  test('leerlus/AC-3 the last line of Cleanup names the session line, after the final step', () => {
    const sectie = opruimen(skill);
    const regels = sectie.split('\n').filter((regel) => regel.trim() !== '');
    expect(flat(regels.at(-1) ?? '')).toContain(SESSIEREGEL);
    // GEWIJZIGD (english-conversion-rulebook/AC-18): after step `8. Lesson`; was 'Loop de signaalmomenten'.
    const stap = flat(sectie).indexOf('8. Lesson');
    expect(stap).toBeGreaterThanOrEqual(0);
    expect(flat(sectie).indexOf(SESSIEREGEL)).toBeGreaterThan(stap);
  });
});

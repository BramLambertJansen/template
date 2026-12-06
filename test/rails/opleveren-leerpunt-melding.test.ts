import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { expectAbsent } from '../support/absence.ts';

// Leerpunt #560 (eigenaarbesluit 26-11-2026, optie b; spec leerlus AC-3): de slotstap van `opleveren` meldt alleen het
// issuenummer van een leerpunt, niet de tekst, en de skill eindigt met een vaste regel dat de sessie klaar is.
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

/** Backticks weg en witruimte samengevoegd (regelafbreking in markdown). */
const flat = (text: string): string => text.replace(/`/g, '').replace(/\s+/g, ' ');

/** Tekst vanaf de kop `## Cleanup` tot de volgende kop van niveau 2, of tot het einde. */
function opruimen(text: string): string {
  // GEWIJZIGD (english-conversion-rulebook/AC-18): the heading is English; was /^## Opruimen/m.
  const from = text.search(/^## Cleanup/m);
  if (from === -1) return '';
  const rest = text.slice(from);
  const kop = rest.indexOf('\n') + 1;
  const to = rest.slice(kop).search(/^## /m);
  return to === -1 ? rest : rest.slice(0, kop + to);
}

describe('leerlus/AC-3 leerpunt #560: het leerpunt alleen met nummer melden', () => {
  test('leerlus/AC-3 de slotstap meldt alleen het issuenummer', () => {
    const text = flat(skill);
    // GEWIJZIGD (english-conversion-rulebook/AC-18): the slice starts at step `8. Lesson`; was 'Loop de signaalmomenten'.
    const start = text.indexOf('8. Lesson');
    expect(start).toBeGreaterThanOrEqual(0);
    expect(text.slice(start)).toContain(MELDING);
  });

  test('leerlus/AC-3 de skill zegt nergens dat de agent de tekst van het leerpunt toont', () => {
    expectAbsent(flat(skill), TOON, VOORBEELDEN);
    expectAbsent(flat(skill), TOON_EN, VOORBEELDEN_EN);
  });

  test('leerlus/AC-3 de spec noemt dezelfde slotstap en toont de tekst niet', () => {
    expect(flat(SPEC)).toContain(MELDING);
    expectAbsent(flat(SPEC), TOON, VOORBEELDEN);
    expectAbsent(flat(SPEC), TOON_EN, VOORBEELDEN_EN);
  });
});

describe('leerlus/AC-3 leerpunt #560: de skill eindigt met de vaste sessieregel', () => {
  test('leerlus/AC-3 de laatste regel van Cleanup noemt de sessieregel, na de slotstap', () => {
    const sectie = opruimen(skill);
    const regels = sectie.split('\n').filter((regel) => regel.trim() !== '');
    expect(flat(regels.at(-1) ?? '')).toContain(SESSIEREGEL);
    // GEWIJZIGD (english-conversion-rulebook/AC-18): after step `8. Lesson`; was 'Loop de signaalmomenten'.
    const stap = flat(sectie).indexOf('8. Lesson');
    expect(stap).toBeGreaterThanOrEqual(0);
    expect(flat(sectie).indexOf(SESSIEREGEL)).toBeGreaterThan(stap);
  });
});

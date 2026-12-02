import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { expectAbsent } from '../support/absence.ts';

// Leerpunt #560 (eigenaarbesluit 26-11-2026, optie b; spec leerlus AC-3): de slotstap van `opleveren` meldt alleen het
// issuenummer van een leerpunt, niet de tekst, en de skill eindigt met een vaste regel dat de sessie klaar is.
const SKILL = '.claude/skills/opleveren/SKILL.md';
const skill = existsSync(SKILL) ? readFileSync(SKILL, 'utf8') : '';
const SPEC = readFileSync('docs/template/specs/leerlus.md', 'utf8');
const SESSIEREGEL = 'Werkstraat schoon; begin een nieuwe sessie voor nieuw werk.';
const MELDING = 'meld alleen het issuenummer (#<nr>), niet de tekst';
const TOON = /toon de (?:hele )?(?:leerpunt)?tekst/i;
const VOORBEELDEN = {
  recognizes: ['--label leerpunt) en toon de tekst.', 'toon de hele tekst', 'toon de leerpunttekst'],
  allows: [MELDING, 'toon de PR'],
} as const;

/** Backticks weg en witruimte samengevoegd (regelafbreking in markdown). */
const flat = (text: string): string => text.replace(/`/g, '').replace(/\s+/g, ' ');

/** Tekst vanaf de kop `## Opruimen` tot de volgende kop van niveau 2, of tot het einde. */
function opruimen(text: string): string {
  const from = text.search(/^## Opruimen/m);
  if (from === -1) return '';
  const rest = text.slice(from);
  const kop = rest.indexOf('\n') + 1;
  const to = rest.slice(kop).search(/^## /m);
  return to === -1 ? rest : rest.slice(0, kop + to);
}

describe('leerlus/AC-3 leerpunt #560: het leerpunt alleen met nummer melden', () => {
  test('leerlus/AC-3 de slotstap meldt alleen het issuenummer', () => {
    const text = flat(skill);
    expect(text.slice(text.indexOf('Loop de signaalmomenten'))).toContain(MELDING);
  });

  test('leerlus/AC-3 de skill zegt nergens dat de agent de tekst van het leerpunt toont', () => {
    expectAbsent(flat(skill), TOON, VOORBEELDEN);
  });

  test('leerlus/AC-3 de spec noemt dezelfde slotstap en toont de tekst niet', () => {
    expect(flat(SPEC)).toContain(MELDING);
    expectAbsent(flat(SPEC), TOON, VOORBEELDEN);
  });
});

describe('leerlus/AC-3 leerpunt #560: de skill eindigt met de vaste sessieregel', () => {
  test('leerlus/AC-3 de laatste regel van Opruimen noemt de sessieregel, na de slotstap', () => {
    const sectie = opruimen(skill);
    const regels = sectie.split('\n').filter((regel) => regel.trim() !== '');
    expect(flat(regels.at(-1) ?? '')).toContain(SESSIEREGEL);
    expect(flat(sectie).indexOf(SESSIEREGEL)).toBeGreaterThan(flat(sectie).indexOf('Loop de signaalmomenten'));
  });
});

import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';

// Leerpunt #1081: tests van de tester spraken elkaar tegen bij AC's die samen gelden (een verbod in de ene AC brak de
// uitzondering uit een andere). Spec, tester en reviewer keken alleen per AC. Structuurtoets op leerpuntnummer en kernwoord,
// niet op de zin (patroon van test/hooks/agent-teksten.test.ts, heeftRegel).
const lees = (pad: string): string => readFileSync(pad, 'utf8');

/** Punt `n` van een genummerde lijst: de regel die met `n. ` begint. */
function punt(tekst: string, n: number): string {
  return tekst.split('\n').find((regel) => regel.startsWith(`${String(n)}. `)) ?? '';
}

const heeftRegel = (tekst: string, delen: readonly string[]): boolean =>
  tekst.split('\n').some((regel) => delen.every((deel) => regel.includes(deel)));

describe("leerpunt #1081: AC's die samen gelden over dezelfde uitvoer", () => {
  // GEWIJZIGD (english-conversion-rulebook/AC-16): the spec skill is English; the same key words in English.
  test('leerpunt #1081 english-conversion-rulebook/AC-16 de afsluitcheck van de skill spec eist dat een verbod de uitzondering met AC-id noemt', () => {
    const spec = lees('.claude/skills/spec/SKILL.md');
    const regels = spec.split('\n').filter((regel) => regel.startsWith('   - '));
    expect(heeftRegel(regels.join('\n'), ['#1081', 'exception', 'id of that AC'])).toBe(true);
  });

  // GEWIJZIGD (english-conversion-rulebook/AC-14): the tester instruction is English; the same key words in English.
  test('leerpunt #1081 english-conversion-rulebook/AC-14 tester punt 2 beperkt een verbod tot het object van de AC en legt afwezigheidsasserties naast elkaar', () => {
    const twee = punt(lees('.claude/agents/tester.md'), 2);
    expect(heeftRegel(twee, ['#1081', 'object of that AC', 'absence assertion', 'contradiction'])).toBe(true);
  });

  // GEWIJZIGD (english-conversion-rulebook/AC-14): the reviewer instruction is English; the same key words in English.
  test('leerpunt #1081 english-conversion-rulebook/AC-14 reviewer punt 3 toetst de tests per AC en onderling', () => {
    const drie = punt(lees('.claude/agents/reviewer.md'), 3);
    expect(heeftRegel(drie, ['#1081', 'against each other', 'same data'])).toBe(true);
  });
});

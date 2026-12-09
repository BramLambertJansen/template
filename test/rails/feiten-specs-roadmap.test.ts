import { describe, expect, test } from 'vitest';
import * as checkRoadmap from '../../scripts/kit/check-roadmap.mjs';
import { lezerSecties, specs } from '../../scripts/kit/feiten-secties.mjs';
import { specsTekst, toText } from '../../scripts/kit/feiten-tekst.mjs';

// Lesson #1076 (spec roadmap-vinkjes, roadmap/AC-18): `feiten.mjs specs` reports already at the start that a spec that
// is not or partly built names a roadmap id, so docs/roadmap.md (protected) gets into the approval request and not only
// at check:roadmap in the pre-push. The recognition is the same regex as that of check:roadmap (VERWIJZING).

const MAP = 'docs/template/specs';
const PAD_A = `${MAP}/a.md`;
const ROADMAPREGEL =
  'roadmap: wordt een spec met een roadmap-id (ST-nn, roadmap stuk n) in je PR volledig gebouwd, dan moet docs/roadmap.md mee (beschermd: neem het op in het akkoordverzoek)';

function spec(namespace: string, acs: number, extra = ''): string {
  const regels = Array.from(
    { length: acs },
    (_, i) => `- **${namespace}/AC-${String(i + 1)}** — Gegeven iets, dan iets.`,
  );
  return [
    '---',
    'status: goedgekeurd',
    `namespace: ${namespace}`,
    '---',
    '',
    `# ${namespace}`,
    '',
    extra,
    '',
    '## Acceptatiecriteria',
    '',
    ...regels,
    '',
  ].join('\n');
}

const bestanden: Record<string, string> = {
  [PAD_A]: spec('a', 2, 'Hoort bij ST-03 op de roadmap.'),
  [`${MAP}/b.md`]: spec('b', 1, 'Hoort bij roadmap stuk 3f.'),
  [`${MAP}/c.md`]: spec('c', 1, 'Noemt geen roadmap-id.'),
  [`${MAP}/d.md`]: spec('d', 1, 'Was ST-07, al gebouwd.'),
  'test/dekking.test.ts': "test('a/AC-1: x', () => {});\ntest('d/AC-1: x', () => {});\n",
};
const namen = ['a.md', 'b.md', 'c.md', 'd.md'];
const lezer = {
  lees: (pad: string) => bestanden[pad] ?? null,
  lijst: (map: string) => (map === MAP ? namen : []),
  boom: () => ({ bestanden: Object.keys(bestanden), lees: (pad: string) => bestanden[pad] ?? null }),
};

function tekst(alle: boolean): string {
  return toText([{ naam: 'specs', inhoud: specsTekst(lezerSecties(lezer, { alle }).specs()) }]);
}

describe('roadmap/AC-18: feiten specs meldt een roadmap-id bij een niet of deels gebouwde spec', () => {
  test('roadmap/AC-18: check-roadmap exporteert VERWIJZING en specs() zet de eerste treffer daarvan in het veld roadmap', () => {
    const verwijzing: unknown = Reflect.get(checkRoadmap, 'VERWIJZING');
    expect(verwijzing, 'check-roadmap.mjs exporteert VERWIJZING').toBeInstanceOf(RegExp);
    const rijen: unknown = specs(lezer, MAP);
    expect(rijen).toContainEqual(expect.objectContaining({ spec: 'a.md', stand: 'deels', roadmap: 'ST-03' }));
    expect(rijen).toContainEqual(expect.objectContaining({ spec: 'b.md', stand: 'niet', roadmap: 'roadmap stuk 3f' }));
  });

  test('roadmap/AC-18: de tekst toont het roadmap-id achter de spec en één regel met docs/roadmap.md en het akkoordverzoek', () => {
    const uit = tekst(false);
    expect(uit).toContain('- a.md · deels 1/2 · ST-03');
    expect(uit).toContain('- b.md · goedgekeurd · roadmap stuk 3f');
    expect(uit).toMatch(/^- c\.md · goedgekeurd$/m);
    expect(uit.split('\n').filter((regel) => regel === ROADMAPREGEL)).toHaveLength(1);
  });

  test('roadmap/AC-18: een gebouwde spec met roadmap-id krijgt niets (ook met --alle), en zonder open id geen regel', () => {
    expect(tekst(true)).toMatch(/^- d\.md · gebouwd$/m);
    const zonder = { ...lezer, lijst: (map: string) => (map === MAP ? ['c.md', 'd.md'] : []) };
    const uit = toText([{ naam: 'specs', inhoud: specsTekst(lezerSecties(zonder, { alle: true }).specs()) }]);
    expect(uit).not.toContain('roadmap');
  });
});

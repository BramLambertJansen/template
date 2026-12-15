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
  'roadmap: if your PR fully builds a spec with a roadmap id (ST-nn, roadmap stuk n), docs/roadmap.md must change too (owner path: include it in the approval request)';

function spec(namespace: string, acs: number, extra = ''): string {
  const regels = Array.from(
    { length: acs },
    (_, i) => `- **${namespace}/AC-${String(i + 1)}** — Given something, then something.`,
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
  [PAD_A]: spec('a', 2, 'Belongs to ST-03 on the roadmap.'),
  [`${MAP}/b.md`]: spec('b', 1, 'Belongs to roadmap stuk 3f.'),
  [`${MAP}/c.md`]: spec('c', 1, 'Names no roadmap id.'),
  [`${MAP}/d.md`]: spec('d', 1, 'Was ST-07, already built.'),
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

describe('roadmap/AC-18: feiten specs reports a roadmap id for a spec that is not or partly built', () => {
  test('roadmap/AC-18: check-roadmap exports VERWIJZING and specs() puts its first match in the field roadmap', () => {
    const verwijzing: unknown = Reflect.get(checkRoadmap, 'VERWIJZING');
    expect(verwijzing, 'check-roadmap.mjs exports VERWIJZING').toBeInstanceOf(RegExp);
    const rijen: unknown = specs(lezer, MAP);
    expect(rijen).toContainEqual(expect.objectContaining({ spec: 'a.md', stand: 'deels', roadmap: 'ST-03' }));
    expect(rijen).toContainEqual(expect.objectContaining({ spec: 'b.md', stand: 'niet', roadmap: 'roadmap stuk 3f' }));
  });

  test('roadmap/AC-18: the text shows the roadmap id after the spec and one line with docs/roadmap.md and the approval request', () => {
    const uit = tekst(false);
    expect(uit).toContain('- a.md · deels 1/2 · ST-03');
    expect(uit).toContain('- b.md · goedgekeurd · roadmap stuk 3f');
    expect(uit).toMatch(/^- c\.md · goedgekeurd$/m);
    expect(uit.split('\n').filter((regel) => regel === ROADMAPREGEL)).toHaveLength(1);
  });

  test('roadmap/AC-18: a built spec with a roadmap id gets nothing (also with --alle), and without an open id there is no line', () => {
    expect(tekst(true)).toMatch(/^- d\.md · gebouwd$/m);
    const zonder = { ...lezer, lijst: (map: string) => (map === MAP ? ['c.md', 'd.md'] : []) };
    const uit = toText([{ naam: 'specs', inhoud: specsTekst(lezerSecties(zonder, { alle: true }).specs()) }]);
    expect(uit).not.toContain('roadmap');
  });
});

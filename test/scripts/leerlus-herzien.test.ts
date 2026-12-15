import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import {
  bewijsPlan,
  leesLeerpuntSectie,
  leesSjabloon,
  PLEK_SCHRAPPEN,
  sluitOordeel,
  toetsBody,
} from '../../scripts/kit/leerpunt.mjs';
import { leesGesloten } from '../../scripts/kit/leerpunt-bewijs.mjs';

// Learning loop also for removing and simplifying (ADR 0081, spec leerlus-herzien AC-2 to AC-5).
const velden = leesSjabloon(readFileSync('.github/ISSUE_TEMPLATE/leerpunt.yml', 'utf8'));

const ONDERBOUWING =
  'Meting: 90 s → 30 s (CI duration job x)\nOvername: check y catches the same\nTerugval: error z comes back';
const WAARDEN: Record<string, string> = {
  Soort: 'Efficiëntie van de code',
  Bron: 'PR #502',
  Kosten: '3 minuten per PR',
  'Generieke reproductie': '1. verse kopie\n2. pnpm gate:fast',
  'Voorstel voor de plek': PLEK_SCHRAPPEN,
  Onderbouwing: ONDERBOUWING,
  'Template-SHA van de app': 'a'.repeat(40),
  Eerder: '_No response_',
};
const body = (waarden: Record<string, string> = WAARDEN) =>
  velden
    .map((v) => v.label)
    .filter((label) => label in waarden)
    .map((label) => `### ${label}\n\n${waarden[label] ?? ''}`)
    .join('\n\n');
const met = (extra: Record<string, string>) => body({ ...WAARDEN, ...extra });

describe('leerlus-herzien/AC-2 rationale in the issue', () => {
  test.each([
    ['all three present', met({}), []],
    ['with bullet and bold', met({ Onderbouwing: '- **Meting:** 3 → 1 (lines)\n- Overname: x\n* Terugval: y' }), []],
    [
      'unknown with a reason counts as present',
      met({ Onderbouwing: ONDERBOUWING.replace('90 s', 'onbekend (cloud)') }),
      [],
    ],
    ['CRLF', met({}).replaceAll('\n', '\r\n'), []],
    ['numbered list', met({ Onderbouwing: '1. Meting: 3 → 1 (lines)\n2. Overname: x\n3. Terugval: y' }), []],
    ['Meting missing', met({ Onderbouwing: 'Overname: x\nTerugval: y' }), ['rationale missing: Meting']],
    [
      'Overname empty',
      met({ Onderbouwing: 'Meting: 1 → 0 (x)\nOvername:\nTerugval: y' }),
      ['rationale missing: Overname'],
    ],
    ['Terugval missing', met({ Onderbouwing: 'Meting: 1 → 0 (x)\nOvername: x' }), ['rationale missing: Terugval']],
    [
      'field empty',
      met({ Onderbouwing: '_No response_' }),
      ['rationale missing: Meting', 'rationale missing: Overname', 'rationale missing: Terugval'],
    ],
    [
      'free text without labels',
      met({ Onderbouwing: 'This check is slow and can go.' }),
      ['rationale missing: Meting', 'rationale missing: Overname', 'rationale missing: Terugval'],
    ],
    ['other place with an empty field', met({ 'Voorstel voor de plek': 'Check', Onderbouwing: '_No response_' }), []],
  ])('leerlus-herzien/AC-2: %s', (_naam, tekst, fouten) => {
    expect(toetsBody(tekst, velden)).toEqual(fouten);
  });

  test('leerlus-herzien/AC-2: other place without the field, and the field in the wrong place', () => {
    const zonder = Object.fromEntries(Object.entries(WAARDEN).filter(([k]) => k !== 'Onderbouwing'));
    expect(toetsBody(body({ ...zonder, 'Voorstel voor de plek': 'Check' }), velden)).toEqual([]);
    const verschoven =
      met({}).replace(`### Onderbouwing\n\n${ONDERBOUWING}\n\n`, '') + `\n\n### Onderbouwing\n\n${ONDERBOUWING}`;
    expect(toetsBody(verschoven, velden)).toEqual(['order: Template-SHA van de app', 'order: Eerder']);
  });
});

const sectie = (...regels: string[]) => ['## Leerpunt', '', ...regels, '', '## Test'].join('\n');
const SCHRAP = `- #9: trede ${PLEK_SCHRAPPEN}; bewijs meting: 90 s → 30 s (CI duration job x)`;
const issue = (plek: string) => ({ nummer: 9, labels: ['leerpunt'], body: met({ 'Voorstel voor de plek': plek }) });
const plan = (regel: string, plek = PLEK_SCHRAPPEN) =>
  bewijsPlan({ gesloten: [issue(plek)], body: sectie(regel), diff: [] });

describe('leerlus-herzien/AC-3 metrics as closing evidence', () => {
  test('leerlus-herzien/AC-3: the parser reads meting:', () => {
    // CHANGED (spec gedragsbaseline AC-1, ADR 0107): a line also has `baseline` and `geenBaseline`, null with meting:.
    expect(leesLeerpuntSectie(sectie(SCHRAP))).toEqual([
      {
        nummer: 9,
        trede: PLEK_SCHRAPPEN,
        pad: null,
        reden: null,
        meting: '90 s → 30 s (CI duration job x)',
        baseline: null,
        geenBaseline: null,
      },
    ]);
  });

  test.each([
    ['valid metrics', SCHRAP, null],
    ['with ->', `- #9: trede ${PLEK_SCHRAPPEN}; bewijs meting: 412 -> 120 lines (wc -l)`, null],
    ['unknown', `- #9: trede ${PLEK_SCHRAPPEN}; bewijs meting: onbekend → 30 s (CI)`, /not have the form/],
    ['without source', `- #9: trede ${PLEK_SCHRAPPEN}; bewijs meting: 90 s → 30 s`, /not have the form/],
    ['empty source', `- #9: trede ${PLEK_SCHRAPPEN}; bewijs meting: 90 → 30 ( )`, /not have the form/],
    ['two arrows', `- #9: trede ${PLEK_SCHRAPPEN}; bewijs meting: 5 → onbekend → 3 (b)`, /not have the form/],
    ['without arrow', `- #9: trede ${PLEK_SCHRAPPEN}; bewijs meting: 90 s (CI)`, /not have the form/],
    ['test path at this step', `- #9: trede ${PLEK_SCHRAPPEN}; bewijs test/a.test.ts`, /the evidence is "meting:/],
    ['no test at this step', `- #9: trede ${PLEK_SCHRAPPEN}; bewijs geen test: x`, /the evidence is "meting:/],
    ['metrics at another step', '- #9: trede Check; bewijs meting: 1 → 0 (x)', /belongs only to step/],
  ])('leerlus-herzien/AC-3: %s', (_naam, regel, fout) => {
    const uitslag = plan(regel);
    if (fout === null) {
      expect(uitslag.fouten).toEqual([]);
      expect(uitslag.runs).toEqual([]);
    } else expect(uitslag.fouten.join('\n')).toMatch(fout);
  });

  test('leerlus-herzien/AC-3: an issue with another place cannot close via this step', () => {
    expect(plan(SCHRAP, 'Check').fouten).toEqual([`#9: the issue has another place than ${PLEK_SCHRAPPEN}`]);
    expect(
      bewijsPlan({ gesloten: [{ nummer: 9, labels: ['leerpunt'] }], body: sectie(SCHRAP), diff: [] }).fouten,
    ).toEqual([`#9: the issue has another place than ${PLEK_SCHRAPPEN}`]);
  });

  test('leerlus-herzien/AC-3: the preparation step includes the issue body', () => {
    const node = { number: 9, body: '### Soort', labels: { nodes: [{ name: 'leerpunt' }] } };
    const data = { data: { repository: { pullRequest: { closingIssuesReferences: { nodes: [node] } } } } };
    expect(leesGesloten(data)).toEqual([{ nummer: 9, labels: ['leerpunt'], body: '### Soort' }]);
    expect(readFileSync('scripts/kit/leerpunt-bewijs.mjs', 'utf8')).toMatch(/nodes \{ number body labels/);
  });
});

describe('leerlus-herzien/AC-4 the owner merges', () => {
  // CHANGED (ADR 0078 points 1 and 2, revised in #696): pr:merge no longer gives a merge reason.
  // CHANGED (lesson #737): zonderTest no longer had a reader and was dropped; a metric remains valid evidence.
  test('leerlus-herzien/AC-4: metrics are valid evidence and bewijsPlan no longer gives zonderTest', () => {
    const uitslag = plan(SCHRAP);
    expect(uitslag.fouten).toEqual([]);
    expect(uitslag).not.toHaveProperty('zonderTest');
  });
});

describe('leerlus-herzien/AC-5 closing with metrics', () => {
  test('leerlus-herzien/AC-5: a merged PR with a meting: line is evidence (regression)', () => {
    expect(sluitOordeel(9, { prs: [{ merged: true, body: sectie(SCHRAP) }], comments: [] })).toBe('bewijs');
  });
});

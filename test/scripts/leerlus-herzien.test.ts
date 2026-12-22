import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { leesSjabloon, PLEK_SCHRAPPEN, sluitOordeel, toetsBody } from '../../scripts/kit/leerpunt.mjs';

// Learning loop also for removing and simplifying (ADR 0081, spec leerlus-herzien AC-2 and AC-5).
// CHANGED (spec leerpunt-bewijs-weg, owner decision 2026-12-22): the cases of AC-3 and AC-4 are gone with the
// evidence job that checked the metrics.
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

describe('leerlus-herzien/AC-5 closing with metrics', () => {
  test('leerlus-herzien/AC-5: a merged PR with a meting: line is evidence (regression)', () => {
    expect(sluitOordeel(9, { prs: [{ merged: true, body: sectie(SCHRAP) }], comments: [] })).toBe('bewijs');
  });
});

import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { readTemplate, DROP_SPOT, closingVerdict, checkBody } from '../../scripts/kit/leerpunt.mjs';

// Learning loop also for removing and simplifying (ADR 0081, spec leerlus-herzien AC-2 and AC-5).
// CHANGED (spec leerpunt-bewijs-weg, owner decision 2026-12-22): the cases of AC-3 and AC-4 are gone with the
// evidence job that checked the metrics.
const fields = readTemplate(readFileSync('.github/ISSUE_TEMPLATE/leerpunt.yml', 'utf8'));

const RATIONALE =
  'Meting: 90 s → 30 s (CI duration job x)\nOvername: check y catches the same\nTerugval: error z comes back';
const VALUES: Record<string, string> = {
  Soort: 'Efficiëntie van de code',
  Bron: 'PR #502',
  Kosten: '3 minuten per PR',
  'Generieke reproductie': '1. verse kopie\n2. pnpm gate:fast',
  'Voorstel voor de plek': DROP_SPOT,
  Onderbouwing: RATIONALE,
  'Template-SHA van de app': 'a'.repeat(40),
  Eerder: '_No response_',
};
const body = (values: Record<string, string> = VALUES) =>
  fields
    .map((v) => v.label)
    .filter((label) => label in values)
    .map((label) => `### ${label}\n\n${values[label] ?? ''}`)
    .join('\n\n');
const withIt = (extra: Record<string, string>) => body({ ...VALUES, ...extra });

describe('leerlus-herzien/AC-2 rationale in the issue', () => {
  test.each([
    ['all three present', withIt({}), []],
    ['with bullet and bold', withIt({ Onderbouwing: '- **Meting:** 3 → 1 (lines)\n- Overname: x\n* Terugval: y' }), []],
    [
      'unknown with a reason counts as present',
      withIt({ Onderbouwing: RATIONALE.replace('90 s', 'onbekend (cloud)') }),
      [],
    ],
    ['CRLF', withIt({}).replaceAll('\n', '\r\n'), []],
    ['numbered list', withIt({ Onderbouwing: '1. Meting: 3 → 1 (lines)\n2. Overname: x\n3. Terugval: y' }), []],
    ['Meting missing', withIt({ Onderbouwing: 'Overname: x\nTerugval: y' }), ['rationale missing: Meting']],
    [
      'Overname empty',
      withIt({ Onderbouwing: 'Meting: 1 → 0 (x)\nOvername:\nTerugval: y' }),
      ['rationale missing: Overname'],
    ],
    ['Terugval missing', withIt({ Onderbouwing: 'Meting: 1 → 0 (x)\nOvername: x' }), ['rationale missing: Terugval']],
    [
      'field empty',
      withIt({ Onderbouwing: '_No response_' }),
      ['rationale missing: Meting', 'rationale missing: Overname', 'rationale missing: Terugval'],
    ],
    [
      'free text without labels',
      withIt({ Onderbouwing: 'This check is slow and can go.' }),
      ['rationale missing: Meting', 'rationale missing: Overname', 'rationale missing: Terugval'],
    ],
    [
      'other place with an empty field',
      withIt({ 'Voorstel voor de plek': 'Check', Onderbouwing: '_No response_' }),
      [],
    ],
  ])('leerlus-herzien/AC-2: %s', (_name, text, errors) => {
    expect(checkBody(text, fields)).toEqual(errors);
  });

  test('leerlus-herzien/AC-2: other place without the field, and the field in the wrong place', () => {
    const without = Object.fromEntries(Object.entries(VALUES).filter(([k]) => k !== 'Onderbouwing'));
    expect(checkBody(body({ ...without, 'Voorstel voor de plek': 'Check' }), fields)).toEqual([]);
    const shifted =
      withIt({}).replace(`### Onderbouwing\n\n${RATIONALE}\n\n`, '') + `\n\n### Onderbouwing\n\n${RATIONALE}`;
    expect(checkBody(shifted, fields)).toEqual(['order: Template-SHA van de app', 'order: Eerder']);
  });
});

const section = (...lines: string[]) => ['## Leerpunt', '', ...lines, '', '## Test'].join('\n');
const DROP = `- #9: trede ${DROP_SPOT}; bewijs meting: 90 s → 30 s (CI duration job x)`;

describe('leerlus-herzien/AC-5 closing with metrics', () => {
  test('leerlus-herzien/AC-5: a merged PR with a meting: line is evidence (regression)', () => {
    expect(closingVerdict(9, { prs: [{ merged: true, body: section(DROP) }], comments: [] })).toBe('bewijs');
  });
});

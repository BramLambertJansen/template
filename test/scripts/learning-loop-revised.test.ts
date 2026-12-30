import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { readTemplate, DROP_SPOT, closingVerdict, checkBody } from '../../scripts/kit/lesson.mjs';

// Learning loop also for removing and simplifying (ADR 0081, spec leerlus-herzien AC-2 and AC-5).
// CHANGED (spec leerpunt-bewijs-weg, owner decision 2026-12-22): the cases of AC-3 and AC-4 are gone with the
// evidence job that checked the metrics.
const fields = readTemplate(readFileSync('.github/ISSUE_TEMPLATE/lesson.yml', 'utf8'));

const RATIONALE =
  'Metrics: 90 s → 30 s (CI duration job x)\nTakeover: check y catches the same\nFallback: error z comes back';
const VALUES: Record<string, string> = {
  Kind: 'Code efficiency',
  Source: 'PR #502',
  Cost: '3 minuten per PR',
  'Generic reproduction': '1. verse kopie\n2. pnpm gate:fast',
  'Proposed place': DROP_SPOT,
  Rationale: RATIONALE,
  'Template SHA of the app': 'a'.repeat(40),
  Earlier: '_No response_',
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
    ['with bullet and bold', withIt({ Rationale: '- **Metrics:** 3 → 1 (lines)\n- Takeover: x\n* Fallback: y' }), []],
    [
      'unknown with a reason counts as present',
      withIt({ Rationale: RATIONALE.replace('90 s', 'unknown (cloud)') }),
      [],
    ],
    ['CRLF', withIt({}).replaceAll('\n', '\r\n'), []],
    ['numbered list', withIt({ Rationale: '1. Metrics: 3 → 1 (lines)\n2. Takeover: x\n3. Fallback: y' }), []],
    ['Metrics missing', withIt({ Rationale: 'Takeover: x\nFallback: y' }), ['rationale missing: Metrics']],
    [
      'Takeover empty',
      withIt({ Rationale: 'Metrics: 1 → 0 (x)\nTakeover:\nFallback: y' }),
      ['rationale missing: Takeover'],
    ],
    ['Fallback missing', withIt({ Rationale: 'Metrics: 1 → 0 (x)\nTakeover: x' }), ['rationale missing: Fallback']],
    [
      'field empty',
      withIt({ Rationale: '_No response_' }),
      ['rationale missing: Metrics', 'rationale missing: Takeover', 'rationale missing: Fallback'],
    ],
    [
      'free text without labels',
      withIt({ Rationale: 'This check is slow and can go.' }),
      ['rationale missing: Metrics', 'rationale missing: Takeover', 'rationale missing: Fallback'],
    ],
    ['other place with an empty field', withIt({ 'Proposed place': 'Check', Rationale: '_No response_' }), []],
  ])('leerlus-herzien/AC-2: %s', (_name, text, errors) => {
    expect(checkBody(text, fields)).toEqual(errors);
  });

  test('leerlus-herzien/AC-2: other place without the field, and the field in the wrong place', () => {
    const without = Object.fromEntries(Object.entries(VALUES).filter(([k]) => k !== 'Rationale'));
    expect(checkBody(body({ ...without, 'Proposed place': 'Check' }), fields)).toEqual([]);
    const shifted = withIt({}).replace(`### Rationale\n\n${RATIONALE}\n\n`, '') + `\n\n### Rationale\n\n${RATIONALE}`;
    expect(checkBody(shifted, fields)).toEqual(['order: Template SHA of the app', 'order: Earlier']);
  });
});

const section = (...lines: string[]) => ['## Lesson', '', ...lines, '', '## Test'].join('\n');
const DROP = `- #9: step ${DROP_SPOT}; evidence metrics: 90 s → 30 s (CI duration job x)`;

describe('leerlus-herzien/AC-5 closing with metrics', () => {
  test('leerlus-herzien/AC-5: a merged PR with a meting: line is evidence (regression)', () => {
    expect(closingVerdict(9, { prs: [{ merged: true, body: section(DROP) }], comments: [] })).toBe('evidence');
  });
});

import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { COMMENT_ONVOLLEDIG, commentOnvolledig, leesSjabloon, toetsBody } from '../../scripts/kit/leerpunt.mjs';
import { stappen } from '../../scripts/kit/leerpunt-check.mjs';

// Lesson #759: on an unknown choice value the comment names which values are allowed.
const velden = leesSjabloon(readFileSync('.github/ISSUE_TEMPLATE/leerpunt.yml', 'utf8'));

const WAARDEN: Record<string, string> = {
  Soort: 'Valkuil zonder check',
  Bron: 'PR #502, second review',
  Kosten: '1 extra review round',
  'Generieke reproductie': '1. fresh copy\n2. post without pre',
  'Voorstel voor de plek': 'Check',
  'Template-SHA van de app': 'a'.repeat(40),
  Eerder: '_No response_',
};
const body = (waarden: Record<string, string>) =>
  velden
    .map((v) => v.label)
    .filter((label) => label in waarden)
    .map((label) => `### ${label}\n\n${waarden[label] ?? ''}`)
    .join('\n\n');

const opties = (label: string) => velden.find((v) => v.label === label)?.opties ?? [];
const hint = (label: string) =>
  `For ${label} choose exactly one of: ${opties(label)
    .map((o) => `\`${o}\``)
    .join(', ')}; put an explanation under Bron or Onderbouwing, not after the value.`;

describe('lesson #759 hint on an unknown choice value', () => {
  test('leerpunt-hint: an explanation after the place value gives a hint with all options of the field', () => {
    const waarde = 'Skill (skill opleveren, CI loop step 3)';
    const fouten = toetsBody(body({ ...WAARDEN, 'Voorstel voor de plek': waarde }), velden);
    expect(fouten).toEqual([`unknown value for Voorstel voor de plek: ${waarde}`]);
    expect(opties('Voorstel voor de plek').length).toBeGreaterThan(1);
    expect(commentOnvolledig(fouten, velden)).toBe(
      [COMMENT_ONVOLLEDIG, '', `- ${fouten.join('')}`, hint('Voorstel voor de plek')].join('\n'),
    );
  });

  test('leerpunt-hint: a place value as Soort gives the hint with the options of Soort', () => {
    const fouten = toetsBody(body({ ...WAARDEN, Soort: 'Check' }), velden);
    expect(fouten).toEqual(['unknown value for Soort: Check']);
    const comment = commentOnvolledig(fouten, velden);
    expect(comment).toContain(hint('Soort'));
    expect(opties('Soort').length).toBeGreaterThan(1);
  });

  test('leerpunt-hint: a Dutch error line for Soort still gives the English hint with the options of Soort', () => {
    // dutch-on-purpose: the reader also accepts the old Dutch error form (spec english-conversion-strings D8).
    const comment = commentOnvolledig(['onbekende waarde bij Soort: Check'], velden);
    expect(comment.split('\n')).toContain(hint('Soort'));
    expect(comment.match(/^For /gm)).toHaveLength(1);
  });

  test('leerpunt-hint: two errors in the same label give one hint', () => {
    const fouten = ['unknown value for Soort: Check', 'unknown value for Soort: Skill'];
    const comment = commentOnvolledig(fouten, velden);
    expect(comment.split('For Soort choose exactly one of:')).toHaveLength(2);
    expect(comment.match(/^For /gm)).toHaveLength(1);
  });

  test('leerpunt-hint: without fields the output is exactly the old text', () => {
    const fouten = ['onbekende waarde bij Soort: Check', 'empty: Bron'];
    expect(commentOnvolledig(fouten)).toBe([COMMENT_ONVOLLEDIG, '', ...fouten.map((f) => `- ${f}`)].join('\n'));
  });

  test('leerpunt-hint: stappen with fields gives the comment with the hint', () => {
    const fouten = ['unknown value for Soort: Check'];
    const uit = stappen({ fouten, oordeel: null, heropend: false, velden });
    expect(uit.map((s) => s.comment)).toEqual([commentOnvolledig(fouten, velden)]);
    expect(uit[0]?.comment).toContain(hint('Soort'));
  });
});

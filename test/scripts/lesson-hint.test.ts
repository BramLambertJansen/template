import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { COMMENT_INCOMPLETE, commentIncomplete, readTemplate, checkBody } from '../../scripts/kit/leerpunt.mjs';
import { stepsFor } from '../../scripts/kit/leerpunt-check.mjs';

// Lesson #759: on an unknown choice value the comment names which values are allowed.
const fields = readTemplate(readFileSync('.github/ISSUE_TEMPLATE/leerpunt.yml', 'utf8'));

const VALUES: Record<string, string> = {
  Soort: 'Valkuil zonder check',
  Bron: 'PR #502, second review',
  Kosten: '1 extra review round',
  'Generieke reproductie': '1. fresh copy\n2. post without pre',
  'Voorstel voor de plek': 'Check',
  'Template-SHA van de app': 'a'.repeat(40),
  Eerder: '_No response_',
};
const body = (values: Record<string, string>) =>
  fields
    .map((v) => v.label)
    .filter((label) => label in values)
    .map((label) => `### ${label}\n\n${values[label] ?? ''}`)
    .join('\n\n');

const options = (label: string) => fields.find((v) => v.label === label)?.options ?? [];
const hint = (label: string) =>
  `For ${label} choose exactly one of: ${options(label)
    .map((o) => `\`${o}\``)
    .join(', ')}; put an explanation under Bron or Onderbouwing, not after the value.`;

describe('lesson #759 hint on an unknown choice value', () => {
  test('leerpunt-hint: an explanation after the place value gives a hint with all options of the field', () => {
    const value = 'Skill (skill opleveren, CI loop step 3)';
    const errors = checkBody(body({ ...VALUES, 'Voorstel voor de plek': value }), fields);
    expect(errors).toEqual(['unknown value for Voorstel voor de plek']);
    expect(options('Voorstel voor de plek').length).toBeGreaterThan(1);
    expect(commentIncomplete(errors, fields)).toBe(
      [COMMENT_INCOMPLETE, '', `- ${errors.join('')}`, hint('Voorstel voor de plek')].join('\n'),
    );
  });

  test('leerpunt-hint: a place value as Soort gives the hint with the options of Soort', () => {
    const errors = checkBody(body({ ...VALUES, Soort: 'Check' }), fields);
    expect(errors).toEqual(['unknown value for Soort']);
    const comment = commentIncomplete(errors, fields);
    expect(comment).toContain(hint('Soort'));
    expect(options('Soort').length).toBeGreaterThan(1);
  });

  test('leerpunt-hint: a Dutch error line for Soort still gives the English hint with the options of Soort', () => {
    // dutch-on-purpose: the reader also accepts the old Dutch error form (spec english-conversion-strings D8).
    const comment = commentIncomplete(['onbekende waarde bij Soort: Check'], fields);
    expect(comment.split('\n')).toContain(hint('Soort'));
    expect(comment.match(/^For /gm)).toHaveLength(1);
  });

  test('leerpunt-hint: two errors in the same label give one hint', () => {
    const errors = ['unknown value for Soort', 'unknown value for Soort'];
    const comment = commentIncomplete(errors, fields);
    expect(comment.split('For Soort choose exactly one of:')).toHaveLength(2);
    expect(comment.match(/^For /gm)).toHaveLength(1);
  });

  test('leerpunt-hint: without fields the output is exactly the old text', () => {
    const errors = ['onbekende waarde bij Soort: Check', 'empty: Bron'];
    expect(commentIncomplete(errors)).toBe([COMMENT_INCOMPLETE, '', ...errors.map((f) => `- ${f}`)].join('\n'));
  });

  test('leerpunt-hint: stappen with fields gives the comment with the hint', () => {
    const errors = ['unknown value for Soort'];
    const out = stepsFor({ errors, verdict: null, reopened: false, fields });
    expect(out.map((s) => s.comment)).toEqual([commentIncomplete(errors, fields)]);
    expect(out[0]?.comment).toContain(hint('Soort'));
  });
});

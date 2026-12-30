import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { COMMENT_INCOMPLETE, commentIncomplete, readTemplate, checkBody } from '../../scripts/kit/lesson.mjs';
import { stepsFor } from '../../scripts/kit/lesson-check.mjs';

// Lesson #759: on an unknown choice value the comment names which values are allowed.
const fields = readTemplate(readFileSync('.github/ISSUE_TEMPLATE/lesson.yml', 'utf8'));

const VALUES: Record<string, string> = {
  Kind: 'Pitfall without a check',
  Source: 'PR #502, second review',
  Cost: '1 extra review round',
  'Generic reproduction': '1. fresh copy\n2. post without pre',
  'Proposed place': 'Check',
  'Template SHA of the app': 'a'.repeat(40),
  Earlier: '_No response_',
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
    .join(', ')}; put an explanation under Source or Rationale, not after the value.`;

describe('lesson #759 hint on an unknown choice value', () => {
  test('leerpunt-hint: an explanation after the place value gives a hint with all options of the field', () => {
    const value = 'Skill (skill opleveren, CI loop step 3)';
    const errors = checkBody(body({ ...VALUES, 'Proposed place': value }), fields);
    expect(errors).toEqual(['unknown value for Proposed place']);
    expect(options('Proposed place').length).toBeGreaterThan(1);
    expect(commentIncomplete(errors, fields)).toBe(
      [COMMENT_INCOMPLETE, '', `- ${errors.join('')}`, hint('Proposed place')].join('\n'),
    );
  });

  test('leerpunt-hint: a place value as Kind gives the hint with the options of Kind', () => {
    const errors = checkBody(body({ ...VALUES, Kind: 'Check' }), fields);
    expect(errors).toEqual(['unknown value for Kind']);
    const comment = commentIncomplete(errors, fields);
    expect(comment).toContain(hint('Kind'));
    expect(options('Kind').length).toBeGreaterThan(1);
  });

  test('leerpunt-hint: two errors in the same label give one hint', () => {
    const errors = ['unknown value for Kind', 'unknown value for Kind'];
    const comment = commentIncomplete(errors, fields);
    expect(comment.split('For Kind choose exactly one of:')).toHaveLength(2);
    expect(comment.match(/^For /gm)).toHaveLength(1);
  });

  test('leerpunt-hint: without fields the output is exactly the old text', () => {
    const errors = ['unknown value for Kind', 'empty: Source'];
    expect(commentIncomplete(errors)).toBe([COMMENT_INCOMPLETE, '', ...errors.map((f) => `- ${f}`)].join('\n'));
  });

  test('leerpunt-hint: stappen with fields gives the comment with the hint', () => {
    const errors = ['unknown value for Kind'];
    const out = stepsFor({ errors, verdict: null, reopened: false, fields });
    expect(out.map((s) => s.comment)).toEqual([commentIncomplete(errors, fields)]);
    expect(out[0]?.comment).toContain(hint('Kind'));
  });
});

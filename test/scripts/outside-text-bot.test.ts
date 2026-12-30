// Spec outside-text: the lesson bot never repeats what someone submitted.
import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { COMMENT_INCOMPLETE, commentIncomplete, readTemplate, checkBody } from '../../scripts/kit/lesson.mjs';
import { stepsFor } from '../../scripts/kit/lesson-check.mjs';
import { expectAbsent } from '../support/absence';

const FORM = readFileSync('.github/ISSUE_TEMPLATE/lesson.yml', 'utf8');
const fields = readTemplate(FORM);
const LABELS = fields.map((field) => field.label);

const KIND = 'Kind';
const PLACE = 'Proposed place';

const VALUES: Record<string, string> = {
  [KIND]: 'Pitfall without a check',
  Source: 'PR #502, second review',
  Cost: '1 extra review round',
  'Generic reproduction': '1. fresh copy',
  [PLACE]: 'Check',
  'Template SHA of the app': 'a'.repeat(40),
  Earlier: '_No response_',
};
const body = (values: Record<string, string>): string =>
  LABELS.filter((label) => label in values)
    .map((label) => `### ${label}\n\n${values[label] ?? ''}`)
    .join('\n\n');

const hint = (label: string): string => {
  const options = fields.find((field) => field.label === label)?.options ?? [];
  const list = options.map((option) => `\`${option}\``).join(', ');
  return `For ${label} choose exactly one of: ${list}; put an explanation under Source or Rationale, not after the value.`;
};

const WRONG = [
  { what: 'a wrong kind', wrong: { [KIND]: 'Check' } },
  { what: 'a kind that starts with an allowed option', wrong: { [KIND]: 'Pitfall without a check (see below)' } },
  { what: 'a kind of several lines', wrong: { [KIND]: 'Pitfall without a check\nand a second line' } },
  { what: 'a wrong place', wrong: { [PLACE]: 'Somewhere' } },
  { what: 'a place that starts with an allowed option', wrong: { [PLACE]: 'Skill (the deliver skill)' } },
  { what: 'a place of several lines', wrong: { [PLACE]: 'Check\nSkill' } },
  { what: 'both wrong', wrong: { [KIND]: 'Check', [PLACE]: 'Somewhere' } },
];

describe('an unknown choice value', () => {
  test.each(WRONG)('outside-text/AC-7: $what gives the field name only and one hint per field', ({ wrong }) => {
    const labels = Object.keys(wrong);
    const expected = labels.map((label) => `unknown value for ${label}`);
    const errors = checkBody(body({ ...VALUES, ...wrong }), fields);
    expect(errors).toStrictEqual(expected);
    expect(commentIncomplete(errors, fields)).toBe(
      [COMMENT_INCOMPLETE, '', ...expected.map((error) => `- ${error}`), ...labels.map(hint)].join('\n'),
    );
  });
});

const MARK = 'zzmarker';
const RICH = `@${MARK} [${MARK}](https://${MARK}.example/x)\n${MARK} second line`;

/** Every field value holds the marker, plus text before the first heading, an unknown heading and a rationale part. */
function marked(labels: readonly string[], value: string, fixed: Record<string, string> = {}): string {
  const fields = labels.map((label) => {
    const rationale = label === 'Rationale';
    return `### ${label}\n\n${fixed[label] ?? (rationale ? `Metrics: ${value}` : value)}`;
  });
  return [value, ...fields, `### ${value}\n\n${value}`].join('\n\n');
}

const CASES = [
  { name: 'the headings of the form', says: 'unknown value for Kind', text: marked(LABELS, MARK) },
  {
    name: 'place Remove or simplify without rationale parts',
    says: 'rationale missing: Metrics',
    text: marked(LABELS, MARK, { 'Proposed place': 'Remove or simplify', Rationale: MARK }),
  },
  {
    name: 'place Remove or simplify with one rationale part',
    says: 'rationale missing: Takeover',
    text: marked(LABELS, MARK, { 'Proposed place': 'Remove or simplify' }),
  },
  {
    name: 'a marker with a mention, a link and a line break',
    says: 'unknown value for Kind',
    text: marked(LABELS, RICH),
  },
];

describe('submitted text and the comment', () => {
  test.each(CASES)('outside-text/AC-8: no submitted text reaches the comment ($name)', ({ says, text }) => {
    const errors = checkBody(text, fields);
    const comment = stepsFor({ errors, verdict: null, reopened: false, fields })[0]?.comment ?? '';
    expect(comment).toContain(COMMENT_INCOMPLETE);
    // The case reached its own branch, not only the wrong kind.
    expect(comment).toContain(says);
    expectAbsent(comment, /zzmarker/i, { recognizes: [MARK, RICH] });
  });
});

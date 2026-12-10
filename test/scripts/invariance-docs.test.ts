// Tests for B1 (bucket compare) and B2 (structure compare) of docs/template/specs/english-conversion-tools.md, deel C,
// AC-12, AC-13 and AC-36. API pinned in test/scripts/invariance-kit.ts (header): `bucketCompare`, `structureCompare`.
import { describe, expect, test } from 'vitest';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';
import { fixture, loadChecks, text, type Pair } from './invariance-kit.ts';

interface Fixture {
  red: Pair[];
  green: Pair[];
}
const b1 = unsafeCast<Fixture>(fixture('docs-b1.json'), 'fixture file shape is fixed');
const b2 = unsafeCast<Fixture>(fixture('docs-b2.json'), 'fixture file shape is fixed');

describe('english-conversion-tools/AC-12: B1 bucket compare', () => {
  test.each(b1.red)(
    'english-conversion-tools/AC-12: $name is red with the bucket and its multiset difference',
    async ({ old, new: next, line }) => {
      const checks = await loadChecks();
      const differences = checks.bucketCompare(text(old), text(next));
      expect(differences, 'the difference of the bucket').toContain(line);
    },
  );

  test.each(b1.green)('english-conversion-tools/AC-12: $name is green', async ({ old, new: next }) => {
    const checks = await loadChecks();
    expect(checks.bucketCompare(text(old), text(next))).toEqual([]);
  });

  test('english-conversion-tools/AC-12: a changed number alone gives exactly one difference, in the numbers bucket', async () => {
    const checks = await loadChecks();
    const pair = b1.red.find((item) => item.name === 'a changed number');
    expect(checks.bucketCompare(text(pair?.old ?? []), text(pair?.new ?? []))).toEqual(['numbers: -90 +80']);
  });
});

describe('english-conversion-tools/AC-13: B2 structure compare', () => {
  test.each(b2.red)('english-conversion-tools/AC-13: $name is red', async ({ old, new: next }) => {
    const checks = await loadChecks();
    const differences = checks.structureCompare(text(old), text(next));
    expect(differences.length, 'a changed structure must be reported').toBeGreaterThan(0);
    for (const line of differences) expect(line).toMatch(/^structure: /);
  });

  test.each(b2.green)('english-conversion-tools/AC-13: $name is green', async ({ old, new: next }) => {
    const checks = await loadChecks();
    expect(checks.structureCompare(text(old), text(next))).toEqual([]);
  });
});

interface ParagraphCase extends Pair {
  contains?: string[];
  excludes?: string[];
}
// The "old" side stands for the source prose, the "new" side for its rewording; the code stays as it is.
const FENCE = '```';
const strayOld = (separator: string[]) => [
  '# Title',
  '',
  'Begin with `pnpm new:resource <name> and look further.',
  '',
  ...separator,
  'This is the first text between the paragraphs.',
  '',
  'Then run `pnpm test` to check.',
];
const strayNew = (separator: string[]) => [
  '# Heading',
  '',
  'Start with `pnpm new:resource <name> and look on.',
  '',
  ...separator,
  'Here is the second text between the paragraphs.',
  '',
  'Afterwards run `pnpm test` to verify.',
];
const strayRun = (first: string, middle: string, closing: string): [string[], string[]] => [
  [
    'Begin with `pnpm new:resource <name> and look.',
    first,
    '',
    'Text between the blocks.',
    '',
    'Run `pnpm test` here.',
  ],
  ['Start with `pnpm new:resource <name> and look on.', middle, '', closing, '', 'Execute `pnpm test` here.'],
];
const [headingOld, headingNew] = strayRun('## Next heading', '## Following heading', 'Other text between the blocks.');
const [itemOld, itemNew] = strayRun(
  '- First point with text',
  '- First item with words',
  'Other text between the blocks.',
);
const [rowOld, rowNew] = strayRun('| column | value |', '| column | value |', 'Other text between the blocks.');
const paragraphs: { green: ParagraphCase[]; red: ParagraphCase[] } = {
  green: [
    {
      name: 'an odd backtick paragraph followed by translated prose and a later code span',
      old: strayOld(['## Section', '']),
      new: strayNew(['## Part', '']),
    },
    { name: 'an odd backtick run ended by a blank line', old: strayOld([]), new: strayNew([]) },
    { name: 'an odd backtick run ended by a heading', old: headingOld, new: headingNew },
    { name: 'an odd backtick run ended by a list item', old: itemOld, new: itemNew },
    { name: 'an odd backtick run ended by a table row', old: rowOld, new: rowNew },
    {
      name: 'an unchanged backtick fence with a blank line and translated prose around it',
      old: ['Example of the output:', '', FENCE, 'first line `', '', 'second line', FENCE, '', 'See `pnpm test` next.'],
      new: [
        'Sample of the output:',
        '',
        FENCE,
        'first line `',
        '',
        'second line',
        FENCE,
        '',
        'Look at `pnpm test` after.',
      ],
    },
    {
      name: 'an unchanged tilde fence with a stray backtick and a blank line',
      old: ['Example of the output:', '', '~~~', 'first line `', '', 'second line', '~~~', '', 'See `pnpm test` next.'],
      new: [
        'Sample of the output:',
        '',
        '~~~',
        'first line `',
        '',
        'second line',
        '~~~',
        '',
        'Look at `pnpm test` after.',
      ],
    },
    {
      name: 'an inline code span at the start of a paragraph is no fence, translated prose follows',
      old: ['```pnpm test``` runs the checks.', '', 'More text here.', '', 'Run `pnpm lint` too.'],
      new: ['```pnpm test``` executes the checks.', '', 'Other words here.', '', 'Execute `pnpm lint` too.'],
    },
    {
      name: 'an unclosed fence that runs to the end of the file, unchanged',
      old: [
        'Example of the output:',
        '',
        FENCE,
        'first line',
        '',
        'second line with `pnpm test`',
        '',
        '## not a heading',
      ],
      new: [
        'Sample of the output:',
        '',
        FENCE,
        'first line',
        '',
        'second line with `pnpm test`',
        '',
        '## not a heading',
      ],
    },
  ],
  red: [
    {
      name: 'a real changed code span in a file with an odd backtick paragraph',
      old: strayOld(['## Section', '']),
      new: [...strayNew(['## Part', '']).slice(0, -1), 'Afterwards run `pnpm tests` to verify.'],
      contains: ['pnpm test', 'pnpm tests'],
      excludes: ['first text', 'second text'],
    },
    {
      name: 'changed text in a backtick fence that holds a blank line',
      old: ['Begin with `pnpm new:resource <name> and look.', '', 'Sample:', '', FENCE, 'alpha', '', 'beta', FENCE],
      new: [
        'Start with `pnpm new:resource <name> and look on.',
        '',
        'Instance:',
        '',
        FENCE,
        'alpha',
        '',
        'gamma',
        FENCE,
      ],
      contains: ['beta', 'gamma'],
      excludes: ['Sample', 'Instance', 'Begin', 'Start'],
    },
    {
      name: 'changed text in a tilde fence that holds a blank line',
      old: ['Sample:', '', '~~~', 'alpha', '', 'beta', '~~~'],
      new: ['Instance:', '', '~~~', 'alpha', '', 'gamma', '~~~'],
      contains: ['beta', 'gamma'],
      excludes: ['Sample', 'Instance'],
    },
    {
      name: 'changed text after the blank line inside an unclosed fence',
      old: ['Sample:', '', FENCE, 'alpha', '', 'beta'],
      new: ['Instance:', '', FENCE, 'alpha', '', 'gamma'],
      contains: ['beta', 'gamma'],
      excludes: ['Sample', 'Instance'],
    },
  ],
};

describe('english-conversion-tools/AC-36: B1 ends an unmatched backtick run at its paragraph, fences come out first', () => {
  test.each(paragraphs.green)(
    'english-conversion-tools/AC-36: $name gives no difference',
    async ({ old, new: next }) => {
      const checks = await loadChecks();
      expect(checks.bucketCompare(text(old), text(next))).toEqual([]);
    },
  );

  test.each(paragraphs.red)(
    'english-conversion-tools/AC-36: $name is red in the code spans bucket and only there',
    async ({ old, new: next, contains, excludes }) => {
      const checks = await loadChecks();
      const differences = checks.bucketCompare(text(old), text(next));
      expect(differences, 'exactly one difference, in the code spans bucket').toHaveLength(1);
      const [difference = ''] = differences;
      expect(difference).toMatch(/^code spans: /);
      for (const word of contains ?? []) expect(difference, `holds ${word}`).toContain(word);
      for (const word of excludes ?? []) expect(difference, `holds no prose (${word})`).not.toContain(word);
    },
  );
});

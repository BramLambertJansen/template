import { expect, test } from 'vitest';
import { loadChecks, loadFileChecks } from './invariance-kit.ts';

test.each(['s', 'ms', 'px', '%', 'rem', 'em'])('keeps decimal punctuation in comments with %s', async (unit) => {
  const { tokenCompare } = await loadChecks();
  const before = `// Wait (0,5 ${unit})\n`;
  const after = `// Pause (0.5 ${unit})\n`;
  expect(tokenCompare(before, after, { file: 'a.ts', references: true })).toContain(
    `comment references: measurements: -0,5 ${unit} +0.5 ${unit}`,
  );
});

test('counts repeated measurements and catches a unit change in SQL', async () => {
  const { fileCommentCompare } = await loadFileChecks();
  expect(fileCommentCompare('-- 10ms, 10ms and 10s\n', '-- 10ms, 10s and 10s\n', { file: 'a.sql' })).toContain(
    'comment references: measurements: -10ms +10s',
  );
});

test('allows reordering, ignores unit prefixes in words and keeps Markdown normalization', async () => {
  const { tokenCompare, bucketCompare } = await loadChecks();
  expect(
    tokenCompare('// 2 samples, 10px, 0,5 s\n', '// 0,5 s, 10px, 2 examples\n', {
      file: 'a.ts',
      references: true,
    }),
  ).toEqual([]);
  expect(bucketCompare('0,5 s', '0.5 s')).toEqual([]);
});

test.each([
  ['1..5s', '1..5ms', '-5s +5ms'],
  ['10x20px', '10x20em', '-20px +20em'],
])('protects the trailing unit in %s', async (before, after, difference) => {
  const { tokenCompare } = await loadChecks();
  expect(tokenCompare(`// ${before}\n`, `// ${after}\n`, { file: 'a.ts', references: true })).toContain(
    `comment references: measurements: ${difference}`,
  );
});

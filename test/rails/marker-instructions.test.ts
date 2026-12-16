import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

const spec = readFileSync('docs/template/specs/english-conversion-comments.md', 'utf8');
const rule = /^5\. Change markers[^]*?(?=^6\.)/m.exec(spec)?.[0]?.replace(/\s+/g, ' ');

test('the translation instructions distinguish a changed prefix from a translated reason', () => {
  expect(rule).toMatch(/keep the text before the marker word identical after trimming/i);
  expect(rule).toMatch(/already English reason does not qualify/i);
  expect(rule).toContain('AC text holds');
});

test('the instructions separate the fixed ids from prose inside the parentheses', () => {
  expect(rule).toMatch(/same nonempty set of AC ids inside the parentheses/i);
  expect(rule).toMatch(/translate the surrounding prose/i);
  expect(rule).toMatch(/check these words by hand/i);
  expect(rule).toMatch(/translate prose in markers without an AC id/i);
});

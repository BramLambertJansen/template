import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

// CHANGED (english-part-tests-retired, ADR 0132): the half that read the kept list of a part test went with that list; the
// rule for a tag-only JSDoc still holds for the parts to come.
test('D9 explains the kept class of tag-only JSDoc without exempting descriptions', () => {
  const spec = readFileSync('docs/template/specs/english-conversion-comments.md', 'utf8');
  const rule = /^- D9 [^]*?(?=^- D10 )/m.exec(spec)?.[0]?.replace(/\s+/g, ' ');
  expect(rule).toMatch(/commented-code.{0,100}tag-only JSDoc/i);
  expect(rule).toMatch(/translate descriptions and prose before a tag/i);
});

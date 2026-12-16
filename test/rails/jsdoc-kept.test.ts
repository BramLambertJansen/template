import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { parseFixture } from '../scripts/helpers/english-part.ts';

test('D9 explains the kept class of tag-only JSDoc without exempting descriptions', () => {
  const part = parseFixture(
    JSON.parse(readFileSync('test/scripts/fixtures/english-conversion/comments/i.json', 'utf8')),
  );
  const tags = part.kept.filter((entry) => /^\* (?:@param \{\w+\} \w+\s*)+$/.test(entry.text));
  expect(tags.length).toBeGreaterThan(0);
  const spec = readFileSync('docs/template/specs/english-conversion-comments.md', 'utf8');
  const rule = /^- D9 [^]*?(?=^- D10 )/m.exec(spec)?.[0]?.replace(/\s+/g, ' ');
  expect(rule).toMatch(/commented-code.{0,100}tag-only JSDoc/i);
  for (const tag of tags) expect(tag.class).toBe('commented-code');
  expect(rule).toMatch(/translate descriptions and prose before a tag/i);
});

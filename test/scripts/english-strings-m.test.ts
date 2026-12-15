// Part M of phase 6 of the English conversion (spec english-conversion-strings, AC-19, Check rule 7, D5, D6, D10): the
// strings and test names of `test/hooks` up to and including the boundary of comment part M (D6: the boundary of
// `test/scripts/fixtures/english-conversion/comments/m.json`, byte order), judged against the fixture
// `test/scripts/fixtures/english-conversion/strings/m.json`.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from 'vitest';
import { parseFixture, registerStringsPart, ROOT, STRINGS_FIXTURES } from './helpers/english-part.ts';

const commentsPart: unknown = JSON.parse(
  readFileSync(path.join(ROOT, 'test/scripts/fixtures/english-conversion/comments/m.json'), 'utf8'),
);
const boundary = String(Reflect.get(Object(commentsPart), 'boundary') ?? '');
const atOrBeforeBoundary = (file: string): boolean => Buffer.compare(Buffer.from(file), Buffer.from(boundary)) <= 0;

registerStringsPart({
  letter: 'm',
  ac: 'english-conversion-strings/AC-19',
  kinds: ['string', 'testName'],
  inArea: atOrBeforeBoundary,
  // The conversion and its base commit exist only in the template; in an app (inTemplate false) the checks report nothing.
  templateGate: true,
});

test('english-conversion-strings/AC-19: every listed and deferred file sorts at or before the boundary of comment part M', () => {
  const fixture = parseFixture(JSON.parse(readFileSync(path.join(STRINGS_FIXTURES, 'm.json'), 'utf8')));
  expect(boundary).toMatch(/^test\/hooks\/./);
  const files = [...fixture.files, ...fixture.deferred.map((entry) => entry.file)];
  expect(files.length).toBeGreaterThan(0);
  expect(files.filter((file) => !atOrBeforeBoundary(file))).toEqual([]);
});

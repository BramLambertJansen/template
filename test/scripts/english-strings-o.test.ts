// Part O of phase 6 of the English conversion (spec english-conversion-strings, AC-21, Check rule 7, D5, D6): the strings
// and test names of `test/rails` up to and including the D6 boundary in byte order, outside `test/rails/fixtures/`
// (part X), judged against the fixture `test/scripts/fixtures/english-conversion/strings/o.json`. The boundary is read
// from the phase 5 fixture `comments/o.json` (field `boundary`), not stored again, so the two parts cannot drift apart.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from 'vitest';
import { ROOT, STRINGS_FIXTURES, parseFixture, registerStringsPart } from './helpers/english-part.ts';

const COMMENTS_O = path.join(ROOT, 'test/scripts/fixtures/english-conversion/comments/o.json');
const BOUNDARY: unknown = Reflect.get(Object(JSON.parse(readFileSync(COMMENTS_O, 'utf8'))), 'boundary');
const boundary = typeof BOUNDARY === 'string' ? BOUNDARY : '';
const FIXTURES_DIR = 'test/rails/fixtures/';
const inPart = (file: string): boolean =>
  Buffer.compare(Buffer.from(file), Buffer.from(boundary)) <= 0 && !file.startsWith(FIXTURES_DIR);

registerStringsPart({
  letter: 'o',
  ac: 'english-conversion-strings/AC-21',
  kinds: ['string', 'testName'],
  inArea: inPart,
  // The conversion and its base commit exist only in the template; in an app (inTemplate false) the checks report nothing.
  templateGate: true,
});

test('english-conversion-strings/AC-21: every listed file sorts at or before the boundary of comments/o.json and none is under test/rails/fixtures/ (D6)', () => {
  expect(typeof BOUNDARY === 'string' && boundary.length > 0, 'the boundary is a non-empty string').toBe(true);
  const fixture = parseFixture(JSON.parse(readFileSync(path.join(STRINGS_FIXTURES, 'o.json'), 'utf8')));
  expect(fixture.files.length).toBeGreaterThan(0);
  expect(fixture.files.filter((file) => !inPart(file))).toEqual([]);
});

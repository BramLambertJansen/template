// Part P of phase 6 of the English conversion (spec english-conversion-strings, AC-22, Check rule 7, D5, D6): the strings
// and test names of `test/rails` after the D6 boundary in byte order, without `test/rails/fixtures/`, judged against the
// fixture `test/scripts/fixtures/english-conversion/strings/p.json`. The boundary is read from the phase 5 fixture
// `comments/o.json` (field `boundary`), not stored again, so parts O and P cannot drift apart.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from 'vitest';
import { ROOT, STRINGS_FIXTURES, parseFixture, registerStringsPart } from './helpers/english-part.ts';

const COMMENTS_O = path.join(ROOT, 'test/scripts/fixtures/english-conversion/comments/o.json');
const BOUNDARY: unknown = Reflect.get(Object(JSON.parse(readFileSync(COMMENTS_O, 'utf8'))), 'boundary');
const boundary = typeof BOUNDARY === 'string' ? BOUNDARY : '';
const FIXTURES_DIR = 'test/rails/fixtures/';
const afterBoundary = (file: string): boolean => Buffer.compare(Buffer.from(file), Buffer.from(boundary)) > 0;
const inPartArea = (file: string): boolean => afterBoundary(file) && !file.startsWith(FIXTURES_DIR);

registerStringsPart({
  letter: 'p',
  ac: 'english-conversion-strings/AC-22',
  kinds: ['string', 'testName'],
  inArea: inPartArea,
  // The conversion and its base commit exist only in the template; in an app (inTemplate false) the checks report nothing.
  templateGate: true,
});

test('english-conversion-strings/AC-22: every listed file sorts strictly after the boundary of comments/o.json and none is under test/rails/fixtures/ (D6)', () => {
  expect(typeof BOUNDARY === 'string' && boundary.length > 0, 'the boundary is a non-empty string').toBe(true);
  const fixture = parseFixture(JSON.parse(readFileSync(path.join(STRINGS_FIXTURES, 'p.json'), 'utf8')));
  expect(fixture.files.length).toBeGreaterThan(0);
  expect(fixture.files.filter((file) => !afterBoundary(file))).toEqual([]);
  expect(fixture.files.filter((file) => file.startsWith(FIXTURES_DIR))).toEqual([]);
});

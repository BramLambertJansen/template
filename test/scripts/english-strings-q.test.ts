// Part Q of phase 6 of the English conversion (spec english-conversion-strings, AC-23, Check rule 7, D5, D6): the strings
// and test names of `test/scripts` (with `test/scripts/helpers`) up to and including the D6 boundary in byte order,
// without `test/scripts/fixtures/`, judged against the fixture `test/scripts/fixtures/english-conversion/strings/q.json`.
// The boundary is read from the phase 5 fixture `comments/q.json` (field `boundary`), not stored again, so parts Q and R
// cannot drift apart.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test, vi } from 'vitest';
import { ROOT, STRINGS_FIXTURES, parseFixture, registerStringsPart } from './helpers/english-part.ts';

// The part reads 106 files at the base and at the head; in a full gate:fast run that took longer than the default 15 s.
vi.setConfig({ testTimeout: 60_000 });

const COMMENTS_Q = path.join(ROOT, 'test/scripts/fixtures/english-conversion/comments/q.json');
const BOUNDARY: unknown = Reflect.get(Object(JSON.parse(readFileSync(COMMENTS_Q, 'utf8'))), 'boundary');
const boundary = typeof BOUNDARY === 'string' ? BOUNDARY : '';
const FIXTURES_PREFIX = 'test/scripts/fixtures/';
const atOrBeforeBoundary = (file: string): boolean => Buffer.compare(Buffer.from(file), Buffer.from(boundary)) <= 0;
const inArea = (file: string): boolean => atOrBeforeBoundary(file) && !file.startsWith(FIXTURES_PREFIX);

registerStringsPart({
  letter: 'q',
  ac: 'english-conversion-strings/AC-23',
  kinds: ['string', 'testName'],
  inArea,
  // The conversion and its base commit exist only in the template; in an app (inTemplate false) the checks report nothing.
  templateGate: true,
});

test('english-conversion-strings/AC-23: every listed file sorts at or before the boundary of comments/q.json and none is under test/scripts/fixtures/ (D6)', () => {
  expect(typeof BOUNDARY === 'string' && boundary.length > 0, 'the boundary is a non-empty string').toBe(true);
  const fixture = parseFixture(JSON.parse(readFileSync(path.join(STRINGS_FIXTURES, 'q.json'), 'utf8')));
  expect(fixture.files.length).toBeGreaterThan(0);
  expect(fixture.files.filter((file) => !atOrBeforeBoundary(file))).toEqual([]);
  expect(fixture.files.filter((file) => file.startsWith(FIXTURES_PREFIX))).toEqual([]);
});

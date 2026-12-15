// Part test of part T of the English conversion of strings and test names (spec english-conversion-strings, AC-26, D5,
// D10, Check rule 7): the other `test/` directories, namely `audit`, `auth`, `datapad`, `docs`, `integrations`,
// `isolatie`, `jobs`, `outbound`, `setup`, `support` and `ui`. The fixture `strings/t.json` fixes the file list at the
// part's base e60eb57; the shared helper test/scripts/helpers/english-part.ts registers the checks a to g of rule 7 over
// it. Texts that stay Dutch are kept entries in one of the classes of D10 (ui-text, other-track, parsed-dutch,
// dutch-on-purpose, quote).
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from 'vitest';
import { parseFixture, registerStringsPart, STRINGS_FIXTURES } from './helpers/english-part.ts';

// The base commit exists only in the template, so the checks hold there and read nothing in an app.
registerStringsPart({
  letter: 't',
  ac: 'english-conversion-strings/AC-26',
  kinds: ['string', 'testName'],
  templateGate: true,
});

const AREA = [
  'test/audit',
  'test/auth',
  'test/datapad',
  'test/docs',
  'test/integrations',
  'test/isolatie',
  'test/jobs',
  'test/outbound',
  'test/setup',
  'test/support',
  'test/ui',
];
const OTHER_PARTS = ['test/api', 'test/hooks', 'test/rails', 'test/scripts', 'test/security'];

test('english-conversion-strings/AC-26: the area is the eleven directories of part T and no file of another part', () => {
  const fixture = parseFixture(JSON.parse(readFileSync(path.join(STRINGS_FIXTURES, 't.json'), 'utf8')));
  expect(fixture.area).toEqual(AREA);
  const foreign = fixture.files.filter((file) => OTHER_PARTS.some((dir) => file.startsWith(`${dir}/`)));
  expect(foreign).toEqual([]);
  const outside = fixture.files.filter((file) => !AREA.some((dir) => file.startsWith(`${dir}/`)));
  expect(outside).toEqual([]);
});

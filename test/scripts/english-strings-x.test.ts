// Part X of phase 6 of the English conversion (spec english-conversion-strings, AC-30, Check rule 7, D5): the strings,
// test names and comments of `test/rails/fixtures/`, judged against the fixture
// `test/scripts/fixtures/english-conversion/strings/x.json`. Part X is the one part that also translates `comment` units
// (D5). The second half of AC-30, that every test reading a changed fixture keeps its verdict, is proven by those reader
// tests themselves (test/rails/pgtap-vorm.test.ts, check-migrations-*, check-secdef*, guard-imports, depcruise,
// claude-sandbox-werkstraat, padtabel-*), not repeated here.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from 'vitest';
import {
  ROOT,
  STRINGS_FIXTURES,
  parseFixture,
  registerStringsPart,
  run,
  templateCheck,
} from './helpers/english-part.ts';

const FIXTURES_DIR = 'test/rails/fixtures/';

registerStringsPart({
  letter: 'x',
  ac: 'english-conversion-strings/AC-30',
  kinds: ['string', 'testName', 'comment'],
  // The conversion and its base commit exist only in the template; in an app (inTemplate false) the checks report nothing.
  templateGate: true,
});

test('english-conversion-strings/AC-30: the area is test/rails/fixtures/ and every listed file is under it', () => {
  const fixture = parseFixture(JSON.parse(readFileSync(path.join(STRINGS_FIXTURES, 'x.json'), 'utf8')));
  expect(fixture.area).toEqual([FIXTURES_DIR]);
  expect(fixture.files.length).toBeGreaterThan(0);
  expect(fixture.files.filter((file) => !file.startsWith(FIXTURES_DIR))).toEqual([]);
});

test('part X preserves SQL dollar quotes even in comments', () => {
  if (!templateCheck(ROOT)) return;
  const fixture = parseFixture(JSON.parse(readFileSync(path.join(STRINGS_FIXTURES, 'x.json'), 'utf8')));
  for (const file of fixture.files.filter((name) => name.endsWith('.sql'))) {
    const base = run(ROOT, ['show', `${fixture.base}:${file}`]);
    expect(base.status, file).toBe(0);
    // String replacements interpret $$ as a single dollar, which can silently remove scanner inputs.
    const current = readFileSync(path.join(ROOT, file), 'utf8');
    expect(current.split('$$').length - 1, file).toBe(base.stdout.split('$$').length - 1);
  }
});

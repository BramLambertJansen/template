// Part test of part R (`test/scripts` with `test/scripts/helpers`, second half by D6) of the English conversion of
// comments (spec english-conversion-comments, AC-23 = AC-19 for part R, D5, D6, D9, D10). The fixture fixes the file
// list at the part's base: the tracked files of `test/scripts` and its subdirectories (`test/scripts/fixtures/` is out
// of scope) that sort strictly after the D6 boundary of part Q's fixture in byte order (`LC_ALL=C`, full paths), with
// at least one Dutch `comment` unit by the same extractor and detector used here. The field `units` records the Dutch
// comment unit count of each listed file at the base. The standard part suite and its checks (a, b, c) are in
// `test/scripts/helpers/english-comments-part.ts`; only ids with a namespace are pinned, a bare `AC-n` without one
// (also a pair such as `AC-2/AC-3`) is not.
// The boundary is read from part Q's fixture, not stored again here, so the two halves cannot drift apart: every R file
// sorts after it, Q's last file is the boundary, and no file is in both parts.
// No template gate: neither `pnpm app:init` nor `pnpm new:resource` writes or deletes a file under `test/scripts`, so
// the head checks hold in the template and in an app alike.
// The area has no `.css` or `.html` file, so the fixture has no `awaitingExtractor` list.
import { expect, test } from 'vitest';
import { byteOrder, isRecord, readPart, registerPartSuite } from './helpers/english-comments-part.ts';

const AREA = 'test/scripts/';
const EXCLUDED = 'test/scripts/fixtures/';
const part = readPart('r');
const partQ = readPart('q');
const BOUNDARY = typeof partQ.fixture.boundary === 'string' ? partQ.fixture.boundary : '';
const isPositiveInteger = (value: unknown): value is number => Number.isInteger(value) && Number(value) > 0;

function checkShape(): void {
  for (const file of part.files) {
    expect(file.startsWith(AREA), `${file} is under ${AREA}`).toBe(true);
    expect(file.startsWith(EXCLUDED), `${file} is not under ${EXCLUDED}`).toBe(false);
  }
  expect(part.fixture.awaitingExtractor, 'the area has no file the extractor does not read').toBeUndefined();
  const counts = part.fixture.units;
  expect(isRecord(counts), 'units is an object of file to count').toBe(true);
  const entries = isRecord(counts) ? Object.entries(counts) : [];
  expect(entries.map(([file]) => file).sort(byteOrder), 'units holds exactly the listed files').toEqual([
    ...part.files,
  ]);
  for (const [file, count] of entries) {
    expect(isPositiveInteger(count), `${file}: unit count ${String(count)} is a positive integer`).toBe(true);
  }
}

function fixtureTests(): void {
  test('english-conversion-comments/AC-23: every listed file sorts after the boundary of part Q (D6)', () => {
    expect(typeof partQ.fixture.boundary === 'string' && BOUNDARY.length > 0, 'Q boundary is a file name').toBe(true);
    for (const file of part.files) {
      expect(byteOrder(file, BOUNDARY) > 0, `${file} sorts after ${BOUNDARY}`).toBe(true);
    }
  });

  test('english-conversion-comments/AC-23: the boundary is the last file of part Q', () => {
    expect(partQ.files.length).toBeGreaterThan(0);
    expect(partQ.files.at(-1), 'the boundary is the last file of part Q (D6)').toBe(BOUNDARY);
  });

  test('english-conversion-comments/AC-23: no file is listed in both part Q and part R', () => {
    const inQ = new Set(partQ.files);
    expect(part.files.filter((file) => inQ.has(file))).toEqual([]);
  });
}

registerPartSuite(part, {
  ac: 'english-conversion-comments/AC-23',
  area: 'test/scripts',
  templateGate: false,
  namespaceRequired: true,
  checkShape,
  fixtureTests,
});

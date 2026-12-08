// Part test of part N (`test/hooks`, the second half in byte order by D6) of the English conversion of comments (spec
// english-conversion-comments, AC-19, D5, D6, D9, D10). The fixture fixes the file list at the part's base: the tracked
// files of `test/hooks` (`LC_ALL=C`, full paths; subdirectories included, at the base there are none) that sort strictly
// after the D6 boundary of part M's fixture in byte order, with at least one Dutch `comment` unit by the same extractor
// and detector used here. The field `units` records the Dutch comment unit count of each listed file at the base. The
// standard part suite and its checks (a, b, c) are in `test/scripts/helpers/english-comments-part.ts`; only ids with a
// namespace are pinned, a bare `AC-n` without one (also a pair such as `AC-2/AC-3`) is not.
// The boundary is read from part M's fixture, not stored again here, so the two halves cannot drift apart: every N file
// sorts after it, M's last file is the boundary, and no file is in both parts.
// No template gate: neither `pnpm app:init` nor `pnpm new:resource` writes or deletes a file under `test/hooks` (see
// the header of part M), so the head checks hold in the template and in an app alike.
// The area has no `.css` or `.html` file, so the fixture has no `awaitingExtractor` list.
import { expect, test } from 'vitest';
import { byteOrder, isRecord, readPart, registerPartSuite } from './helpers/english-comments-part.ts';

const AREA = 'test/hooks/';
const part = readPart('n');
const partM = readPart('m');
const BOUNDARY = typeof partM.fixture.boundary === 'string' ? partM.fixture.boundary : '';
const isPositiveInteger = (value: unknown): value is number => Number.isInteger(value) && Number(value) > 0;

function checkShape(): void {
  for (const file of part.files) {
    expect(file.startsWith(AREA), `${file} is under ${AREA}`).toBe(true);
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
  test('english-conversion-comments/AC-19: every listed file sorts after the boundary of part M (D6)', () => {
    expect(typeof partM.fixture.boundary === 'string' && BOUNDARY.length > 0, 'M boundary is a file name').toBe(true);
    for (const file of part.files) {
      expect(byteOrder(file, BOUNDARY) > 0, `${file} sorts after ${BOUNDARY}`).toBe(true);
    }
  });

  test('english-conversion-comments/AC-19: the boundary is the last file of part M', () => {
    expect(partM.files.length).toBeGreaterThan(0);
    expect(partM.files.at(-1), 'the boundary is the last file of part M (D6)').toBe(BOUNDARY);
  });

  test('english-conversion-comments/AC-19: no file is listed in both part M and part N', () => {
    const inM = new Set(partM.files);
    expect(part.files.filter((file) => inM.has(file))).toEqual([]);
  });
}

registerPartSuite(part, {
  ac: 'english-conversion-comments/AC-19',
  area: 'test/hooks',
  templateGate: false,
  namespaceRequired: true,
  checkShape,
  fixtureTests,
});

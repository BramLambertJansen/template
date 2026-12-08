// Part test of part K (the role gate in `rails/hooks/lib`) of the English conversion of comments (spec
// english-conversion-comments, AC-16, D5, D9, D10). The fixture fixes the file list at the part's base: the role gate
// files of the part table (`rolhek*.mjs`, `shell.mjs`, `zelfladend.mjs`, `verse-main.mjs`) with at least one Dutch
// `comment` unit by the same extractor and detector used here, and per file its count of Dutch comment units at the
// base. The standard part suite and its checks (a, b, c) are in `test/scripts/helpers/english-comments-part.ts`; only
// ids with a namespace are pinned, a bare `AC-n` without one is not.
// Unlike part B, the head checks are not gated on the template: `rails/hooks/lib` is template code that an app keeps
// and does not change, and no generator writes into it.
import { expect, test } from 'vitest';
import { byteOrder, isRecord, readPart, registerPartSuite } from './helpers/english-comments-part.ts';

const AREA = 'rails/hooks/lib/';
const AC = 'english-conversion-comments/AC-16';
const part = readPart('k');
const DUTCH_UNITS: Readonly<Record<string, unknown>> = isRecord(part.fixture.dutchUnits) ? part.fixture.dutchUnits : {};
const isPositiveInteger = (value: unknown): boolean => Number.isInteger(value) && Number(value) > 0;

registerPartSuite(part, {
  ac: 16,
  area: 'rails/hooks/lib',
  templateGate: false,
  namespaceRequired: false,
  checkShape: () => {
    for (const file of part.files) expect(file.startsWith(AREA), `${file} is under ${AREA}`).toBe(true);
  },
  fixtureTests: () => {
    test(`${AC}: every listed file has a positive count of Dutch comment units at the base`, () => {
      expect(isRecord(part.fixture.dutchUnits), 'dutchUnits is an object of file to count').toBe(true);
      expect(Object.keys(DUTCH_UNITS).sort(byteOrder), 'dutchUnits has exactly the listed files').toEqual(part.files);
      for (const [file, count] of Object.entries(DUTCH_UNITS)) {
        expect(isPositiveInteger(count), `${file}: count is a positive integer`).toBe(true);
      }
    });
  },
});

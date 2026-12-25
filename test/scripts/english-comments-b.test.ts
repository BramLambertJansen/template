// Part test of part B (`src/web`) of the English conversion of comments (spec english-conversion-comments, AC-7, D5,
// D9, D10). The fixture fixes the file list at the part's base: the tracked files of `src/web` with at least one Dutch
// `comment` unit by the same extractor and detector used here. The standard part suite and its checks (a, b, c) are in
// `test/scripts/helpers/english-comments-part.ts`; only ids with a namespace are pinned, a bare `AC-n` without one is
// not.
// The head checks hold only in the template (`inTemplate`): `src/web` is app code that an app replaces, and the CI job
// check:new-resource runs this suite in a copy after `pnpm app:init` and `pnpm new:resource`, whose generator writes a
// Dutch comment into `src/web/copy/ui.ts` (its strings change in phase 6).
import { expect, test } from 'vitest';
import { readPart, registerPartSuite, removedProblems, ROOT } from './helpers/english-comments-part.ts';

const AREA = 'src/web/';
const part = readPart('b');

registerPartSuite(part, {
  ac: 'english-conversion-comments/AC-7',
  area: 'src/web',
  templateGate: true,
  namespaceRequired: false,
  checkShape: () => {
    for (const file of part.files) expect(file.startsWith(AREA), `${file} is under ${AREA}`).toBe(true);
    expect(part.fixture.awaitingExtractor, 'part B has no awaitingExtractor list').toBeUndefined();
  },
  fixtureTests: () => {
    // ADDED (spec account-module): a file moved after the base leaves the list only through `removed`.
    test('english-conversion-comments/AC-7: every removed file has a reason, is not listed and is gone at the head', () => {
      expect(removedProblems(ROOT, part)).toEqual([]);
    });
  },
});

import { describe, expect, test } from 'vitest';
import { maxCursorLength } from '#core/shared/cursor.ts';
import { MAX_CURSOR_LENGTH, MAX_FILENAME_LENGTH, MAX_ID_LENGTH, MAX_TIMESTAMP_LENGTH } from '#core/shared/limits.ts';
import { UUID_LENGTH } from '../limits.ts';
import { FILE_SORTS, filesSearch } from './files.ts';

// Spec bestandsopslag part D, cursor budget (lesson #444): per sort the declared maximum length of each key part. With the
// worst character (U+0001, 6 JSON bytes per unit) at that maximum length the cursor stays within MAX_CURSOR_LENGTH and
// the api accepts it again.
const DECLARED: Record<(typeof FILE_SORTS)[number], readonly number[]> = {
  nieuwste: [MAX_TIMESTAMP_LENGTH, MAX_ID_LENGTH],
  'name-asc': [MAX_FILENAME_LENGTH, MAX_TIMESTAMP_LENGTH, UUID_LENGTH],
};

describe('filesSearch: worst cursor per sort order (files/AC-36)', () => {
  test('files/AC-36: de sorteringen zijn nieuwste en name-asc, met de gedeclareerde lengtes uit de spec', () => {
    expect(FILE_SORTS).toEqual(['nieuwste', 'name-asc']);
    expect(UUID_LENGTH).toBe(36);
    expect(filesSearch.cursorKeys).toEqual(DECLARED);
  });

  test.each(FILE_SORTS)(
    'files/AC-36: %s: het budget van de gedeclareerde delen blijft binnen MAX_CURSOR_LENGTH',
    (sort) => {
      expect(maxCursorLength([sort.length, ...DECLARED[sort]])).toBeLessThanOrEqual(MAX_CURSOR_LENGTH);
    },
  );

  test.each(FILE_SORTS)(
    'files/AC-36: %s: de cursor met maximale delen blijft binnen MAX_CURSOR_LENGTH en wordt weer geaccepteerd',
    (sort) => {
      const parts = DECLARED[sort].map((length) => '\u0001'.repeat(length));

      const cursor = filesSearch.encodeCursor(sort, parts);

      expect(cursor.length).toBeLessThanOrEqual(MAX_CURSOR_LENGTH);
      expect(filesSearch.api.safeParse({ sort, cursor }).success).toBe(true);
    },
  );
});

import { describe, expect, test } from 'vitest';
import { encodeCursor, maxCursorLength } from '#core/shared/cursor.ts';
import {
  MAX_CURSOR_LENGTH,
  MAX_FILENAME_LENGTH,
  MAX_SEARCH_LENGTH,
  MAX_TIMESTAMP_LENGTH,
} from '#core/shared/limits.ts';
import { FILE_ID_LENGTH } from '../limits.ts';
import { FILE_SORTS, filesSearch } from './files.ts';

// Spec bestandsopslag, part D (files/AC-36): the search contract of the files list. The cursor of "name-asc" holds the
// raw file name, so the worst case (every character needs JSON escaping) must still fit MAX_CURSOR_LENGTH.

const WORST = ['\u0001', '"', '\\', '漢', '😀', '\ud800'] as const;

function fill(char: string, units: number): string {
  return char.repeat(Math.floor(units / char.length));
}

describe('files/AC-36: the contract of filesSearch', () => {
  test('files/AC-36: the sorts are nieuwste (default) and name-asc', () => {
    expect([...FILE_SORTS]).toStrictEqual(['nieuwste', 'name-asc']);
    expect(filesSearch.defaultSort).toBe('nieuwste');
  });

  test('files/AC-36: FILE_ID_LENGTH is the text length of a uuid and the name-asc budget fits MAX_CURSOR_LENGTH', () => {
    expect(FILE_ID_LENGTH).toBe(36);
    expect([...filesSearch.cursorKeys['name-asc']]).toStrictEqual([
      MAX_FILENAME_LENGTH,
      MAX_TIMESTAMP_LENGTH,
      FILE_ID_LENGTH,
    ]);
    expect(
      maxCursorLength(['name-asc'.length, MAX_FILENAME_LENGTH, MAX_TIMESTAMP_LENGTH, FILE_ID_LENGTH]),
    ).toBeLessThanOrEqual(MAX_CURSOR_LENGTH);
  });

  test.each(WORST)(
    'files/AC-36: a name-asc cursor for a name of MAX_FILENAME_LENGTH characters from %j round-trips',
    (char) => {
      const filename = fill(char, MAX_FILENAME_LENGTH);
      const id = '6f1c2b3a-4d5e-4f60-8a7b-9c0d1e2f3a4b';
      const cursor = encodeCursor(['name-asc', filename, '2026-12-01T10:00:00.123456+00:00', id]);

      const parsed = filesSearch.api.safeParse({ sort: 'name-asc', cursor });
      expect(parsed.success).toBe(true);
      expect(parsed.data?.cursor).toBe(cursor);
      const made = filesSearch.encodeCursor('name-asc', [filename, '2026-12-01T10:00:00.123456+00:00', id]);
      expect(made).toBe(cursor);
    },
  );

  test('files/AC-36: filesSearch.web drops the default sort and turns an unknown sort or a too long q into the default', () => {
    expect(filesSearch.web.parse({ sort: 'nieuwste' })).toStrictEqual({});
    expect(filesSearch.web.parse({ sort: 'name-asc', q: 'offerte' })).toStrictEqual({ sort: 'name-asc', q: 'offerte' });
    expect(filesSearch.web.parse({ sort: 'oldest' })).toStrictEqual({});
    expect(filesSearch.web.parse({ q: 'a'.repeat(MAX_SEARCH_LENGTH + 1) })).toStrictEqual({});
  });
});

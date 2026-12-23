import { describe, expect, test } from 'vitest';
import { encodeCursor, maxCursorLength } from '#core/shared/cursor.ts';
import { MAX_CURSOR_LENGTH, MAX_FILENAME_LENGTH, MAX_ID_LENGTH, MAX_TIMESTAMP_LENGTH } from '#core/shared/limits.ts';
import { FILE_ID_LENGTH } from '../limits.ts';
import { FILE_SORTS, filesSearch } from './files.ts';

// Spec bestandsopslag, part D, cursor budget (files/AC-38): the name-asc cursor is [sort, filename, createdAt, id] and
// every file name the contract allows gives a cursor that the list input accepts.
const TIME = '2026-12-23T12:00:00.123456+00:00';
const ID = '6f1c2b3a-4d5e-4f60-8a7b-9c0d1e2f3a4b';

// Control characters are refused in a file name; a lone surrogate is the allowed unit that takes the most room in JSON.
const WORST = ['\ud800', '"', '\\', '漢', '😀'] as const;

describe('files/AC-38: the cursor fits within MAX_CURSOR_LENGTH', () => {
  test('files/AC-38: the sorts and the key lengths are those of the spec', () => {
    expect(FILE_SORTS).toStrictEqual(['newest', 'name-asc']);
    expect(FILE_ID_LENGTH).toBe(36);
    expect(filesSearch.cursorKeys).toStrictEqual({
      newest: [MAX_TIMESTAMP_LENGTH, MAX_ID_LENGTH],
      'name-asc': [MAX_FILENAME_LENGTH, MAX_TIMESTAMP_LENGTH, FILE_ID_LENGTH],
    });
  });

  test('files/AC-38: the name-asc budget is 2794 characters', () => {
    const budget = maxCursorLength(['name-asc'.length, MAX_FILENAME_LENGTH, MAX_TIMESTAMP_LENGTH, ID.length]);

    expect(budget).toBe(2794);
    expect(budget).toBeLessThanOrEqual(MAX_CURSOR_LENGTH);
  });

  test.each(WORST)('files/AC-38: a name of maximal length from %j is accepted by the input', (char) => {
    const filename = char.repeat(Math.floor(MAX_FILENAME_LENGTH / char.length));
    const cursor = encodeCursor(['name-asc', filename, TIME, ID]);

    expect(cursor.length).toBeLessThanOrEqual(MAX_CURSOR_LENGTH);
    expect(filesSearch.api.safeParse({ sort: 'name-asc', cursor }).success).toBe(true);
  });
});

import { describe, expect, test } from 'vitest';
import { maxCursorLength } from '#core/shared/cursor.ts';
import { MAX_CURSOR_LENGTH } from '#core/shared/limits.ts';
import { filesSearch } from './files.ts';

describe('files/AC-35: the sort orders of the files list', () => {
  test('files/AC-35: "nieuwste" stays the default and "name-asc" is accepted', () => {
    expect(filesSearch.api.parse({}).sort).toBe('nieuwste');
    expect(filesSearch.api.safeParse({ sort: 'name-asc' }).success).toBe(true);
  });
});

describe('files/AC-36: cursor and sort input', () => {
  test('files/AC-36: the longest name-asc cursor fits in MAX_CURSOR_LENGTH', () => {
    const lengths = Object.entries(filesSearch.cursorKeys).find(([sort]) => sort === 'name-asc')?.[1];
    expect(lengths).toStrictEqual([255, expect.any(Number), 36]);
    expect(maxCursorLength(['name-asc'.length, ...(lengths ?? [])])).toBeLessThanOrEqual(MAX_CURSOR_LENGTH);
  });

  test('files/AC-36: an unknown sort is refused by the API and is the default on the web', () => {
    expect(filesSearch.api.safeParse({ sort: 'onzin' }).success).toBe(false);
    expect(filesSearch.web.parse({ sort: 'onzin' })).toStrictEqual({});
  });
});

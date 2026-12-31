import { describe, expect, test } from 'vitest';
import { maxCursorLength } from '../cursor.ts';
import { MAX_ID_LENGTH, MAX_NAME_LENGTH, MAX_TIMESTAMP_LENGTH } from '../limits.ts';
import { defineListSearch } from '../list-search.ts';

// Spec lijstpagina, cursor budget (lesson #444): a list declares per sort the maximum length of each key part. With the
// worst character (U+0001, 6 JSON bytes per unit) at that maximum length the cursor must pass its own input. The account
// list has page numbers (spec page-buttons), so the list here is a sample with the keys it had.
const SORTS = ['newest', 'oldest', 'name-asc', 'name-desc'] as const;

const DECLARED: Record<(typeof SORTS)[number], readonly [number, number]> = {
  newest: [MAX_TIMESTAMP_LENGTH, MAX_ID_LENGTH],
  oldest: [MAX_TIMESTAMP_LENGTH, MAX_ID_LENGTH],
  'name-asc': [2 * MAX_NAME_LENGTH, MAX_ID_LENGTH],
  'name-desc': [2 * MAX_NAME_LENGTH, MAX_ID_LENGTH],
};

const sample = defineListSearch({ sorts: SORTS, filters: {}, cursorKeys: DECLARED });

describe('a sample list: worst cursor per sort order (lijstpagina/AC-13)', () => {
  test('the list keeps the declaration, with a budget of at most 3286 characters', () => {
    expect(sample.cursorKeys).toEqual(DECLARED);
    const budgets = SORTS.map((sort) => maxCursorLength([sort.length, ...sample.cursorKeys[sort]]));
    expect(Math.max(...budgets)).toBe(3286);
  });

  test.each(SORTS)('%s: the cursor with maximal parts is accepted again by the api', (sort) => {
    const parts = DECLARED[sort].map((length) => '\u0001'.repeat(length));

    const cursor = sample.encodeCursor(sort, parts);

    expect(sample.api.safeParse({ sort, cursor }).success).toBe(true);
  });

  test.each(SORTS)('%s: one part too few gives an AssertionError (lijstpagina/AC-15)', (sort) => {
    const parts = DECLARED[sort].slice(1).map((length) => 'a'.repeat(length));

    expect(() => sample.encodeCursor(sort, parts)).toThrow(expect.objectContaining({ name: 'AssertionError' }));
  });
});

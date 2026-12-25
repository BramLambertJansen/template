import { describe, expect, test } from 'vitest';
import { maxCursorLength } from '../cursor.ts';
import { MAX_ID_LENGTH, MAX_NAME_LENGTH, MAX_TIMESTAMP_LENGTH } from '../limits.ts';
import { baseRoles } from '../roles.ts';
import { ACCOUNT_SORTS, createAccountContracts } from './contracts.ts';

// Spec lijstpagina, cursor budget (lesson #444): accounts declares per sort the maximum length of each key part.
// With the worst character (U+0001, 6 JSON bytes per unit) at that maximum length the cursor must pass its own input.
const { accountsSearch } = createAccountContracts(baseRoles);

const DECLARED: Record<(typeof ACCOUNT_SORTS)[number], readonly number[]> = {
  newest: [MAX_TIMESTAMP_LENGTH, MAX_ID_LENGTH],
  oldest: [MAX_TIMESTAMP_LENGTH, MAX_ID_LENGTH],
  'name-asc': [2 * MAX_NAME_LENGTH, MAX_ID_LENGTH],
  'name-desc': [2 * MAX_NAME_LENGTH, MAX_ID_LENGTH],
};

describe('accountsSearch: worst cursor per sort order (lijstpagina/AC-13)', () => {
  test('the declaration in the contract is the one from the spec, with a budget of at most 3286 characters', () => {
    expect(accountsSearch.cursorKeys).toEqual(DECLARED);
    const budgets = ACCOUNT_SORTS.map((sort) => maxCursorLength([sort.length, ...accountsSearch.cursorKeys[sort]]));
    expect(Math.max(...budgets)).toBe(3286);
  });

  test.each(ACCOUNT_SORTS)('%s: the cursor with maximal parts is accepted again by the api', (sort) => {
    const parts = DECLARED[sort].map((length) => '\u0001'.repeat(length));

    const cursor = accountsSearch.encodeCursor(sort, parts);

    expect(accountsSearch.api.safeParse({ sort, cursor }).success).toBe(true);
  });

  test.each(ACCOUNT_SORTS)('%s: one part too few gives an AssertionError (lijstpagina/AC-15)', (sort) => {
    const parts = DECLARED[sort].slice(1).map((length) => 'a'.repeat(length));

    expect(() => accountsSearch.encodeCursor(sort, parts)).toThrow(expect.objectContaining({ name: 'AssertionError' }));
  });
});

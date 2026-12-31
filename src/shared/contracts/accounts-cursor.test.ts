import { describe, expect, test } from 'vitest';
import { encodeCursor, maxCursorLength } from '#core/shared/cursor.ts';
import { renameInput } from '#core/shared/account/contracts.ts';
import { MAX_CURSOR_LENGTH, MAX_ID_LENGTH, MAX_NAME_LENGTH } from '#core/shared/limits.ts';
import { defineListSearch } from '#core/shared/list-search.ts';
import { accountContracts } from '../account.ts';
// Spec lijstpagina, cursor budget (lesson #411, AC-9): a list sorted by name makes a cursor [sort, lower(name), id];
// every name the contracts allow gives a cursor that the list accepts again. The account list has page numbers (spec
// page-buttons), so the list here is a sample; the names are those the account contracts allow.

const { inviteInput } = accountContracts;

const SORTS = ['name-asc', 'name-desc'] as const;
const nameKey = [2 * MAX_NAME_LENGTH, MAX_ID_LENGTH] as const;
const sample = defineListSearch({
  sorts: SORTS,
  filters: {},
  cursorKeys: { 'name-asc': nameKey, 'name-desc': nameKey },
});

const WORST = ['\u0001', '"', '\\', '漢', '😀', '\ud800'] as const;
const longestSort = Math.max(...SORTS.map((sort) => sort.length));

function fill(char: string, units: number): string {
  return char.repeat(Math.floor(units / char.length));
}

test('the budget of a name key fits within MAX_CURSOR_LENGTH', () => {
  expect(maxCursorLength([longestSort, MAX_NAME_LENGTH, MAX_ID_LENGTH])).toBeLessThanOrEqual(MAX_CURSOR_LENGTH);
});

describe.each(SORTS)('lijstpagina/AC-9: roundtrip for %s', (sort) => {
  test.each(WORST)('name of maximal length from %j', (char) => {
    const name = fill(char, MAX_NAME_LENGTH);
    const cursor = encodeCursor([sort, name, 'i'.repeat(MAX_ID_LENGTH)]);

    expect(sample.api.safeParse({ sort, cursor }).success).toBe(true);
  });
});

test('the reproduction from #411 gives true everywhere', () => {
  const name = 'a' + '\u0001'.repeat(98) + 'b';
  const cursor = encodeCursor(['name-asc', name, 'a'.repeat(32)]);

  expect(renameInput.safeParse({ name: name }).success).toBe(true);
  expect(inviteInput.safeParse({ name: name, email: 'fixture@example.test', role: 'user' }).success).toBe(true);
  expect(sample.api.safeParse({ sort: 'name-asc', cursor }).success).toBe(true);
});

import { describe, expect, test } from 'vitest';
import { encodeCursor, maxCursorLength } from '#core/shared/cursor.ts';
import { ACCOUNT_SORTS } from '#core/shared/account/contracts.ts';
import { MAX_CURSOR_LENGTH, MAX_ID_LENGTH, MAX_NAME_LENGTH } from '#core/shared/limits.ts';
import { accountContracts } from '../account.ts';
import { renameInput } from './me.ts';

// Spec lijstpagina, cursor budget (lesson #411, AC-9): when sorting by name the accounts list makes a cursor
// [sort, lower(naam), id]; every name the contracts allow gives a cursor that the list accepts again.

const { accountsSearch, inviteInput } = accountContracts;

const WORST = ['\u0001', '"', '\\', '漢', '😀', '\ud800'] as const;
const longestSort = Math.max(...ACCOUNT_SORTS.map((sort) => sort.length));

function fill(char: string, units: number): string {
  return char.repeat(Math.floor(units / char.length));
}

test('the budget of the account key fits within MAX_CURSOR_LENGTH', () => {
  expect(maxCursorLength([longestSort, MAX_NAME_LENGTH, MAX_ID_LENGTH])).toBeLessThanOrEqual(MAX_CURSOR_LENGTH);
});

describe.each(['name-asc', 'name-desc'] as const)('lijstpagina/AC-9: roundtrip for %s', (sort) => {
  test.each(WORST)('name of maximal length from %j', (char) => {
    const naam = fill(char, MAX_NAME_LENGTH);
    const cursor = encodeCursor([sort, naam, 'i'.repeat(MAX_ID_LENGTH)]);

    expect(accountsSearch.api.safeParse({ sort, cursor }).success).toBe(true);
  });
});

test('the reproduction from #411 gives true everywhere', () => {
  const naam = 'a' + '\u0001'.repeat(98) + 'b';
  const cursor = encodeCursor(['name-asc', naam, 'a'.repeat(32)]);

  expect(renameInput.safeParse({ name: naam }).success).toBe(true);
  expect(inviteInput.safeParse({ naam, email: 'fixture@example.test', rol: 'user' }).success).toBe(true);
  expect(accountsSearch.api.safeParse({ sort: 'name-asc', cursor }).success).toBe(true);
});

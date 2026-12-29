import { expect, test } from 'vitest';
import { pgTapSources, policiesWithoutTest } from '../../scripts/kit/check-policies.mjs';

// check-policies: a policy only counts once a pgTAP assert starts with its name; a name only in a comment does not
// count.
test('a policy without an assert by name fails; with an assert it does not', () => {
  const sources = [
    "-- user_roles_select_own is tested below\nselect ok(true, 'user_roles_select_own: sees only its own role');",
    '-- accounts_select_admin: only in a comment',
  ];

  expect(policiesWithoutTest(['user_roles_select_own', 'accounts_select_admin'], sources)).toStrictEqual([
    'accounts_select_admin',
  ]);
});

test('the pgTAP sources are read', () => {
  expect(pgTapSources().some((source) => source.includes("'user_roles_select_own: "))).toBe(true);
});

import { describe, expect, test } from 'vitest';
import { createAccountContracts } from '../../shared/account/contracts.ts';
import { defineAccountPaths } from '../../shared/account/paths.ts';
import { definePermissions } from '../../shared/can.ts';
import { defineRoles, type Roles } from '../../shared/roles.ts';
import { accountTexts } from '../copy/account.ts';
import { createAccountWeb } from './create-account-web.ts';

// Spec account-module, "One role registry". Two registries with the same content are still two registry objects.
const roles = defineRoles({});
const permissions = definePermissions(roles, {});

function web(contractRoles: Roles) {
  return createAccountWeb({
    permissions,
    contracts: createAccountContracts(contractRoles),
    paths: defineAccountPaths({}),
    texts: accountTexts,
    roleLabels: { user: 'Gebruiker', admin: 'Beheerder' },
  });
}

describe('createAccountWeb', () => {
  test('account-module/AC-34: with one registry it gives the options of the account list', () => {
    expect(web(roles).routes.accounts.beforeLoad).toBeTypeOf('function');
  });

  test.each([
    { which: 'a registry with the same roles', other: defineRoles({}) },
    { which: 'a registry with one more role', other: defineRoles({ planner: { beheer: false } }) },
  ])('account-module/AC-34: contracts made with $which throw', ({ other }) => {
    expect(() => web(other)).toThrow(/regist/i);
  });
});

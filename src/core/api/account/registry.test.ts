import { describe, expect, test } from 'vitest';
import { createAccountContracts } from '../../shared/account/contracts.ts';
import { definePermissions } from '../../shared/can.ts';
import { defineRoles } from '../../shared/roles.ts';
import { createAccountApi } from './index.ts';

// Spec account-module, "One role registry". Two registries with the same content are still two registry objects.
const roles = defineRoles({});
const permissions = definePermissions(roles, {});

describe('createAccountApi', () => {
  test('account-module/AC-30: with one registry it gives GET /me and GET /accounts', () => {
    const routes = createAccountApi({ permissions, contracts: createAccountContracts(roles) });

    expect(routes.map(({ contract }) => `${contract.method} ${contract.path}`).sort()).toStrictEqual([
      'GET /accounts',
      'GET /me',
    ]);
  });

  test.each([
    { which: 'a registry with the same roles', other: defineRoles({}) },
    { which: 'a registry with one more role', other: defineRoles({ planner: { beheer: false } }) },
  ])('account-module/AC-30: contracts made with $which throw', ({ other }) => {
    const contracts = createAccountContracts(other);

    expect(() => createAccountApi({ permissions, contracts })).toThrow(/regist/i);
  });
});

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

    // CHANGED (account-module, PR 3): the actions came in, so AC-43 below holds the exact list.
    expect(routes.map(({ contract }) => `${contract.method} ${contract.path}`)).toStrictEqual(
      expect.arrayContaining(['GET /accounts', 'GET /me']),
    );
  });

  test.each([
    { which: 'a registry with the same roles', other: defineRoles({}) },
    { which: 'a registry with one more role', other: defineRoles({ planner: { beheer: false } }) },
  ])('account-module/AC-30: contracts made with $which throw', ({ other }) => {
    const contracts = createAccountContracts(other);

    expect(() => createAccountApi({ permissions, contracts })).toThrow(/regist/i);
  });
});

describe('createAccountApi: the routes of the module', () => {
  test('account-module/AC-43: it gives exactly one route for each contract, and none besides', () => {
    const contracts = createAccountContracts(roles);

    const routes = createAccountApi({ permissions, contracts });

    expect(routes.map(({ contract }) => `${contract.method} ${contract.path}`).sort()).toStrictEqual([
      'DELETE /accounts/:id',
      'DELETE /accounts/:id/invitation',
      'DELETE /me/sessions/:id',
      'GET /accounts',
      'GET /me',
      'GET /me/export',
      'GET /me/sessions',
      'PATCH /me',
      'POST /accounts/:id/activate',
      'POST /accounts/:id/block',
      'POST /accounts/:id/deactivate',
      'POST /accounts/:id/reinvite',
      'POST /accounts/:id/reset-link',
      'POST /accounts/:id/unblock',
      'POST /accounts/invite',
      'POST /me/email/bevestigen',
      'POST /me/sessions/revoke-others',
    ]);
    // The same object, not a copy with the same method and path.
    const perContract = contracts.all.map((contract) => routes.filter((route) => route.contract === contract).length);
    expect(perContract).toStrictEqual(contracts.all.map(() => 1));
    expect(routes).toHaveLength(contracts.all.length);
  });
});

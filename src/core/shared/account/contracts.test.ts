import { describe, expect, test } from 'vitest';
import { rateLimitCategory } from '../contract.ts';
import { baseRoles, defineRoles } from '../roles.ts';
import { createAccountContracts } from './contracts.ts';

// Spec account-module, "Routes and error codes": method, path, permission and rate limit category stay as in
// accountbeheer, accountbeheer-uitbreiding, privacy and rate-limit. Written out by hand.
const EXPECTED = [
  'DELETE /accounts/:id accounts:manage schrijven',
  'DELETE /accounts/:id/invitation accounts:invite duur',
  'DELETE /me/sessions/:id me:update schrijven',
  'GET /accounts accounts:read lezen',
  'GET /me me:read lezen',
  'GET /me/export app.use duur',
  'GET /me/sessions me:read lezen',
  'PATCH /me me:update schrijven',
  'POST /accounts/:id/activate accounts:manage schrijven',
  'POST /accounts/:id/block accounts:manage schrijven',
  'POST /accounts/:id/deactivate accounts:manage schrijven',
  'POST /accounts/:id/reinvite accounts:invite duur',
  'POST /accounts/:id/reset-link accounts:manage duur',
  'POST /accounts/:id/unblock accounts:manage schrijven',
  'POST /accounts/invite accounts:invite duur',
  'POST /me/email/bevestigen me:update duur',
  'POST /me/sessions/revoke-others me:update schrijven',
];

const INVITE = { name: 'Anna', email: 'anna@example.test' };
const WITH_PLANNER = defineRoles({ planner: { beheer: false } });

describe('createAccountContracts', () => {
  test('account-module/AC-13: all holds exactly the seventeen moved contracts', () => {
    const { all } = createAccountContracts(baseRoles);

    const listed = all.map(
      (contract) => `${contract.method} ${contract.path} ${contract.permission} ${rateLimitCategory(contract)}`,
    );

    expect(listed.sort()).toStrictEqual(EXPECTED);
  });

  test.each([
    { registry: 'with planner', roles: WITH_PLANNER, accepted: true },
    { registry: 'without planner', roles: baseRoles, accepted: false },
  ])(
    'account-module/AC-14: $registry the role filter and the invitation answer planner with $accepted',
    ({ roles, accepted }) => {
      const { accountsListContract, inviteContract, accountsSearch, inviteInput } = createAccountContracts(roles);
      const schemas = [
        { schema: accountsListContract.input, value: { role: 'planner' }, neighbour: { role: 'user' } },
        { schema: accountsSearch.api, value: { role: 'planner' }, neighbour: { role: 'user' } },
        { schema: inviteContract.input, value: { ...INVITE, role: 'planner' }, neighbour: { ...INVITE, role: 'user' } },
        { schema: inviteInput, value: { ...INVITE, role: 'planner' }, neighbour: { ...INVITE, role: 'user' } },
      ];

      for (const { schema, value, neighbour } of schemas) {
        expect(schema.safeParse(neighbour).success).toBe(true);
        expect(schema.safeParse(value).success).toBe(accepted);
      }
    },
  );
});

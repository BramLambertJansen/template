import { expect, test } from 'vitest';
import { ACCOUNT_SORTS, createAccountContracts } from '../../shared/account/contracts.ts';
import { defineAuditActions } from '../../shared/audit.ts';
import { definePermissions, type KitPermission } from '../../shared/can.ts';
import { encodeCursor } from '../../shared/cursor.ts';
import { baseRoles } from '../../shared/roles.ts';
import { createRouteKit } from '../route/kit.ts';
import { createAccountsListRoute } from './accounts.ts';
import type { AccountServices } from './services.ts';

const permissions = definePermissions(baseRoles, {});
const { defineRoute } = createRouteKit<KitPermission, AccountServices>({ permissions, audit: defineAuditActions({}) });
const accountsListRoute = createAccountsListRoute(defineRoute, createAccountContracts(baseRoles));

// The account list has page numbers (spec page-buttons): a cursor does not reach the handler, so never a query.
test.each(ACCOUNT_SORTS)('a cursor for %s is refused by the contract of the route, a page is not', (sort) => {
  const input = accountsListRoute.contract.input;
  const cursor = encodeCursor([sort, '2026-01-01T12:00:00Z', 'id']);

  const accepted = [
    { sort, page: '2' },
    { sort, cursor },
  ].map((query) => input.safeParse(query).success);

  expect(accepted).toStrictEqual([true, false]);
});

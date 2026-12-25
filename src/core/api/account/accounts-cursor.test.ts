import { expect, test, vi } from 'vitest';
import { createAccountContracts } from '../../shared/account/contracts.ts';
import { defineAuditActions } from '../../shared/audit.ts';
import { definePermissions, type KitPermission } from '../../shared/can.ts';
import { encodeCursor } from '../../shared/cursor.ts';
import { baseRoles } from '../../shared/roles.ts';
import { unsafeCast } from '../../shared/unsafe-cast.ts';
import { AppError } from '../errors.ts';
import { createRouteKit } from '../route/kit.ts';
import { createAccountsListRoute } from './accounts.ts';
import type { AccountServices } from './services.ts';

const permissions = definePermissions(baseRoles, {});
const { defineRoute } = createRouteKit<KitPermission, AccountServices>({ permissions, audit: defineAuditActions({}) });
const accountsListRoute = createAccountsListRoute(defineRoute, createAccountContracts(baseRoles));

test.each(['newest', 'oldest'] as const)('an invalid date cursor for %s fails before a query', async (sort) => {
  const select = vi.fn();
  const context = unsafeCast<Parameters<typeof accountsListRoute.handler>[0]>(
    {
      input: { sort, cursor: encodeCursor([sort, 'not-a-timestamp', 'id']) },
      tx: { select },
    },
    'test: the invalid cursor must be rejected before any use of the database or the actor',
  );
  await expect(accountsListRoute.handler(context)).rejects.toEqual(new AppError('VALIDATION'));
  expect(select).not.toHaveBeenCalled();
});

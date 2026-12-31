import { eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { AccountContracts } from '../../shared/account/contracts.ts';
import type { Roles } from '../../shared/roles.ts';
import { appAccounts } from '../db/schema.ts';
import { tablePage } from '../db/table-page.ts';
import type { Tx } from '../db/types.ts';
import { containsPattern } from '../route/list-query.ts';
import type { DefineAccountRoute } from './me.ts';

// The account list (spec accountbeheer). app.accounts shows something only to an admin with MFA (view, pgTAP); can()
// demands the same up front. Search, filter and sort per spec lijstpagina, by page number per spec page-buttons.

// The status as the view gives it; also read by the reset link route.
export const accountStatus = z.enum(['active', 'invited', 'blocked', 'deactivated']);

// Columns of a view are always nullable for the catalog: parse at the boundary; a null is a bug (INTERNAL_ERROR).
function accountRowOf(roles: Roles) {
  return z.object({
    id: z.string(),
    name: z.string(),
    email: z.string(),
    role: z.enum(roles.names),
    status: accountStatus,
    createdAt: z.string(),
    lastLoginAt: z.string().nullable(),
    deactivated: z.boolean(),
    blocked: z.boolean(),
    invitation: z.enum(['queued', 'sent', 'failed']).nullable(),
  });
}

interface ListContext {
  readonly input: z.output<AccountContracts['accountsListContract']['input']>;
  readonly tx: Tx;
}

const STATUS_COLUMN = {
  active: sql`${appAccounts.status} = 'active'`,
  invited: sql`${appAccounts.status} = 'invited'`,
  blocked: sql`${appAccounts.blockedAt} is not null`,
  deactivated: sql`${appAccounts.deactivatedAt} is not null`,
};

const nameKey = sql`lower(${appAccounts.name})`;

const ORDER_BY = {
  newest: [{ by: appAccounts.createdAt, direction: 'desc' }],
  oldest: [{ by: appAccounts.createdAt, direction: 'asc' }],
  'name-asc': [{ by: nameKey, direction: 'asc' }],
  'name-desc': [{ by: nameKey, direction: 'desc' }],
} as const;

function searchCondition(q: string) {
  const pattern = containsPattern(q);
  return sql`(${appAccounts.name} ilike ${pattern} or ${appAccounts.email} ilike ${pattern})`;
}

function listAccounts(accountRow: ReturnType<typeof accountRowOf>, { input, tx }: ListContext) {
  const { q, role, status } = input;
  return tablePage(tx, {
    input,
    from: appAccounts,
    select: {
      id: appAccounts.id,
      name: appAccounts.name,
      email: appAccounts.email,
      role: appAccounts.role,
      status: appAccounts.status,
      // ISO 8601 with time zone, as to_json writes it.
      createdAt: sql<string>`to_json(${appAccounts.createdAt}) #>> '{}'`.as('created_at_text'),
      lastLoginAt: sql<string | null>`to_json(${appAccounts.lastLoginAt}) #>> '{}'`.as('last_login_at_text'),
      deactivated: sql<boolean>`${appAccounts.deactivatedAt} is not null`.as('is_deactivated'),
      blocked: sql<boolean>`${appAccounts.blockedAt} is not null`.as('is_blocked'),
      invitation: appAccounts.invitation,
    },
    where: [
      q === undefined ? undefined : searchCondition(q),
      role === undefined ? undefined : eq(appAccounts.role, role),
      status === undefined ? undefined : STATUS_COLUMN[status],
    ],
    orderBy: ORDER_BY,
    key: appAccounts.id,
    item: (row) => accountRow.parse(row),
  });
}

export function createAccountsListRoute(defineRoute: DefineAccountRoute, contracts: AccountContracts) {
  const accountRow = accountRowOf(contracts.roles);
  return defineRoute(contracts.accountsListContract, (ctx) => listAccounts(accountRow, ctx));
}

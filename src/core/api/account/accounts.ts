import { type SQL, and, asc, desc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { ACCOUNT_SORTS, type AccountContracts } from '../../shared/account/contracts.ts';
import { ACCOUNTS_PAGE_SIZE } from '../../shared/limits.ts';
import type { Roles } from '../../shared/roles.ts';
import { appAccounts } from '../db/schema.ts';
import type { Tx } from '../db/types.ts';
import { containsPattern, decodeListCursor } from '../route/list-query.ts';
import type { DefineAccountRoute } from './me.ts';

// The account list (spec accountbeheer). app.accounts shows something only to an admin with MFA (view, pgTAP); can()
// demands the same up front. Search, filter and sort per spec lijstpagina; the cursor is [sort, key, id] of the last
// row.

// The status as the view gives it; also read by the reset link route of the app.
export const accountStatus = z.enum(['active', 'invited', 'blocked', 'deactivated']);

// Columns of a view are always nullable for the catalog: parse at the boundary; a null is a bug (INTERNAL_ERROR).
function accountRowOf(roles: Roles) {
  return z.object({
    id: z.string(),
    naam: z.string(),
    email: z.string(),
    rol: z.enum(roles.names),
    status: accountStatus,
    aangemaakt: z.string(),
    naamKey: z.string(),
    laatstIngelogd: z.string().nullable(),
    gedeactiveerd: z.boolean(),
    geblokkeerd: z.boolean(),
    invitation: z.enum(['queued', 'sent', 'failed']).nullable(),
  });
}

interface List {
  readonly accountsSearch: AccountContracts['accountsSearch'];
  readonly accountRow: ReturnType<typeof accountRowOf>;
}

interface ListContext {
  readonly input: z.output<AccountContracts['accountsListContract']['input']>;
  readonly tx: Tx;
}

type Sort = (typeof ACCOUNT_SORTS)[number];

// The cursor belongs to one sort order: [sort, key, id]; the helper supplies key and id, a foreign cursor gives
// VALIDATION.
function keyParts(sort: Sort): readonly [z.ZodType<string>, z.ZodType<string>] {
  return [sort === 'newest' || sort === 'oldest' ? z.iso.datetime({ offset: true }) : z.string(), z.string()];
}

const STATUS_COLUMN = {
  actief: sql`${appAccounts.status} = 'active'`,
  uitgenodigd: sql`${appAccounts.status} = 'invited'`,
  geblokkeerd: sql`${appAccounts.blockedAt} is not null`,
  gedeactiveerd: sql`${appAccounts.deactivatedAt} is not null`,
};

const STATUS_LABEL = {
  active: 'actief',
  invited: 'uitgenodigd',
  blocked: 'geblokkeerd',
  deactivated: 'gedeactiveerd',
} as const;

const INVITATION_LABEL = { queued: 'wachtrij', sent: 'verstuurd', failed: 'mislukt' } as const;

const naamKey = sql<string>`lower(${appAccounts.name})`;
const aangemaaktKey = sql<string>`to_json(${appAccounts.createdAt}) #>> '{}'`;

// The filter, the search and the place after the cursor.
function listConditions(input: ListContext['input'], from: readonly [string, string] | null): SQL[] {
  const { sort, q, rol, status } = input;
  const byName = sort === 'name-asc' || sort === 'name-desc';
  const descending = sort === 'newest' || sort === 'name-desc';
  const keyColumn = byName ? sql`lower(${appAccounts.name})` : sql`${appAccounts.createdAt}`;
  const keyCast = byName ? sql`` : sql`::timestamptz`;
  const conditions: SQL[] = [];
  if (q !== undefined) {
    const pattern = containsPattern(q);
    conditions.push(sql`(${appAccounts.name} ilike ${pattern} or ${appAccounts.email} ilike ${pattern})`);
  }
  if (rol !== undefined) conditions.push(eq(appAccounts.role, rol));
  if (status !== undefined) conditions.push(STATUS_COLUMN[status]);
  if (from !== null) {
    const operator = descending ? sql`<` : sql`>`;
    conditions.push(sql`(${keyColumn}, ${appAccounts.id}) ${operator} (${from[0]}${keyCast}, ${from[1]})`);
  }
  return conditions;
}

async function listAccounts({ accountsSearch, accountRow }: List, { input, tx }: ListContext) {
  const { sort } = input;
  const byName = sort === 'name-asc' || sort === 'name-desc';
  const descending = sort === 'newest' || sort === 'name-desc';
  const conditions = listConditions(input, decodeListCursor(accountsSearch, input, keyParts(sort)));
  const order = descending ? desc : asc;
  const rows = await tx
    .select({
      id: appAccounts.id,
      naam: appAccounts.name,
      email: appAccounts.email,
      rol: appAccounts.role,
      status: appAccounts.status,
      // ISO 8601 with microseconds: the same value goes back unchanged into the cursor.
      aangemaakt: aangemaaktKey,
      naamKey,
      laatstIngelogd: sql<string | null>`to_json(${appAccounts.lastLoginAt}) #>> '{}'`,
      gedeactiveerd: sql<boolean>`${appAccounts.deactivatedAt} is not null`,
      geblokkeerd: sql<boolean>`${appAccounts.blockedAt} is not null`,
      invitation: appAccounts.invitation,
    })
    .from(appAccounts)
    .where(conditions.length === 0 ? undefined : and(...conditions))
    .orderBy(order(byName ? naamKey : appAccounts.createdAt), order(appAccounts.id))
    .limit(ACCOUNTS_PAGE_SIZE + 1);

  const page = rows.slice(0, ACCOUNTS_PAGE_SIZE).map((row) => accountRow.parse(row));
  const last = page.at(-1);
  return {
    items: page.map((row) => ({
      id: row.id,
      naam: row.naam,
      email: row.email,
      rol: row.rol,
      aangemaakt: row.aangemaakt,
      status: STATUS_LABEL[row.status],
      laatstIngelogd: row.laatstIngelogd,
      gedeactiveerd: row.gedeactiveerd,
      geblokkeerd: row.geblokkeerd,
      uitnodiging: row.invitation === null ? null : INVITATION_LABEL[row.invitation],
    })),
    nextCursor:
      rows.length > ACCOUNTS_PAGE_SIZE && last !== undefined
        ? accountsSearch.encodeCursor(sort, [byName ? last.naamKey : last.aangemaakt, last.id])
        : null,
  };
}

export function createAccountsListRoute(defineRoute: DefineAccountRoute, contracts: AccountContracts) {
  const list: List = { accountsSearch: contracts.accountsSearch, accountRow: accountRowOf(contracts.roles) };
  return defineRoute(contracts.accountsListContract, (ctx) => listAccounts(list, ctx));
}

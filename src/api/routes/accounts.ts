import { type SQL, and, asc, desc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { containsPattern, decodeListCursor } from '#core/api/route/list-query.ts';
import {
  ACCOUNT_SORTS,
  accountsListContract,
  accountsSearch,
  activateContract,
  blockContract,
  deactivateContract,
  deleteAccountContract,
  inviteContract,
  reinviteContract,
  resetLinkContract,
  revokeInvitationContract,
  unblockContract,
} from '#shared/contracts/accounts.ts';
import { ACCOUNTS_PAGE_SIZE } from '#shared/limits.ts';
import { roles } from '#shared/roles.ts';
import { AppError } from '#core/api/errors.ts';
import { appAccounts } from '../db/schema.ts';
import { defineRoute } from '../kit.ts';

// Account management (spec accountbeheer). app.accounts shows something only to an admin with MFA (view, pgTAP); can()
// demands the same up front. Search, filter and sort per spec lijstpagina; the cursor is [sort, key, id] of the last
// row.

// Columns of a view are always nullable for the catalog: parse at the boundary; a null is a bug (INTERNAL_ERROR).
const accountRow = z.object({
  id: z.string(),
  naam: z.string(),
  email: z.string(),
  rol: z.enum(roles.names),
  status: z.enum(['active', 'invited', 'blocked', 'deactivated']),
  aangemaakt: z.string(),
  naamKey: z.string(),
  laatstIngelogd: z.string().nullable(),
  gedeactiveerd: z.boolean(),
  geblokkeerd: z.boolean(),
  invitation: z.enum(['queued', 'sent', 'failed']).nullable(),
});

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

export const accountsListRoute = defineRoute(accountsListContract, async ({ input, tx }) => {
  const { sort, q, rol, status } = input;
  const byName = sort === 'name-asc' || sort === 'name-desc';
  const descending = sort === 'newest' || sort === 'name-desc';
  const from = decodeListCursor(accountsSearch, input, keyParts(sort));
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
});

// The role, the audit row and the row in the mail outbox go in the admin's transaction (app.assign_role,
// app.audit_account_action and app.enqueue_mail demand an admin with MFA); the worker sends the mail
// (spec mail-outbox, part B). Clean up a half auth account only after rollback (spec audit-log, OV-C2).
export const inviteRoute = defineRoute(inviteContract, async ({ input, tx, services, afterRollback }) => {
  const { userId } = await services.invitations.invite(
    { name: input.naam, email: input.email },
    async (id) => {
      await tx.execute(sql`select app.assign_role(${id}, ${input.rol})`);
      await tx.execute(sql`select app.audit_account_action('core.account.invite', ${id})`);
      await tx.execute(sql`select app.enqueue_mail('core.invitation', ${id})`);
    },
    { afterRollback },
  );
  return { id: userId };
});

// The row comes before the service: NOT_FOUND or ALREADY_ACTIVE rolls back the transaction, so the row too. The service
// already erases the old links before the commit (spec mail-outbox, part B); then the row in the outbox (or a waiting
// row that now goes).
export const reinviteRoute = defineRoute(reinviteContract, async ({ input, tx, services }) => {
  await tx.execute(sql`select app.audit_account_action('core.account.reinvite', ${input.id})`);
  await services.invitations.reinvite(input.id);
  await tx.execute(sql`select app.enqueue_mail('core.invitation', ${input.id})`);
  return null;
});

// Revoke an invitation (spec accountbeheer-uitbreiding, RLS safety net): the service runs as auth_service outside RLS,
// so first the row from app.accounts in the transaction of the admin with MFA (no row: NOT_FOUND). Only 'invited' goes
// to the service, which checks again for a credential under lock. The audit row comes before the service, as in
// reinviteRoute: an error rolls it back. If the route commit fails after the service, the account is gone without a row
// (known gap, ADR 0051, R-DB-15).
export const revokeInvitationRoute = defineRoute(revokeInvitationContract, async ({ input, tx, services }) => {
  const [row] = await tx
    .select({ status: appAccounts.status })
    .from(appAccounts)
    .where(sql`${appAccounts.id} = ${input.id}`)
    .limit(1);
  if (row === undefined) throw new AppError('NOT_FOUND');
  if (row.status !== 'invited') throw new AppError('ALREADY_ACTIVE');
  await tx.execute(sql`select app.audit_account_action('core.account.revoke', ${input.id})`);
  await services.invitations.revoke(input.id);
  return null;
});

// Send a reset link (spec accountbeheer-uitbreiding, RLS safety net): the service runs as auth_service outside RLS, so
// first the row from app.accounts in the transaction of the admin with MFA. Only 'active' goes through; the audit row
// comes before the service, as in reinviteRoute. The service erases the old tokens right away; the row in the mail
// outbox (core.password_reset) follows in the same transaction, the worker makes the link and sends
// (spec mail-outbox, part D).
const RESET_REFUSAL = {
  invited: 'ACCOUNT_INVITED',
  blocked: 'ACCOUNT_BLOCKED',
  deactivated: 'ACCOUNT_DEACTIVATED',
} as const;

export const resetLinkRoute = defineRoute(resetLinkContract, async ({ input, tx, services }) => {
  const [row] = await tx
    .select({ status: appAccounts.status })
    .from(appAccounts)
    .where(sql`${appAccounts.id} = ${input.id}`)
    .limit(1);
  if (row === undefined) throw new AppError('NOT_FOUND');
  const status = accountRow.shape.status.parse(row.status);
  if (status !== 'active') throw new AppError(RESET_REFUSAL[status]);
  await tx.execute(sql`select app.audit_account_action('core.account.reset_link', ${input.id})`);
  await services.invitations.sendResetLink(input.id);
  await tx.execute(sql`select app.enqueue_mail('core.password_reset', ${input.id})`);
  return null;
});

// Block (ADR 0043 point 18): the function in the admin's transaction (NOT_FOUND, OWN_ACCOUNT, ACCOUNT_INVITED and
// LAST_ADMIN come from the database as P0001), clean up sessions after commit. A cleanup error does not undo the block.
export const blockRoute = defineRoute(blockContract, async ({ input, tx, services, afterCommit }) => {
  await tx.execute(sql`select app.set_account_blocked(${input.id}, true)`);
  afterCommit(() => services.sessions.revokeAll(input.id));
  return null;
});

export const unblockRoute = defineRoute(unblockContract, async ({ input, tx }) => {
  await tx.execute(sql`select app.set_account_blocked(${input.id}, false)`);
  return null;
});

export const deactivateRoute = defineRoute(deactivateContract, async ({ input, tx }) => {
  await tx.execute(sql`select app.set_account_deactivated(${input.id}, true)`);
  return null;
});

export const activateRoute = defineRoute(activateContract, async ({ input, tx }) => {
  await tx.execute(sql`select app.set_account_deactivated(${input.id}, false)`);
  return null;
});

// Spec privacy, part C: ctx.privacy.deleteAccount(input.id) (app.delete_account and then every eraser, in the same tx;
// NOT_FOUND, OWN_ACCOUNT and LAST_ADMIN come from the database). The sessions disappear with the cascade.
export const deleteAccountRoute = defineRoute(deleteAccountContract, async ({ input, privacy }) => {
  await privacy.deleteAccount(input.id);
  return null;
});

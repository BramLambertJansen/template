import { sql } from 'drizzle-orm';
import {
  type AccountContracts,
  activateContract,
  blockContract,
  deactivateContract,
  deleteAccountContract,
  reinviteContract,
  resetLinkContract,
  revokeInvitationContract,
  unblockContract,
} from '../../shared/account/contracts.ts';
import { appAccounts } from '../db/schema.ts';
import { AppError } from '../errors.ts';
import { accountStatus } from './accounts.ts';
import type { DefineAccountRoute } from './me.ts';

// The actions on accounts (spec accountbeheer), one factory per route.
// app.accounts shows something only to an admin with MFA (view, pgTAP) and can() demands the same up front.

// The role, the audit row and the row in the mail outbox go in the admin's transaction (app.assign_role,
// app.audit_account_action and app.enqueue_mail demand an admin with MFA); the worker sends the mail
// (spec mail-outbox, part B). Clean up a half auth account only after rollback (spec audit-log, OV-C2).
export function createInviteRoute(defineRoute: DefineAccountRoute, contracts: AccountContracts) {
  return defineRoute(contracts.inviteContract, async ({ input, tx, services, afterRollback }) => {
    const { userId } = await services.invitations.invite(
      { name: input.name, email: input.email },
      async (id) => {
        await tx.execute(sql`select app.assign_role(${id}, ${input.role})`);
        await tx.execute(sql`select app.audit_account_action('core.account.invite', ${id})`);
        await tx.execute(sql`select app.enqueue_mail('core.invitation', ${id})`);
      },
      { afterRollback },
    );
    return { id: userId };
  });
}

// The row comes before the service: NOT_FOUND or ALREADY_ACTIVE rolls back the transaction, so the row too. The service
// already erases the old links before the commit (spec mail-outbox, part B); then the row in the outbox (or a waiting
// row that now goes).
export function createReinviteRoute(defineRoute: DefineAccountRoute) {
  return defineRoute(reinviteContract, async ({ input, tx, services }) => {
    await tx.execute(sql`select app.audit_account_action('core.account.reinvite', ${input.id})`);
    await services.invitations.reinvite(input.id);
    await tx.execute(sql`select app.enqueue_mail('core.invitation', ${input.id})`);
    return null;
  });
}

// Revoke an invitation (spec accountbeheer-uitbreiding, RLS safety net): the service runs as auth_service outside RLS,
// so first the row from app.accounts in the transaction of the admin with MFA (no row: NOT_FOUND). Only 'invited' goes
// to the service, which checks again for a credential under lock. The audit row comes before the service, as in
// the reinvite route: an error rolls it back. If the route commit fails after the service, the account is gone without a row
// (known gap, ADR 0051, R-DB-15).
export function createRevokeInvitationRoute(defineRoute: DefineAccountRoute) {
  return defineRoute(revokeInvitationContract, async ({ input, tx, services }) => {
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
}

// Send a reset link (spec accountbeheer-uitbreiding, RLS safety net): the service runs as auth_service outside RLS, so
// first the row from app.accounts in the transaction of the admin with MFA. Only 'active' goes through; the audit row
// comes before the service, as in the reinvite route. The service erases the old tokens right away; the row in the mail
// outbox (core.password_reset) follows in the same transaction, the worker makes the link and sends
// (spec mail-outbox, part D).
const RESET_REFUSAL = {
  invited: 'ACCOUNT_INVITED',
  blocked: 'ACCOUNT_BLOCKED',
  deactivated: 'ACCOUNT_DEACTIVATED',
} as const;

export function createResetLinkRoute(defineRoute: DefineAccountRoute) {
  return defineRoute(resetLinkContract, async ({ input, tx, services }) => {
    const [row] = await tx
      .select({ status: appAccounts.status })
      .from(appAccounts)
      .where(sql`${appAccounts.id} = ${input.id}`)
      .limit(1);
    if (row === undefined) throw new AppError('NOT_FOUND');
    const status = accountStatus.parse(row.status);
    if (status !== 'active') throw new AppError(RESET_REFUSAL[status]);
    await tx.execute(sql`select app.audit_account_action('core.account.reset_link', ${input.id})`);
    await services.invitations.sendResetLink(input.id);
    await tx.execute(sql`select app.enqueue_mail('core.password_reset', ${input.id})`);
    return null;
  });
}

// Block (ADR 0043 point 18): the function in the admin's transaction (NOT_FOUND, OWN_ACCOUNT, ACCOUNT_INVITED and
// LAST_ADMIN come from the database as P0001), clean up sessions after commit. A cleanup error does not undo the block.
export function createBlockRoute(defineRoute: DefineAccountRoute) {
  return defineRoute(blockContract, async ({ input, tx, services, afterCommit }) => {
    await tx.execute(sql`select app.set_account_blocked(${input.id}, true)`);
    afterCommit(() => services.sessions.revokeAll(input.id));
    return null;
  });
}

export function createUnblockRoute(defineRoute: DefineAccountRoute) {
  return defineRoute(unblockContract, async ({ input, tx }) => {
    await tx.execute(sql`select app.set_account_blocked(${input.id}, false)`);
    return null;
  });
}

export function createDeactivateRoute(defineRoute: DefineAccountRoute) {
  return defineRoute(deactivateContract, async ({ input, tx }) => {
    await tx.execute(sql`select app.set_account_deactivated(${input.id}, true)`);
    return null;
  });
}

export function createActivateRoute(defineRoute: DefineAccountRoute) {
  return defineRoute(activateContract, async ({ input, tx }) => {
    await tx.execute(sql`select app.set_account_deactivated(${input.id}, false)`);
    return null;
  });
}

// Spec privacy, part C: ctx.privacy.deleteAccount(input.id) (app.delete_account and then every eraser, in the same tx;
// NOT_FOUND, OWN_ACCOUNT and LAST_ADMIN come from the database). The sessions disappear with the cascade.
export function createDeleteAccountRoute(defineRoute: DefineAccountRoute) {
  return defineRoute(deleteAccountContract, async ({ input, privacy }) => {
    await privacy.deleteAccount(input.id);
    return null;
  });
}

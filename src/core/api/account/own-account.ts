import { sql } from 'drizzle-orm';
import {
  confirmEmailContract,
  exportContract,
  exportKern,
  revokeOtherSessionsContract,
  revokeSessionContract,
  sessionsListContract,
  type AccountContracts,
} from '../../shared/account/contracts.ts';
import type { DefineAccountRoute } from './me.ts';

// The own account (spec eigen-account), one factory per route: always via ctx.actor, never an ID from the input for
// whom it is, and via Better Auth (better_auth."user" belongs to auth_service).
export function createRenameRoute(defineRoute: DefineAccountRoute, contracts: AccountContracts) {
  return defineRoute(contracts.renameContract, async ({ actor, input, services }) => {
    await services.profile.rename(actor.userId, input.name);
    return null;
  });
}

export function createSessionsListRoute(defineRoute: DefineAccountRoute) {
  return defineRoute(sessionsListContract, async ({ actor, services }) => {
    const sessions = await services.sessions.list(actor);
    return {
      items: sessions.map((session) => ({
        id: session.id,
        device: session.device,
        createdAt: session.createdAt,
        lastActiveAt: session.lastActiveAt,
        current: session.current,
      })),
    };
  });
}

export function createRevokeSessionRoute(defineRoute: DefineAccountRoute) {
  return defineRoute(revokeSessionContract, async ({ actor, input, services }) => {
    await services.sessions.revoke(actor, input.id);
    return null;
  });
}

export function createRevokeOtherSessionsRoute(defineRoute: DefineAccountRoute) {
  return defineRoute(revokeOtherSessionsContract, async ({ actor, services }) => {
    await services.sessions.revokeOthers(actor);
    return null;
  });
}

export function createConfirmEmailRoute(defineRoute: DefineAccountRoute) {
  return defineRoute(confirmEmailContract, async ({ actor, input, services, headers }) => {
    return { step: await services.profile.confirmEmail(actor, input.token, headers) };
  });
}

// Spec privacy, parts B and D: app.kit_export_me() (the actor from withUser, no argument) and then every exporter
// (ctx.privacy.exportForActor), in the same tx. The contract checks the shape of core.
export function createExportRoute(defineRoute: DefineAccountRoute) {
  return defineRoute(exportContract, async ({ tx, privacy }) => {
    const result = await tx.execute<{ core: unknown }>(sql`select app.kit_export_me() as core`);
    const core = exportKern.parse(result.rows[0]?.core);
    const app = await privacy.exportForActor();
    return { format: 2 as const, createdAt: new Date().toISOString(), core, app };
  });
}

import { sql } from 'drizzle-orm';
import {
  confirmEmailContract,
  exportContract,
  exportKern,
  meContract,
  renameContract,
  revokeOtherSessionsContract,
  revokeSessionContract,
  sessionsListContract,
} from '#shared/contracts/me.ts';
import { defineRoute } from '../kit.ts';

// The actor comes from the session and the role from the database (createApp); no own query needed.
export const meRoute = defineRoute(meContract, ({ actor }) => ({
  id: actor.userId,
  name: actor.name,
  email: actor.email,
  role: actor.role,
  twoFactor: actor.twoFactorEnabled,
}));

// Spec eigen-account: always the own account (ctx.actor), via Better Auth (better_auth."user" belongs to auth_service).
export const renameRoute = defineRoute(renameContract, async ({ actor, input, services }) => {
  await services.profile.rename(actor.userId, input.name);
  return null;
});

// Own sessions and email change (spec eigen-account): always via ctx.actor, never an ID from the input for whom it is.
export const sessionsListRoute = defineRoute(sessionsListContract, async ({ actor, services }) => {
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

export const revokeSessionRoute = defineRoute(revokeSessionContract, async ({ actor, input, services }) => {
  await services.sessions.revoke(actor, input.id);
  return null;
});

export const revokeOtherSessionsRoute = defineRoute(revokeOtherSessionsContract, async ({ actor, services }) => {
  await services.sessions.revokeOthers(actor);
  return null;
});

export const confirmEmailRoute = defineRoute(confirmEmailContract, async ({ actor, input, services, headers }) => {
  return { stap: await services.profile.confirmEmail(actor, input.token, headers) };
});

// Spec privacy, part B: app.export_me() (the actor from withUser, no argument) and then every exporter
// (ctx.privacy.exportForActor), in the same tx. The contract checks the shape of kern.
export const exportRoute = defineRoute(exportContract, async ({ tx, privacy }) => {
  const result = await tx.execute<{ kern: unknown }>(sql`select app.export_me() as kern`);
  const kern = exportKern.parse(result.rows[0]?.kern);
  const app = await privacy.exportForActor();
  return { formaat: 1 as const, gemaakt: new Date().toISOString(), kern, app };
});

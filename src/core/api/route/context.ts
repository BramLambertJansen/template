import type { SessionStrength } from '../../shared/can.ts';
import type { AuditActions, AuditFn } from '../../shared/audit.ts';
import type { Method } from '../../shared/contract.ts';
import type { UserId } from '../../shared/ids.ts';
import type { Tx } from '../db/types.ts';
import type { PrivacyContext } from '../privacy/index.ts';

// What a handler and the partner step of the kit get. A file of its own so kit.ts (RouteDef) and partner.ts
// (PartnerStep) both use it without importing each other in a cycle; kit.ts re-exports it.

export interface RouteActor {
  readonly userId: UserId;
  // The session of this request (not the token): for routes that show or end sessions.
  readonly sessionId: string;
  // The role from user_roles; the permission check has already established that the registry of the app knows it.
  readonly role: string;
  readonly sessionStrength: SessionStrength;
  readonly name: string;
  readonly email: string;
  // TOTP set up (twoFactorEnabled from the session); false when the gateway does not supply it
  // (spec accountbeheer-uitbreiding).
  readonly twoFactorEnabled: boolean;
  // The mark of the session (spec stay-signed-in); absent is false.
  readonly staySignedIn?: boolean;
}

// What prepare gets (spec bestandsopslag, "Route kit in twee fasen"): the validated input, the actor without a role
// (the role comes only in the second withUser) and services; no tx, because prepare runs without a transaction or
// connection.
export interface PrepareContext<Input, Services = unknown> {
  readonly input: Input;
  readonly actor: { readonly userId: UserId; readonly sessionStrength: SessionStrength };
  readonly services: Services;
}

// services: what the app passes in createApp (e.g. inviting via Better Auth); typed via createRouteKit<…, Services>.
export interface RouteContext<Input, Services = unknown, Audit extends AuditActions = AuditActions> {
  readonly input: Input;
  readonly actor: RouteActor;
  readonly tx: Tx;
  readonly services: Services;
  readonly audit: AuditFn<Audit>;
  // The request headers, for a call to Better Auth on behalf of this user (auth.api.* reads the session from them).
  readonly headers: Headers;
  // External effects only after commit; compensation only after rollback and release of the connection.
  readonly afterCommit: (effect: () => Promise<unknown>) => void;
  readonly afterRollback: (effect: () => Promise<unknown>) => void;
  // Export and deletion (spec privacy): bound to this tx and ctx.actor; usable only in the normal route path.
  readonly privacy: PrivacyContext;
}

// Context of a handler (spec route-valkuilen, point 4): a GET handler gets no audit. Not distributive, so a
// broad M (Method) keeps audit and generic code in core keeps typechecking.
export type HandlerContext<M extends Method, Input, Services = unknown, Audit extends AuditActions = AuditActions> = [
  M,
] extends ['GET']
  ? Omit<RouteContext<Input, Services, Audit>, 'audit'>
  : RouteContext<Input, Services, Audit>;

// Spec route-valkuilen, point 4: with a GET contract the handler of the app gets a context without audit, also when
// running (type and value alike). Other methods get the context unchanged.
export function handlerContext<Input, Services>(
  method: Method,
  ctx: HandlerContext<'GET', Input, Services>,
): HandlerContext<'GET', Input, Services> {
  if (method !== 'GET') return ctx;
  // Every key except audit; a new key in RouteContext must be added here (the return type demands it).
  const { input, actor, tx, services, headers, afterCommit, afterRollback, privacy } = ctx;
  return { input, actor, tx, services, headers, afterCommit, afterRollback, privacy };
}

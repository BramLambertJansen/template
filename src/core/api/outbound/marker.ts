import { AsyncLocalStorage } from 'node:async_hooks';
import type { ActorRole, Actor, Tx, WithUser, WithUserOptions } from '../db/types.ts';

// The marker (spec uitgaande-client, ADR 0077 point 3): inside a withUser transaction and in afterCommit the client
// refuses every call. createApp sets it around the withUser callback of every route, route-effects around afterCommit;
// guardWithUser covers a withUser outside a route. src/core/api/db does not change for this (critical path, R-WORK-05).
const marker = new AsyncLocalStorage<true>();

// Runs work under the marker; whatever work starts asynchronously inherits it too.
export function forbidOutbound<T>(work: () => T): T {
  return marker.run(true, work);
}

// Runs work without the marker (afterRollback cleanup), also when it starts from a marked context.
export function allowOutbound<T>(work: () => T): T {
  return marker.exit(work);
}

export function outboundForbidden(): boolean {
  return marker.getStore() === true;
}

// Wraps the work callback of withUser in the marker; composeServer (server/compose.ts) applies it once to the withUser
// outside routes.
export function guardWithUser(withUser: WithUser): WithUser {
  return <T>(actor: Actor, work: (tx: Tx, actorRole: ActorRole) => Promise<T>, options: WithUserOptions) =>
    withUser(actor, async (tx, actorRole) => forbidOutbound(async () => work(tx, actorRole)), options);
}

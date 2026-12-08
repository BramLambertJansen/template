import { randomUUID } from 'node:crypto';
import { drizzle } from 'drizzle-orm/node-postgres';
import type { Pool, PoolClient } from 'pg';
import type { AuthGateway, SessionInfo } from '../auth/auth.ts';
import { translateDatabaseError } from '../errors.ts';
import type { Actor, ActorRole, SessionStrength, TransactionOutcome, Tx, WithUserOptions } from './types.ts';
import { reportTransactionOutcome } from './transaction-observer.ts';
import { checkActor, checkRequestId, consumeRateLimit, createWithUser, enterActor, rateLimited } from './with-user.ts';
import { UserId } from '../../shared/ids.ts';

// Testkit (framework §4, ADR 0042): one transaction per test that rolls back at the end, a savepoint per withUser
// call. Only through testing.ts, so only from test files (dependency-cruiser: testing-alleen-in-tests).

export interface TestUser {
  readonly actor: Actor;
  readonly name: string;
  readonly email: string;
  // An AuthGateway that always gives the session of this user: for createApp with the real database and RLS.
  readonly auth: AuthGateway;
}

export interface AsUserOptions {
  // Default: mfa for an admin role from app.roles (the normal admin session), otherwise password.
  readonly sessionStrength?: SessionStrength;
  readonly name?: string;
}

// Like WithUser, but the testkit generates the requestId (ADR 0051; OV-A2 of spec audit-log) so a test does not have
// to give it.
export type TestWithUser = <T>(
  actor: Actor,
  work: (tx: Tx, actorRole: ActorRole) => Promise<T>,
  options?: Partial<WithUserOptions>,
) => Promise<T>;

export interface TestDb {
  // Same contract as withUser; `readOnly` does not count here (a savepoint cannot become read-only), `rateLimit` does.
  readonly withUser: TestWithUser;
  // A new user with this role from app.roles (null: without a row in user_roles), only visible inside this test.
  readonly asUser: (role: string | null, options?: AsUserOptions) => Promise<TestUser>;
  readonly rollback: () => Promise<void>;
}

// After a release, SET LOCAL and set_config(…, true) stay until the end of the outer transaction: reset them.
async function leaveActor(client: PoolClient): Promise<void> {
  await client.query('reset role');
  await client.query(
    "select set_config('app.user_id', '', true), set_config('app.session_strength', '', true), set_config('app.request_id', '', true)",
  );
}

function testWithUser(client: PoolClient): TestWithUser {
  let savepoints = 0;
  // Like withUser: a savepoint per step; the count (rateLimit) in an own savepoint before the one of the work, so
  // work that rolls back still counts (spec rate-limit).
  const inSavepoint = async <T>(run: () => Promise<T>, observe?: (outcome: TransactionOutcome) => void): Promise<T> => {
    savepoints += 1;
    const savepoint = `with_user_${String(savepoints)}`;
    await client.query(`savepoint ${savepoint}`);
    let outcome: TransactionOutcome = 'unknown';
    try {
      const result = await run();
      await client.query(`release savepoint ${savepoint}`);
      outcome = 'committed';
      return result;
    } catch (error) {
      await client.query(`rollback to savepoint ${savepoint}`);
      outcome = 'rolledBack';
      throw translateDatabaseError(error);
    } finally {
      try {
        await leaveActor(client);
      } finally {
        observe?.(outcome);
      }
    }
  };
  return async (actor, work, options = {}) => {
    const { rateLimit, requestId = randomUUID() } = options;
    checkActor(actor);
    checkRequestId(requestId);
    if (rateLimit !== undefined) {
      const retryAfter = await inSavepoint(async () => {
        await enterActor(client, actor, requestId);
        return consumeRateLimit(client, rateLimit);
      });
      if (retryAfter > 0) throw rateLimited(retryAfter);
    }
    // In this rolling-back testkit this is the logical savepoint outcome, not a durable database commit.
    return inSavepoint(
      async () => work(drizzle({ client }), await enterActor(client, actor, requestId)),
      (outcome) => {
        reportTransactionOutcome({ ...options, requestId }, outcome);
      },
    );
  };
}

// The real withUser on an own pool (for leak and race tests), with a generated requestId so a test does not have to
// give it.
export function createTestWithUser(pool: Pool): TestWithUser {
  const withUser = createWithUser(pool);
  return (actor, work, options) => withUser(actor, work, { ...options, requestId: options?.requestId ?? randomUUID() });
}

// The admin flag of the role from app.roles (spec rollenregister): the testkit does not know the app's registry.
async function isBeheer(client: PoolClient, role: string | null): Promise<boolean> {
  if (role === null) return false;
  const { rows } = await client.query<{ beheer: boolean }>('select beheer from app.roles where name = $1', [role]);
  return rows[0]?.beheer === true;
}

function gatewayFor(session: SessionInfo): AuthGateway {
  return {
    handler: () => Promise.resolve(new Response(null, { status: 404 })),
    getSession: () => Promise.resolve({ session, setCookie: [] }),
  };
}

// The pool connects as app_migrator (MIGRATOR_DATABASE_URL, only in test/): it may, inside the test transaction, create
// a user in better_auth and assign a role without an actor, and become app_authenticated through SET ROLE
// (db/init/02-test-tools.sql). This is the only place outside Better Auth that writes rows in better_auth; everything
// rolls back.
export async function beginTestDb(pool: Pool): Promise<TestDb> {
  const client = await pool.connect();
  await client.query('begin');
  const asUser: TestDb['asUser'] = async (role, options = {}) => {
    const id = UserId.parse(`test-${randomUUID()}`);
    const name = options.name ?? 'Test Gebruiker';
    const email = `${id}@test.local`;
    await client.query('insert into better_auth."user" (id, name, email, "emailVerified") values ($1, $2, $3, true)', [
      id,
      name,
      email,
    ]);
    if (role !== null) await client.query('select app.assign_role($1, $2)', [id, role]);
    const sessionStrength = options.sessionStrength ?? ((await isBeheer(client, role)) ? 'mfa' : 'password');
    const actor = { userId: id, sessionStrength };
    return { actor, name, email, auth: gatewayFor({ ...actor, sessionId: `sessie-${id}`, name, email }) };
  };
  return {
    withUser: testWithUser(client),
    asUser,
    rollback: async () => {
      try {
        await client.query('rollback');
      } finally {
        client.release();
      }
    },
  };
}

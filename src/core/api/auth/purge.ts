import type { Pool, PoolClient } from 'pg';
import {
  AUTH_RATE_LIMIT_KEEP_SECONDS,
  MAX_PURGE_BATCH,
  SESSION_ABSOLUTE_SECONDS,
  SESSION_IDLE_SECONDS,
} from '../../shared/limits.ts';
import { drainBatches } from '../jobs/drain.ts';
import { CORE_JOB_KEYS, JOB_LOCK_NAMESPACE } from '../jobs/lock.ts';

export interface PurgeReport {
  readonly session: number;
  readonly verification: number;
  readonly rateLimit: number;
}

// Per table the where clause of what has expired (spec achtergrondtaken, part D; ADR 0050 point 3). Periods from
// limits.ts as parameter $1, the batch size as $2; the time comes from the database. Fixed text: no input in the SQL.
const EXPIRED = {
  // Expired, or older than the absolute period of 7 days (ADR 0041), also when expiresAt lies later through extension.
  session: {
    table: 'better_auth.session',
    where: `"expiresAt" < pg_catalog.now() or "createdAt" < pg_catalog.now() - pg_catalog.make_interval(secs => $1)`,
    seconds: SESSION_ABSOLUTE_SECONDS,
  },
  // The validity is already in expiresAt (invitations, reset links); $1 only for the same shape.
  verification: {
    table: 'better_auth.verification',
    where: `"expiresAt" < pg_catalog.now() - pg_catalog.make_interval(secs => $1)`,
    seconds: 0,
  },
  // lastRequest is epoch ms (bigint): older than the longest fixed window of Better Auth 1.7.30.
  rateLimit: {
    table: 'better_auth."rateLimit"',
    where: `"lastRequest" < (pg_catalog.date_part('epoch', pg_catalog.now()) * 1000)::bigint - $1::bigint * 1000`,
    seconds: AUTH_RATE_LIMIT_KEEP_SECONDS,
  },
} as const;

interface Target {
  readonly table: string;
  readonly where: string;
  readonly seconds: number;
}

// Sessions that end too late (spec idle-sign-out): written under a longer idle time than the app has now, or without
// rememberMe (a fixed 24 hours in Better Auth). Not a session with the mark (spec stay-signed-in).
// $1 = the idle time, $2 = the idle time plus the margin, $3 = batch size.
const SHORTEN = `update better_auth.session set "expiresAt" = pg_catalog.now() + pg_catalog.make_interval(secs => $1)
  where ctid = any (array(select ctid from better_auth.session
    where "expiresAt" > pg_catalog.now() + pg_catalog.make_interval(secs => $2) and not kit_stay_signed_in limit $3))`;
// Absorbs a clock difference between the server, which writes expiresAt, and the database.
const SHORTEN_MARGIN_SECONDS = 60;
// With the switch of "stay signed in" off no long session exists (spec stay-signed-in): also those nobody uses go.
const SESSIONS_WITHOUT_LONG: Target = {
  ...EXPIRED.session,
  where: `${EXPIRED.session.where} or kit_stay_signed_in`,
};

// One batch in its own transaction on the pool of Better Auth (auth_service), under the lock of core.purge_auth: held
// by another instance → null (skip until the next round).
// before: runs in the same transaction, after the lock and before the delete.
async function purgeBatch(
  pool: Pool,
  target: Target,
  before?: (client: PoolClient) => Promise<unknown>,
): Promise<number | null> {
  const client = await pool.connect();
  let destroy = false;
  try {
    await client.query('begin');
    const { rows } = await client.query<{ locked: boolean }>(
      'select pg_catalog.pg_try_advisory_xact_lock($1, $2) as locked',
      [JOB_LOCK_NAMESPACE, CORE_JOB_KEYS.purgeAuth],
    );
    if (rows[0]?.locked !== true) {
      await client.query('rollback');
      return null;
    }
    await before?.(client);
    const result = await client.query(
      `delete from ${target.table} where ctid = any (array(select ctid from ${target.table} where ${target.where} limit $2))`,
      [target.seconds, MAX_PURGE_BATCH],
    );
    await client.query('commit');
    return result.rowCount ?? 0;
  } catch (error) {
    destroy = await client.query('rollback').then(
      () => false,
      () => true,
    );
    throw error;
  } finally {
    client.release(destroy);
  }
}

// Cleanup of better_auth (ADR 0050 point 3): sessions, verifications and rate-limit rows, per table in batches of
// MAX_PURGE_BATCH, at most MAX_PURGE_BATCHES_PER_ROUND per table. Only here: rows of better_auth belong to Better Auth
// and only src/core/api/auth touches them as auth_service (R-DB-13). signal: the process stops, no new batch.
export function createPurgeExpired(
  pool: Pool,
  idleSeconds: number = SESSION_IDLE_SECONDS,
  staySignedIn = false,
): (signal?: AbortSignal) => Promise<PurgeReport> {
  const sessions = staySignedIn ? EXPIRED.session : SESSIONS_WITHOUT_LONG;
  const shorten = (client: PoolClient) =>
    client.query(SHORTEN, [idleSeconds, idleSeconds + SHORTEN_MARGIN_SECONDS, MAX_PURGE_BATCH]);
  const purge = async (target: Target, signal: AbortSignal | undefined, before?: typeof shorten) =>
    (await drainBatches(() => purgeBatch(pool, target, before), signal === undefined ? {} : { signal })).deleted;
  return async (signal) => ({
    session: await purge(sessions, signal, shorten),
    verification: await purge(EXPIRED.verification, signal),
    rateLimit: await purge(EXPIRED.rateLimit, signal),
  });
}

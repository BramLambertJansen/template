import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import type { UserId } from '../../shared/ids.ts';

// Types only (no pool, no connection): route code and createApp type with these without loading index.ts.

// Drizzle over the connection of one transaction (ADR 0042); the handler never sees the pool. Tables and views for
// queries on `tx` (generated with `pnpm db:generate`): those core uses in `./schema.ts`, the others in
// `src/api/db/schema.ts` in the app, which re-exports the first. Core does not import the app schema.
export type Tx = NodePgDatabase;

export type SessionStrength = 'password' | 'mfa';

// userId is a branded UserId (framework §4, ADR 0042): the same brand as the columns in the Drizzle schema.
export interface Actor {
  readonly userId: UserId;
  readonly sessionStrength: SessionStrength;
}

// Rate limit (spec rate-limit): one count per request in an own short transaction before the route's, so a
// read-only GET counts too and a route that fails and rolls back still counts. The key is bucket + the actor, never
// chosen by the caller. Above max: AppError RATE_LIMITED with retryAfter in seconds.
export interface RateLimit {
  readonly bucket: string;
  readonly windowSeconds: number;
  readonly max: number;
}

export type TransactionOutcome = 'committed' | 'rolledBack' | 'unknown';

export interface WithUserOptions {
  // The server-generated requestId (ADR 0051): goes into the transaction as `app.request_id`, for the audit rows.
  readonly requestId: string;
  // GET routes: the transaction is read only (framework §6).
  readonly readOnly?: boolean;
  readonly rateLimit?: RateLimit;
  // After releasing the connection; only a confirmed rollback allows destructive compensation.
  readonly onTransactionOutcome?: (outcome: TransactionOutcome) => void;
}

// What withUser already knows inside the transaction: the role from user_roles (framework §6: per request from the
// database), or null. A name from app.roles; whether the app's registry knows it, can() decides (spec rollenregister).
export interface ActorRole {
  readonly role: string | null;
}

export type WithUser = <T>(
  actor: Actor,
  work: (tx: Tx, actorRole: ActorRole) => Promise<T>,
  options: WithUserOptions,
) => Promise<T>;

// Background jobs (ADR 0050 point 1–2): a job has a name (for the log) and a fixed number, the second key of the
// advisory lock. Skipping (lock taken, try variant) is visible as { ran: false }, not as an exception.
export interface JobRef {
  readonly name: string;
  readonly key: number;
}

export interface WithJobOptions {
  // Wait for the lock (pg_advisory_xact_lock) instead of skipping; bounded by the statement_timeout of app_jobs.
  readonly wait?: boolean;
}

export type JobResult<T> = { readonly ran: false } | { readonly ran: true; readonly value: T };

export type WithJob = <T>(job: JobRef, work: (tx: Tx) => Promise<T>, options?: WithJobOptions) => Promise<JobResult<T>>;

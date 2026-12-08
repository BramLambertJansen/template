import type pg from 'pg';
import { z } from 'zod';
import type { Actor, SessionStrength } from '../../src/core/api/db/types.ts';
import { UserId } from '../../src/core/shared/ids.ts';
import { addAccount, uniqueId } from '../auth/role-register-harness.ts';

// Helpers for the integration tests of the mail outbox (spec mail-outbox, part A: test/jobs/mail-enqueue.int.test.ts and
// test/jobs/mail-claim.int.test.ts). Real database (`pnpm test:db`, ADR 0044): rows and accounts are committed by
// app_migrator (the owner; for app.mail_outbox via the policies of app_definer, of which it is a member) and cleaned up
// afterwards by deleting the accounts, because the outbox rows go with them (cascade) and a delete policy on recent rows
// does not exist.

// The fixed, countable admin of the role tests: as long as it exists, a test admin can go without LAST_ADMIN.
const KEEPER = 'roles-keeper';

// The first key of the advisory lock in app.enqueue_mail: 'mail' as ASCII (spec mail-outbox, step 4).
export const MAIL_LOCK_NAMESPACE = 0x6d_61_69_6c;

export async function ensureKeeper(pool: pg.Pool): Promise<void> {
  await addAccount(pool, KEEPER, { role: 'admin' });
}

export function actorOf(userId: string, sessionStrength: SessionStrength): Actor {
  return { userId: UserId.parse(userId), sessionStrength };
}

// An account (by default without a password, so invited) with the prefix, and an admin with an MFA session.
export async function seedAccount(
  pool: pg.Pool,
  prefix: string,
  options: { readonly role?: string; readonly credential?: boolean } = {},
): Promise<string> {
  const id = uniqueId(prefix);
  await addAccount(pool, id, {
    credential: options.credential ?? false,
    ...(options.role === undefined ? {} : { role: options.role }),
  });
  return id;
}

export async function seedAdmin(pool: pg.Pool, prefix: string): Promise<Actor> {
  const id = await seedAccount(pool, prefix, { role: 'admin', credential: true });
  return actorOf(id, 'mfa');
}

// Removes all accounts with the prefix; the outbox rows go with them.
export async function cleanupAccounts(pool: pg.Pool, prefix: string): Promise<void> {
  await pool.query(`delete from better_auth."user" where id like $1`, [`${prefix}-%`]);
}

const outboxRow = z.object({
  id: z.string(),
  kind: z.string(),
  user_id: z.string(),
  recipient: z.string().nullable(),
  attempts: z.number(),
  last_error: z.string().nullable(),
  sent_at: z.date().nullable(),
  failed_at: z.date().nullable(),
  // Seconds until send_after and until locked_until by the database clock (negative: past).
  send_in: z.number(),
  lease_in: z.number().nullable(),
});
export type OutboxRow = z.infer<typeof outboxRow>;

export async function outboxRows(pool: pg.Pool, userId: string): Promise<OutboxRow[]> {
  const { rows } = await pool.query(
    `select id::text as id, kind, user_id, recipient, attempts, last_error, sent_at, failed_at,
            extract(epoch from (send_after - now()))::float8 as send_in,
            extract(epoch from (locked_until - now()))::float8 as lease_in
     from app.mail_outbox where user_id = $1 order by id`,
    [userId],
  );
  return rows.map((row: unknown) => outboxRow.parse(row));
}

// The row as text, to compare "stayed exactly the same".
export async function outboxSnapshot(pool: pg.Pool, id: string): Promise<string | undefined> {
  const { rows } = await pool.query('select to_jsonb(m)::text as snapshot from app.mail_outbox m where m.id = $1', [
    id,
  ]);
  return z.array(z.object({ snapshot: z.string() })).parse(rows)[0]?.snapshot;
}

export interface SeedRow {
  readonly kind?: string;
  readonly recipient?: string | null;
  readonly attempts?: number;
  // Seconds from now (negative: past).
  readonly sendAfterIn?: number;
  readonly lockedUntilIn?: number | null;
}

// Inserts a row as owner; returns the id.
export async function seedRow(pool: pg.Pool, userId: string, row: SeedRow = {}): Promise<string> {
  const recipient = row.recipient ?? null;
  const { rows } = await pool.query(
    `insert into app.mail_outbox (kind, user_id, recipient, attempts, send_after, locked_until)
     values ($1, $2, $3, $4, now() + make_interval(secs => $5::float8),
             case when $6::float8 is null then null else now() + make_interval(secs => $6::float8) end)
     returning id::text as id`,
    [
      row.kind ?? (recipient === null ? 'core.invitation' : 'app.note'),
      userId,
      recipient,
      row.attempts ?? 0,
      row.sendAfterIn ?? 0,
      row.lockedUntilIn ?? null,
    ],
  );
  const id = z.array(z.object({ id: z.string() })).parse(rows)[0]?.id;
  if (id === undefined) throw new Error('seedRow: geen id teruggekregen');
  return id;
}

// Lets a lease expire or run: locked_until at now + seconds (negative: past), null removes it.
export async function setLease(pool: pg.Pool, id: string, secondsFromNow: number | null): Promise<void> {
  await pool.query(
    `update app.mail_outbox set locked_until = case when $2::float8 is null then null else now() + make_interval(secs => $2::float8) end
     where id = $1`,
    [id, secondsFromNow],
  );
}

export async function setSendAfter(pool: pg.Pool, id: string, secondsFromNow: number): Promise<void> {
  await pool.query('update app.mail_outbox set send_after = now() + make_interval(secs => $2::float8) where id = $1', [
    id,
    secondsFromNow,
  ]);
}

export async function setAttempts(pool: pg.Pool, id: string, attempts: number): Promise<void> {
  await pool.query('update app.mail_outbox set attempts = $2 where id = $1', [id, attempts]);
}

// The SQLSTATE or the AppError code of an error, also when drizzle or withUser wraps it (`cause`).
export function errorCode(error: unknown): string | undefined {
  const direct = z.object({ code: z.string() }).safeParse(error);
  if (direct.success) return direct.data.code;
  const wrapped = z.object({ cause: z.unknown() }).safeParse(error);
  return wrapped.success ? errorCode(wrapped.data.cause) : undefined;
}

// The error of a promise, or undefined if it succeeded: that way a test fails on the assertion and not on a thrown error.
export async function rejection(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => undefined,
    (error: unknown) => error,
  );
}

// The only row of a list, or undefined (the test checks the length itself).
export function only<T>(rows: readonly T[]): T | undefined {
  return rows.length === 1 ? rows[0] : undefined;
}

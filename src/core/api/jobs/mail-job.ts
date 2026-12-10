import { sql } from 'drizzle-orm';
import { z } from 'zod';
import {
  MAIL_BACKOFF_SECONDS,
  MAIL_CLAIM_BATCH,
  MAIL_JOBS_INTERVAL_SECONDS,
  MAIL_LEASE_SECONDS,
  MAIL_MAX_ATTEMPTS,
} from '../../shared/limits.ts';
import { assert } from '../../shared/assert.ts';
import { AccountAlreadyActiveError, AccountNotFoundError } from '../auth/invitations.ts';
import { MailSendError } from '../auth/mail-outcome.ts';
import type { JobRef, Tx } from '../db/types.ts';
import { CORE_JOB_KEYS } from './lock.ts';
import type { JobDefinition, JobDeps } from './runner.ts';

// The worker of the mail outbox (spec mail-outbox, part B; ADR 0050 point 4). Per round at most MAIL_CLAIM_BATCH times:
// (1) claim one row with app.claim_mail through the try variant of withJob (another instance claims: skip the round),
// (2) send with sendCoreMail outside any transaction, (3) mark with the waiting variant ({ wait: true }) and the
// attempts from the claim (claim identity, OV-12). Expired lease or failed mark: the row goes again (at-least-once).

export interface MailToSend {
  readonly kind: string;
  readonly userId: string;
}
export type SendCoreMail = (mail: MailToSend) => Promise<void>;

// The fixed list of app.mail_outbox.last_error (OV-11); never text from the SMTP server.
type MailErrorCode = 'SMTP_ERROR' | 'ALREADY_ACTIVE' | 'NOT_FOUND' | 'INTERNAL_ERROR';

const MAIL_JOB: JobRef = { name: 'core.mail', key: CORE_JOB_KEYS.mail };

// pg returns bigint as text; attempts is the claim identity for the marking.
const claimedRow = z.object({ id: z.string(), kind: z.string(), user_id: z.string(), attempts: z.number().int() });
type ClaimedRow = z.infer<typeof claimedRow>;
const markResult = z.object({ ok: z.boolean() });

async function claimOne(tx: Tx): Promise<ClaimedRow | null> {
  const result = await tx.execute(
    sql`select id, kind, user_id, attempts from app.claim_mail(${1}, ${MAIL_LEASE_SECONDS}, ${MAIL_MAX_ATTEMPTS})`,
  );
  const [row] = result.rows;
  return row === undefined ? null : claimedRow.parse(row);
}

// Backoff after attempt attempts: index min(attempts, 4) - 1, never undefined.
export function mailBackoffSeconds(attempts: number): number {
  const index = Math.min(Math.max(attempts, 1), MAIL_BACKOFF_SECONDS.length) - 1;
  const seconds = MAIL_BACKOFF_SECONDS[index];
  assert(seconds !== undefined, 'MAIL_BACKOFF_SECONDS is empty');
  return seconds;
}

function errorCodeOf(error: unknown): MailErrorCode {
  if (error instanceof MailSendError) return 'SMTP_ERROR';
  if (error instanceof AccountNotFoundError) return 'NOT_FOUND';
  if (error instanceof AccountAlreadyActiveError) return 'ALREADY_ACTIVE';
  return 'INTERNAL_ERROR';
}

// null: sent; otherwise the error code. The error itself (address, SMTP text) goes nowhere.
async function deliver(send: SendCoreMail, row: ClaimedRow): Promise<MailErrorCode | null> {
  try {
    await send({ kind: row.kind, userId: row.user_id });
    return null;
  } catch (error) {
    return errorCodeOf(error);
  }
}

async function mark(tx: Tx, row: ClaimedRow, code: MailErrorCode | null): Promise<boolean> {
  const query =
    code === null
      ? sql`select app.mark_mail_sent(${row.id}, ${row.attempts}) as ok`
      : sql`select app.mark_mail_failed(${row.id}, ${row.attempts}, ${code}, ${MAIL_MAX_ATTEMPTS}, ${mailBackoffSeconds(row.attempts)}) as ok`;
  const result = await tx.execute(query);
  return markResult.parse(result.rows[0]).ok;
}

// One line through the log of the runner: only job, outcome and error code, never address, link or error.
function outcomeLine(outcome: 'lease_lost' | 'mail_failed', code?: MailErrorCode): Readonly<Record<string, unknown>> {
  return {
    time: new Date().toISOString(),
    job: MAIL_JOB.name,
    outcome,
    ...(code === undefined ? {} : { error: code }),
  };
}

// One claim–send–mark step; false if there was nothing (left) to claim or the claim was skipped.
async function handleOne(deps: JobDeps, send: SendCoreMail): Promise<boolean> {
  const { withJob, log } = deps;
  const claimed = await withJob(MAIL_JOB, claimOne);
  if (!claimed.ran || claimed.value === null) return false;
  const row = claimed.value;
  const code = await deliver(send, row);
  if (code !== null) log(outcomeLine('mail_failed', code));
  const marked = await withJob(MAIL_JOB, (tx) => mark(tx, row, code), { wait: true });
  if (marked.ran && !marked.value) log(outcomeLine('lease_lost'));
  return true;
}

export function mailJob(send: SendCoreMail): JobDefinition {
  return {
    name: MAIL_JOB.name,
    key: MAIL_JOB.key,
    intervalSeconds: MAIL_JOBS_INTERVAL_SECONDS,
    run: async (deps: JobDeps) => {
      for (let claims = 0; claims < MAIL_CLAIM_BATCH && !deps.signal.aborted; claims += 1) {
        if (!(await handleOne(deps, send))) return;
      }
    },
  };
}

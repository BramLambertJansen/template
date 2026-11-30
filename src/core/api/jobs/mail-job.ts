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
import type { JobRef, Tx, WithJob } from '../db/types.ts';
import { CORE_JOB_KEYS } from './lock.ts';
import type { JobDefinition, JobDeps } from './runner.ts';

// De worker van de mail-outbox (spec mail-outbox, deel B; ADR 0050 punt 4). Per ronde hooguit MAIL_CLAIM_BATCH keer:
// (1) één rij claimen met app.claim_mail via de try-variant van withJob (een andere instantie claimt: ronde overslaan),
// (2) versturen met sendCoreMail buiten elke transactie, (3) markeren met de wachtende variant ({ wait: true }) en de attempts
// uit de claim (claim-identiteit, OV-12). Een verlopen lease of een mislukte markering: de rij gaat opnieuw (at-least-once).

export interface MailToSend {
  readonly kind: string;
  readonly userId: string;
}
export type SendCoreMail = (mail: MailToSend) => Promise<void>;

// De vaste lijst van app.mail_outbox.last_error (OV-11); nooit tekst van de SMTP-server.
type MailErrorCode = 'SMTP_ERROR' | 'ALREADY_ACTIVE' | 'NOT_FOUND' | 'INTERNAL_ERROR';

const MAIL_JOB: JobRef = { name: 'core.mail', key: CORE_JOB_KEYS.mail };

// pg geeft bigint als tekst; attempts is de claim-identiteit voor het markeren.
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

// Backoff na poging attempts: index min(attempts, 4) - 1, nooit undefined.
export function mailBackoffSeconds(attempts: number): number {
  const index = Math.min(Math.max(attempts, 1), MAIL_BACKOFF_SECONDS.length) - 1;
  const seconds = MAIL_BACKOFF_SECONDS[index];
  assert(seconds !== undefined, 'MAIL_BACKOFF_SECONDS is leeg');
  return seconds;
}

function errorCodeOf(error: unknown): MailErrorCode {
  if (error instanceof MailSendError) return 'SMTP_ERROR';
  if (error instanceof AccountNotFoundError) return 'NOT_FOUND';
  if (error instanceof AccountAlreadyActiveError) return 'ALREADY_ACTIVE';
  return 'INTERNAL_ERROR';
}

// null: verstuurd; anders de foutcode. De fout zelf (adres, SMTP-tekst) gaat nergens heen.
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

// Eén JSON-regel zoals de runner (src/core/api/jobs/runner.ts): alleen taak, uitkomst en foutcode, nooit adres, link of fout.
function logOutcome(outcome: 'lease_lost' | 'mail_failed', code?: MailErrorCode): void {
  console.log(
    JSON.stringify({
      time: new Date().toISOString(),
      job: MAIL_JOB.name,
      outcome,
      ...(code === undefined ? {} : { error: code }),
    }),
  );
}

// Eén claim–verzend–markeer-stap; false als er niets (meer) te claimen viel of de claim is overgeslagen.
async function handleOne(withJob: WithJob, send: SendCoreMail): Promise<boolean> {
  const claimed = await withJob(MAIL_JOB, claimOne);
  if (!claimed.ran || claimed.value === null) return false;
  const row = claimed.value;
  const code = await deliver(send, row);
  if (code !== null) logOutcome('mail_failed', code);
  const marked = await withJob(MAIL_JOB, (tx) => mark(tx, row, code), { wait: true });
  if (marked.ran && !marked.value) logOutcome('lease_lost');
  return true;
}

export function mailJob(send: SendCoreMail): JobDefinition {
  return {
    name: MAIL_JOB.name,
    key: MAIL_JOB.key,
    intervalSeconds: MAIL_JOBS_INTERVAL_SECONDS,
    run: async ({ withJob, signal }: JobDeps) => {
      for (let claims = 0; claims < MAIL_CLAIM_BATCH && !signal.aborted; claims += 1) {
        if (!(await handleOne(withJob, send))) return;
      }
    },
  };
}

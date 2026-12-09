import pg from 'pg';
import type { Auth } from '../../src/core/api/auth/index.ts';
import { sendCoreMail } from '../../src/core/api/auth/index.ts';
import { createPool, createWithJob } from '../../src/core/api/db/testing.ts';
import type { WithJob } from '../../src/core/api/db/types.ts';
import { coreJobs, runJobsOnce, type JobLog } from '../../src/core/api/jobs/index.ts';
import { required, sleep } from './harness.ts';

// The worker of the mail outbox in a test (spec mail-outbox, part B): `core.mail` from coreJobs, one round via runJobsOnce, as
// app_jobs on the real database (`pnpm test:db`, ADR 0044). The purge tasks do not take part here: only core.mail runs.
// A route in an integration test puts a row in the outbox; whoever then expects a mail first runs a round (spec,
// "Also affects": runJobsOnce() or sendCoreMail), instead of waiting for the interval of 5 s.

export interface MailMessage {
  readonly kind: string;
  readonly userId: string;
}
export type SendCoreMail = (mail: MailMessage) => Promise<void>;

let jobsPool: pg.Pool | undefined;
let migratorPool: pg.Pool | undefined;

function sharedWithJob(): WithJob {
  jobsPool ??= createPool(required('JOBS_DATABASE_URL'), { applicationName: 'mail-worker-test', max: 4 });
  return createWithJob(jobsPool);
}

function sharedMigrator(): pg.Pool {
  migratorPool ??= new pg.Pool({ connectionString: required('MIGRATOR_DATABASE_URL'), max: 2 });
  return migratorPool;
}

export interface RoundOptions {
  // A custom send function that overrides the source.
  readonly send?: SendCoreMail;
  // Where the task logs its outcome and an error; discarded by default.
  readonly log?: JobLog;
  // A custom withJob (two runners with their own pool); by default the shared pool.
  readonly withJob?: WithJob;
}

// One round of core.mail (the task claims per row, up to MAIL_CLAIM_BATCH rows). Another runner that is just claiming makes
// this round skip (try-lock): use deliverQueued when the row must surely be sent.
// `source` is the auth of the real sending (sendCoreMail) or a custom send function (fake mailer).
export type MailSource = Auth | SendCoreMail;

function senderOf(source: MailSource, options: RoundOptions): SendCoreMail {
  if (options.send !== undefined) return options.send;
  return typeof source === 'function' ? source : (mail) => sendCoreMail(source, mail);
}

export async function runMailRound(source: MailSource, options: RoundOptions = {}): Promise<void> {
  const send = senderOf(source, options);
  const core = coreJobs({
    purgeExpired: () => Promise.resolve({}),
    purgeAppTables: () => Promise.resolve({}),
    sendCoreMail: send,
  }).filter((job) => job.name === 'core.mail');
  await runJobsOnce({
    core,
    app: [],
    withJob: options.withJob ?? sharedWithJob(),
    log: options.log ?? (() => undefined),
  });
}

// The number of rows of this user that could have been sent now (not sent, not failed, send_after reached, no
// valid lease).
export async function dueRows(userId: string): Promise<number> {
  const { rows } = await sharedMigrator().query<{ n: number }>(
    `select count(*)::int as n from app.mail_outbox
     where user_id = $1 and sent_at is null and failed_at is null and send_after <= now()
       and (locked_until is null or locked_until <= now())`,
    [userId],
  );
  return rows[0]?.n ?? 0;
}

// Runs rounds until nothing is left ready for this user. Each round can be skipped because of another runner (other test
// files, the same database); hence repeat, bounded.
export async function deliverQueued(source: MailSource, userId: string, options: RoundOptions = {}): Promise<void> {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    await runMailRound(source, options);
    if ((await dueRows(userId)) === 0) return;
    await sleep(100);
  }
  throw new Error(`deliverQueued: er staat nog een mail klaar voor ${userId}`);
}

export async function closeMailWorkerHarness(): Promise<void> {
  await Promise.all([jobsPool?.end(), migratorPool?.end()]);
  jobsPool = undefined;
  migratorPool = undefined;
}

// Sidelines rows that other test files left behind (invitations via a route without a round having run), so that
// the fake mailer of a race test sees only the rows of the test. The owner may update the columns (grants of part A).
export async function quiesceOutbox(): Promise<void> {
  await sharedMigrator().query(
    `update app.mail_outbox set failed_at = now(), recipient = null, last_error = 'INTERNAL_ERROR', locked_until = null
     where sent_at is null and failed_at is null`,
  );
}

// A JobsConfig with only core.mail, for tests that want to run startJobs themselves (two runners at once).
export function mailOnlyJobs(send: SendCoreMail) {
  return coreJobs({
    purgeExpired: () => Promise.resolve({}),
    purgeAppTables: () => Promise.resolve({}),
    sendCoreMail: send,
  }).filter((job) => job.name === 'core.mail');
}

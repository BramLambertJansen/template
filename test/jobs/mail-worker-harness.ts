import pg from 'pg';
import type { Auth } from '../../src/core/api/auth/index.ts';
import { sendCoreMail } from '../../src/core/api/auth/index.ts';
import { createPool, createWithJob } from '../../src/core/api/db/testing.ts';
import type { WithJob } from '../../src/core/api/db/types.ts';
import { coreJobs, runJobsOnce, type JobLog } from '../../src/core/api/jobs/index.ts';
import { required, sleep } from './harness.ts';

// De worker van de mail-outbox in een test (spec mail-outbox, deel B): `core.mail` uit coreJobs, één ronde via runJobsOnce, als
// app_jobs op de echte database (`pnpm test:db`, ADR 0044). De purge-taken doen hier niet mee: alleen core.mail draait.
// Een route in een integratietest zet een rij in de outbox; wie daarna een mail verwacht, draait eerst een ronde (spec,
// "Raakt ook": runJobsOnce() of sendCoreMail), in plaats van op de interval van 5 s te wachten.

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
  // Een eigen verzendfunctie die de bron overschrijft.
  readonly send?: SendCoreMail;
  // Waar de taak zijn uitkomst en een fout logt; standaard weggegooid.
  readonly log?: JobLog;
  // Een eigen withJob (twee runners met eigen pool); standaard de gedeelde pool.
  readonly withJob?: WithJob;
}

// Eén ronde van core.mail (de taak claimt per rij, tot MAIL_CLAIM_BATCH rijen). Een andere runner die net claimt laat deze ronde
// overslaan (try-lock): gebruik deliverQueued als de rij zeker verstuurd moet zijn.
// `source` is de auth van de echte verzending (sendCoreMail) of een eigen verzendfunctie (nep-mailer).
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

// Het aantal rijen van deze gebruiker dat nu verstuurd had kunnen worden (niet verstuurd, niet mislukt, send_after bereikt, geen
// geldige lease).
export async function dueRows(userId: string): Promise<number> {
  const { rows } = await sharedMigrator().query<{ n: number }>(
    `select count(*)::int as n from app.mail_outbox
     where user_id = $1 and sent_at is null and failed_at is null and send_after <= now()
       and (locked_until is null or locked_until <= now())`,
    [userId],
  );
  return rows[0]?.n ?? 0;
}

// Rondes draaien tot er voor deze gebruiker niets meer klaarstaat. Elke ronde kan door een andere runner (andere testbestanden,
// dezelfde database) worden overgeslagen; daarom herhalen, begrensd.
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

// Rijen die andere testbestanden achterlieten (uitnodigingen via een route zonder dat een ronde draaide) buiten spel zetten, zodat
// de nep-mailer van een racetest alleen de rijen van de test ziet. De eigenaar mag de kolommen bijwerken (grants van deel A).
export async function quiesceOutbox(): Promise<void> {
  await sharedMigrator().query(
    `update app.mail_outbox set failed_at = now(), recipient = null, last_error = 'INTERNAL_ERROR', locked_until = null
     where sent_at is null and failed_at is null`,
  );
}

// Een JobsConfig met alleen core.mail, voor tests die startJobs zelf willen draaien (twee runners tegelijk).
export function mailOnlyJobs(send: SendCoreMail) {
  return coreJobs({
    purgeExpired: () => Promise.resolve({}),
    purgeAppTables: () => Promise.resolve({}),
    sendCoreMail: send,
  }).filter((job) => job.name === 'core.mail');
}

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { createPool, createWithJob } from '../../src/core/api/db/testing.ts';
import type { JobLog } from '../../src/core/api/jobs/index.ts';
import { MailSendError } from '../../src/core/api/auth/mail-outcome.ts';
import { MAIL_BACKOFF_SECONDS, MAIL_MAX_ATTEMPTS } from '../../src/core/shared/limits.ts';
import { migratorPool } from '../auth/role-register-harness.ts';
import { gate, required, sleep } from './harness.ts';
import {
  cleanupAccounts,
  ensureKeeper,
  only,
  outboxRows,
  seedAccount,
  seedRow,
  setLease,
  setSendAfter,
} from './mail-harness.ts';
import { closeMailWorkerHarness, quiesceOutbox, runMailRound, type MailMessage } from './mail-worker-harness.ts';

// Race met een verlopen lease en begrensde pogingen bij trage SMTP (spec mail-outbox, deel B: outbox/AC-37 en outbox/AC-46),
// tegen de echte database met twee runners (twee pools als app_jobs, `core.mail` uit coreJobs, `pnpm test:db`). Alleen de
// verzending is nagebootst, via CoreJobDeps.sendCoreMail: een nep-mailer met instelbare vertraging en uitkomst (de spec laat dat
// hier toe). De lease verloopt door `locked_until` in het verleden te zetten, zoals de spec voorschrijft; de taak zelf claimt
// met MAIL_LEASE_SECONDS. Andere rijen in de tabel (van een eerder bestand) worden vooraf buiten spel gezet; de nep-mailer
// laat de rijen van andere gebruikers verder met rust.
const PREFIX = 'mlr';
const migrator = migratorPool(4);
const poolA = createPool(required('JOBS_DATABASE_URL'), { applicationName: 'mail-race-a', max: 3 });
const poolB = createPool(required('JOBS_DATABASE_URL'), { applicationName: 'mail-race-b', max: 3 });
const withJobA = createWithJob(poolA);
const withJobB = createWithJob(poolB);

beforeAll(async () => {
  await ensureKeeper(migrator);
  await cleanupAccounts(migrator, PREFIX);
});
beforeEach(async () => {
  await quiesceOutbox();
});
afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupAccounts(migrator, PREFIX);
});
afterAll(async () => {
  await Promise.all([migrator.end(), poolA.end(), poolB.end(), closeMailWorkerHarness()]);
});

// De log van de taak: de runner geeft config.log als deps.log aan core.mail (spec mail-outbox, deel B).
let logged: string[] = [];
const log: JobLog = (line) => {
  logged.push(JSON.stringify(line));
};
beforeEach(() => {
  logged = [];
});

// Een nep-mailer per runner: tel de verzendingen van de testgebruiker en laat een gedrag per verzending kiezen.
interface FakeMailer {
  readonly send: (mail: MailMessage) => Promise<void>;
  readonly sent: () => number;
}
function fakeMailer(userId: string, behave: (nth: number) => Promise<void>): FakeMailer {
  let count = 0;
  return {
    send: async (mail) => {
      if (mail.userId !== userId) return;
      count += 1;
      await behave(count);
    },
    sent: () => count,
  };
}

async function newRow(): Promise<{ userId: string; id: string }> {
  const userId = await seedAccount(migrator, PREFIX);
  const id = await seedRow(migrator, userId);
  return { userId, id };
}

describe('twee runners en een verlopen lease (outbox/AC-37)', () => {
  test('outbox/AC-37: A is traag en faalt na het verlopen van de lease; B slaagde: de rij blijft sent (B), zonder last_error en zonder backoff; A logt lease_lost', async () => {
    const { userId, id } = await newRow();
    const release = gate();
    const aStarted = gate();
    const a = fakeMailer(userId, async () => {
      aStarted.open();
      await release.opened;
      throw new MailSendError();
    });
    const b = fakeMailer(userId, () => Promise.resolve());

    const roundA = runMailRound(a.send, { withJob: withJobA, log });
    await aStarted.opened;
    expect(only(await outboxRows(migrator, userId))?.attempts).toBe(1);
    await setLease(migrator, id, -1);
    await runMailRound(b.send, { withJob: withJobB, log });

    const afterB = only(await outboxRows(migrator, userId));
    expect(afterB?.sent_at).not.toBeNull();
    expect(afterB?.attempts).toBe(2);
    expect(logged.join('\n')).not.toContain('lease_lost');

    release.open();
    await roundA;

    const finalRow = only(await outboxRows(migrator, userId));
    expect(finalRow).toMatchObject({ attempts: 2, last_error: null, failed_at: null, recipient: null });
    expect(finalRow?.sent_at).not.toBeNull();
    // Geen backoff: send_after is niet vooruit gezet door de late fout van A.
    expect(finalRow?.send_in ?? 999).toBeLessThan(5);
    expect(a.sent()).toBe(1);
    expect(b.sent()).toBe(1);
    expect(logged.join('\n')).toContain('lease_lost');
  });

  test('outbox/AC-37: omgekeerd: B faalt, A slaagt laat: de uitkomst van B blijft staan (backoff op basis van attempts 2) en de rij wordt daarna opnieuw verstuurd', async () => {
    const { userId, id } = await newRow();
    const release = gate();
    const aStarted = gate();
    const a = fakeMailer(userId, async () => {
      aStarted.open();
      await release.opened;
    });
    const b = fakeMailer(userId, (nth) => (nth === 1 ? Promise.reject(new MailSendError()) : Promise.resolve()));

    const roundA = runMailRound(a.send, { withJob: withJobA, log });
    await aStarted.opened;
    await setLease(migrator, id, -1);
    await runMailRound(b.send, { withJob: withJobB, log });

    const afterB = only(await outboxRows(migrator, userId));
    expect(afterB).toMatchObject({ attempts: 2, last_error: 'SMTP_ERROR', sent_at: null, failed_at: null });
    // Backoff na poging 2: MAIL_BACKOFF_SECONDS[1].
    expect(afterB?.send_in ?? 0).toBeGreaterThan((MAIL_BACKOFF_SECONDS[1] ?? 0) - 30);
    expect(afterB?.send_in ?? 0).toBeLessThanOrEqual(MAIL_BACKOFF_SECONDS[1] ?? 0);

    release.open();
    await roundA;

    const afterA = only(await outboxRows(migrator, userId));
    expect(afterA).toMatchObject({ attempts: 2, last_error: 'SMTP_ERROR', sent_at: null, failed_at: null });
    expect(afterA?.send_in ?? 0).toBeGreaterThan((MAIL_BACKOFF_SECONDS[1] ?? 0) - 30);
    expect(logged.join('\n')).toContain('lease_lost');

    // De backoff is voorbij: een volgende ronde verstuurt de rij opnieuw.
    await setSendAfter(migrator, id, -1);
    await runMailRound(b.send, { withJob: withJobB, log });
    const resent = only(await outboxRows(migrator, userId));
    expect(resent?.sent_at).not.toBeNull();
    expect(resent?.attempts).toBe(3);
  });

  test('outbox/AC-37: twee runners tegelijk claimen één rij nooit tegelijk binnen een lease', async () => {
    const { userId } = await newRow();
    const a = fakeMailer(userId, () => sleep(150));
    const b = fakeMailer(userId, () => sleep(150));

    await Promise.all([
      runMailRound(a.send, { withJob: withJobA, log }),
      runMailRound(b.send, { withJob: withJobB, log }),
    ]);

    expect(a.sent() + b.sent()).toBe(1);
    expect(only(await outboxRows(migrator, userId))?.sent_at).not.toBeNull();
  });
});

describe('trage SMTP die wel accepteert (outbox/AC-46)', () => {
  // Elke verzending is trager dan de lease: de nep-mailer laat de lease tijdens de verzending verlopen, dus elke markering geeft false.
  function slowAccepting(userId: string, id: string): FakeMailer {
    return fakeMailer(userId, async () => {
      await sleep(20);
      await setLease(migrator, id, -1);
    });
  }

  test('outbox/AC-46: over alle rondes samen gaan er hooguit MAIL_MAX_ATTEMPTS verzendingen uit, daarna staat de rij op failed_at', async () => {
    const { userId, id } = await newRow();
    const mailer = slowAccepting(userId, id);

    for (let round = 0; round < MAIL_MAX_ATTEMPTS + 3; round += 1) {
      await runMailRound(mailer.send, { withJob: withJobA, log });
    }

    expect(mailer.sent()).toBeLessThanOrEqual(MAIL_MAX_ATTEMPTS);
    expect(mailer.sent()).toBe(MAIL_MAX_ATTEMPTS);
    const row = only(await outboxRows(migrator, userId));
    expect(row?.failed_at).not.toBeNull();
    expect(row).toMatchObject({
      sent_at: null,
      recipient: null,
      attempts: MAIL_MAX_ATTEMPTS,
      last_error: 'INTERNAL_ERROR',
    });
  });

  test('outbox/AC-46: na failed_at volgt er geen verzending meer, ook niet na nog drie rondes', async () => {
    const { userId, id } = await newRow();
    const mailer = slowAccepting(userId, id);
    for (let round = 0; round < MAIL_MAX_ATTEMPTS + 1; round += 1) {
      await runMailRound(mailer.send, { withJob: withJobA, log });
    }
    expect(only(await outboxRows(migrator, userId))?.failed_at).not.toBeNull();
    const sentBefore = mailer.sent();

    for (let round = 0; round < 3; round += 1) {
      await runMailRound(mailer.send, { withJob: withJobB, log });
    }

    expect(mailer.sent()).toBe(sentBefore);
    expect(only(await outboxRows(migrator, userId))?.failed_at).not.toBeNull();
  });

  test('outbox/AC-46: elke trage poging logt lease_lost en wijzigt de rij niet (geen last_error, geen backoff) tot de grens', async () => {
    const { userId, id } = await newRow();
    const mailer = slowAccepting(userId, id);

    await runMailRound(mailer.send, { withJob: withJobA, log });

    expect(logged.join('\n')).toContain('lease_lost');
    const row = only(await outboxRows(migrator, userId));
    expect(row?.sent_at).toBeNull();
  });
});

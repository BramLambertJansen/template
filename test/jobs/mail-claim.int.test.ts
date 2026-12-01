import { sql } from 'drizzle-orm';
import pg from 'pg';
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'vitest';
import { z } from 'zod';
import { createPool, createWithJob, createWithUser } from '../../src/core/api/db/testing.ts';
import type { JobRef } from '../../src/core/api/db/types.ts';
import { MAIL_MAX_ATTEMPTS } from '../../src/core/shared/limits.ts';
import { migratorPool } from '../auth/role-register-harness.ts';
import { required } from './harness.ts';
import {
  cleanupAccounts,
  ensureKeeper,
  errorCode,
  only,
  outboxRows,
  outboxSnapshot,
  rejection,
  seedAccount,
  seedAdmin,
  seedRow,
  setLease,
  setSendAfter,
} from './mail-harness.ts';

// app.claim_mail, app.mark_mail_sent en app.mark_mail_failed als app_jobs (spec mail-outbox, deel A: outbox/AC-8, outbox/AC-9,
// outbox/AC-10 en outbox/AC-45), tegen de echte database met meer dan één verbinding (`pnpm test:db`, ADR 0044). De rijen en
// accounts worden gecommit (de racetests hebben dat nodig) en na elke test opgeruimd: de outbox-rijen gaan mee met het account.
// Andere rijen in de tabel (van een eerder bestand) kunnen ook geclaimd worden; de asserts kijken daarom alleen naar de rijen
// van deze test (`mine`), behalve de racetests, die op de hele uitkomst controleren dat geen rij dubbel is geclaimd.
const PREFIX = 'mc';
const JOB: JobRef = { name: 'test.mail-claim', key: 4201 };
const migrator = migratorPool(6);
const jobsPool = createPool(required('JOBS_DATABASE_URL'), { applicationName: 'mail-claim-test', max: 5 });
const withJob = createWithJob(jobsPool);
const apiPool = createPool(required('DATABASE_URL'), { applicationName: 'mail-claim-test-api', max: 2 });
const withUser = createWithUser(apiPool);

beforeAll(async () => {
  await ensureKeeper(migrator);
  await cleanupAccounts(migrator, PREFIX);
});
afterEach(async () => {
  await cleanupAccounts(migrator, PREFIX);
});
afterAll(async () => {
  await Promise.all([migrator.end(), jobsPool.end(), apiPool.end()]);
});

const claimedRow = z.object({
  id: z.string(),
  kind: z.string(),
  user_id: z.string(),
  recipient: z.string().nullable(),
  attempts: z.number(),
});
type Claimed = z.infer<typeof claimedRow>;

const CLAIM_SQL = 'select id::text as id, kind, user_id, recipient, attempts from app.claim_mail($1, $2, $3)';

interface ClaimParams {
  readonly limit: number;
  readonly lease: number;
  readonly maxAttempts: number;
}

async function claimAs(job: JobRef, { limit, lease, maxAttempts }: ClaimParams): Promise<Claimed[]> {
  const result = await withJob(job, (tx) =>
    tx.execute(
      sql`select id::text as id, kind, user_id, recipient, attempts from app.claim_mail(${limit}, ${lease}, ${maxAttempts})`,
    ),
  );
  if (!result.ran) throw new Error('de lock van de testtaak is bezet');
  return result.value.rows.map((row) => claimedRow.parse(row));
}

const claim = (limit = 50, lease = 300, maxAttempts = 5): Promise<Claimed[]> =>
  claimAs(JOB, { limit, lease, maxAttempts });
const mine = (rows: readonly Claimed[]): Claimed[] => rows.filter((row) => row.user_id.startsWith(`${PREFIX}-`));

const okRow = z.object({ ok: z.boolean() });

// Markeren gaat zoals in de worker met de wachtende variant van withJob.
async function markSent(id: string, attempt: number): Promise<boolean> {
  const result = await withJob(
    JOB,
    (tx) => tx.execute(sql`select app.mark_mail_sent(${id}::bigint, ${attempt}::integer) as ok`),
    { wait: true },
  );
  if (!result.ran) throw new Error('de lock van de testtaak is bezet');
  return okRow.parse(result.value.rows[0]).ok;
}

interface FailedOutcome {
  readonly error: string;
  readonly maxAttempts: number;
  readonly backoffSeconds: number;
}

async function markFailed(
  claimed: { readonly id: string; readonly attempt: number },
  { error, maxAttempts, backoffSeconds }: FailedOutcome,
): Promise<boolean> {
  const { id, attempt } = claimed;
  const result = await withJob(
    JOB,
    (tx) =>
      tx.execute(
        sql`select app.mark_mail_failed(${id}::bigint, ${attempt}::integer, ${error}::text, ${maxAttempts}::integer, ${backoffSeconds}::integer) as ok`,
      ),
    { wait: true },
  );
  if (!result.ran) throw new Error('de lock van de testtaak is bezet');
  return okRow.parse(result.value.rows[0]).ok;
}

// Een rij voor een nieuw account, geclaimd: geeft het id en de attempts van de claim.
async function claimedRowFor(
  options: { readonly recipient?: string } = {},
): Promise<{ readonly target: string; readonly id: string; readonly attempt: number }> {
  const target = await seedAccount(migrator, PREFIX);
  const id = await seedRow(migrator, target, options.recipient === undefined ? {} : { recipient: options.recipient });
  const claimed = only(mine(await claim()).filter((row) => row.id === id));
  return { target, id, attempt: claimed?.attempts ?? -1 };
}

describe('app.claim_mail claimt (outbox/AC-8)', () => {
  test('outbox/AC-8: een claim zet attempts op 1 en locked_until op now + lease; de rij komt terug in de claim', async () => {
    const target = await seedAccount(migrator, PREFIX);
    const id = await seedRow(migrator, target);

    const claimed = mine(await claim(50, 300, 5));

    expect(claimed).toStrictEqual([{ id, kind: 'core.invitation', user_id: target, recipient: null, attempts: 1 }]);
    const row = only(await outboxRows(migrator, target));
    expect(row?.attempts).toBe(1);
    expect(row?.lease_in ?? 0).toBeGreaterThan(290);
    expect(row?.lease_in ?? 0).toBeLessThanOrEqual(300);
  });

  test('outbox/AC-8: een geclaimde rij wordt pas na locked_until opnieuw geclaimd, met attempts 2', async () => {
    const target = await seedAccount(migrator, PREFIX);
    const id = await seedRow(migrator, target);
    await claim();

    expect(mine(await claim())).toStrictEqual([]);

    await setLease(migrator, id, -1);
    const again = mine(await claim());
    expect(again.map((row) => [row.id, row.attempts])).toStrictEqual([[id, 2]]);
  });

  test('outbox/AC-8: een rij met send_after in de toekomst wordt niet geclaimd, wel zodra send_after is bereikt', async () => {
    const target = await seedAccount(migrator, PREFIX);
    const id = await seedRow(migrator, target, { sendAfterIn: 3600 });

    expect(mine(await claim())).toStrictEqual([]);

    await setSendAfter(migrator, id, -1);
    expect(mine(await claim()).map((row) => row.id)).toStrictEqual([id]);
  });

  test('outbox/AC-8: een verzonden of mislukte rij wordt niet geclaimd', async () => {
    const target = await seedAccount(migrator, PREFIX);
    const sent = await seedRow(migrator, target);
    const failed = await seedRow(migrator, target);
    await migrator.query('update app.mail_outbox set sent_at = now() where id = $1', [sent]);
    await migrator.query(`update app.mail_outbox set failed_at = now(), last_error = 'SMTP_ERROR' where id = $1`, [
      failed,
    ]);

    expect(mine(await claim())).toStrictEqual([]);
  });

  test('outbox/AC-8: met p_limit 1 claimt hij één rij, de oudste send_after eerst', async () => {
    const first = await seedAccount(migrator, PREFIX);
    const second = await seedAccount(migrator, PREFIX);
    const late = await seedRow(migrator, first, { sendAfterIn: -10 });
    const early = await seedRow(migrator, second, { sendAfterIn: -60 });
    // Andere rijen in de tabel kunnen voorgaan: claim één voor één tot beide rijen van deze test aan de beurt zijn geweest.
    const order: string[] = [];
    for (let round = 0; round < 200 && order.length < 2; round += 1) {
      const rows = await claim(1, 300, 5);
      if (rows.length === 0) break;
      order.push(...mine(rows).map((row) => row.id));
    }

    expect(order).toStrictEqual([early, late]);
  });

  test('outbox/AC-8: ongeldige parameters (p_limit 0, p_lease_seconds 0, p_max_attempts 0) falen met 22023', async () => {
    expect(errorCode(await rejection(claim(0, 300, 5)))).toBe('22023');
    expect(errorCode(await rejection(claim(1, 0, 5)))).toBe('22023');
    expect(errorCode(await rejection(claim(1, 300, 0)))).toBe('22023');
  });

  test('outbox/AC-8: twee gelijktijdige verbindingen claimen een rij nooit twee keer (de ene houdt zijn transactie open)', async () => {
    const targets = await Promise.all(Array.from({ length: 12 }, () => seedAccount(migrator, PREFIX)));
    const ids = await Promise.all(targets.map((target) => seedRow(migrator, target)));
    const holder = new pg.Client({ connectionString: required('JOBS_DATABASE_URL') });
    await holder.connect();
    try {
      await holder.query('begin');
      const heldRows = (await holder.query(CLAIM_SQL, [5, 300, 5])).rows.map((row: unknown) => claimedRow.parse(row));

      // De rijen van de houder zijn vergrendeld maar niet gecommit: de tweede verbinding moet ze overslaan, niet erop wachten.
      const otherRows = await claim(50, 300, 5);
      await holder.query('commit');

      const allIds = [...heldRows, ...otherRows].map((row) => row.id);
      expect(new Set(allIds).size).toBe(allIds.length);
      expect(heldRows.length).toBeGreaterThan(0);
      expect(
        mine([...heldRows, ...otherRows])
          .map((row) => row.id)
          .sort(),
      ).toStrictEqual([...ids].sort());
      for (const target of targets) expect(only(await outboxRows(migrator, target))?.attempts).toBe(1);
    } finally {
      await holder.end();
    }
  });

  test('outbox/AC-8: twee runners die om beurten één rij claimen krijgen elke rij precies één keer', async () => {
    const targets = await Promise.all(Array.from({ length: 10 }, () => seedAccount(migrator, PREFIX)));
    const ids = await Promise.all(targets.map((target) => seedRow(migrator, target)));
    const drain = async (key: number): Promise<Claimed[]> => {
      const claimed: Claimed[] = [];
      for (;;) {
        const rows = await claimAs({ name: 'test.mail-claim-race', key }, { limit: 1, lease: 300, maxAttempts: 5 });
        if (rows.length === 0) return claimed;
        claimed.push(...rows);
      }
    };

    const [one, two] = await Promise.all([drain(4202), drain(4203)]);

    const allIds = [...one, ...two].map((row) => row.id);
    expect(new Set(allIds).size).toBe(allIds.length);
    expect(
      mine([...one, ...two])
        .map((row) => row.id)
        .sort(),
    ).toStrictEqual([...ids].sort());
  });
});

describe('app.mark_mail_sent (outbox/AC-9)', () => {
  test('outbox/AC-9: zet sent_at en maakt recipient leeg; een tweede aanroep verandert niets meer', async () => {
    const { target, id, attempt } = await claimedRowFor({ recipient: 'ontvanger@mc.test' });
    expect(attempt).toBe(1);

    expect(await markSent(id, attempt)).toBe(true);

    const row = only(await outboxRows(migrator, target));
    expect(row).toMatchObject({ recipient: null, failed_at: null, last_error: null, lease_in: null, attempts: 1 });
    expect(row?.sent_at).toBeInstanceOf(Date);
    const snapshot = await outboxSnapshot(migrator, id);

    expect(await markSent(id, attempt)).toBe(false);

    expect(await outboxSnapshot(migrator, id)).toBe(snapshot);
  });

  test('outbox/AC-9: een onbekende rij geeft false zonder fout', async () => {
    expect(await markSent('-1', 1)).toBe(false);
  });
});

describe('app.mark_mail_failed (outbox/AC-10)', () => {
  test('outbox/AC-10: SMTP_ERROR onder p_max_attempts zet send_after vooruit met p_backoff_seconds en maakt de lease leeg', async () => {
    const { target, id, attempt } = await claimedRowFor();

    expect(await markFailed({ id, attempt }, { error: 'SMTP_ERROR', maxAttempts: 5, backoffSeconds: 90 })).toBe(true);

    const row = only(await outboxRows(migrator, target));
    expect(row).toMatchObject({
      last_error: 'SMTP_ERROR',
      failed_at: null,
      sent_at: null,
      lease_in: null,
      attempts: 1,
    });
    expect(row?.send_in ?? 0).toBeGreaterThan(80);
    expect(row?.send_in ?? 0).toBeLessThanOrEqual(90);
  });

  test('outbox/AC-10: op p_max_attempts zet hij failed_at en maakt recipient leeg', async () => {
    const { target, id, attempt } = await claimedRowFor({ recipient: 'ontvanger@mc.test' });

    expect(await markFailed({ id, attempt }, { error: 'SMTP_ERROR', maxAttempts: 1, backoffSeconds: 60 })).toBe(true);

    const row = only(await outboxRows(migrator, target));
    expect(row).toMatchObject({ last_error: 'SMTP_ERROR', recipient: null, sent_at: null });
    expect(row?.failed_at).toBeInstanceOf(Date);
  });

  test.each(['ALREADY_ACTIVE', 'NOT_FOUND'])(
    'outbox/AC-10: %s is definitief, ook onder p_max_attempts: failed_at gezet en recipient leeg',
    async (code) => {
      const { target, id, attempt } = await claimedRowFor({ recipient: 'ontvanger@mc.test' });

      expect(await markFailed({ id, attempt }, { error: code, maxAttempts: 5, backoffSeconds: 60 })).toBe(true);

      const row = only(await outboxRows(migrator, target));
      expect(row).toMatchObject({ last_error: code, recipient: null });
      expect(row?.failed_at).toBeInstanceOf(Date);
    },
  );

  test('outbox/AC-10: p_error buiten de lijst faalt met 23514, met een geldige én een verlopen claim, en laat de rij ongewijzigd', async () => {
    const { id, attempt } = await claimedRowFor();
    const snapshot = await outboxSnapshot(migrator, id);

    expect(
      errorCode(
        await rejection(
          markFailed({ id, attempt }, { error: 'SMTP: 550 <a@b.test> rejected', maxAttempts: 5, backoffSeconds: 60 }),
        ),
      ),
    ).toBe('23514');
    expect(await outboxSnapshot(migrator, id)).toBe(snapshot);

    await setLease(migrator, id, -1);
    const expired = await outboxSnapshot(migrator, id);
    expect(
      errorCode(
        await rejection(markFailed({ id, attempt }, { error: 'EXPLODED', maxAttempts: 5, backoffSeconds: 60 })),
      ),
    ).toBe('23514');
    expect(await outboxSnapshot(migrator, id)).toBe(expired);
  });

  test('outbox/AC-10: p_max_attempts 0 en p_backoff_seconds -1 falen met 22023, met en zonder geldige claim', async () => {
    const valid = await claimedRowFor();
    const expired = await claimedRowFor();
    await setLease(migrator, expired.id, -1);

    for (const { id, attempt } of [valid, expired]) {
      expect(
        errorCode(
          await rejection(markFailed({ id, attempt }, { error: 'SMTP_ERROR', maxAttempts: 0, backoffSeconds: 60 })),
        ),
      ).toBe('22023');
      expect(
        errorCode(
          await rejection(markFailed({ id, attempt }, { error: 'SMTP_ERROR', maxAttempts: 5, backoffSeconds: -1 })),
        ),
      ).toBe('22023');
    }
  });

  test('outbox/AC-10: een onbekende rij geeft false zonder fout', async () => {
    expect(
      await markFailed({ id: '-1', attempt: 1 }, { error: 'SMTP_ERROR', maxAttempts: 5, backoffSeconds: 60 }),
    ).toBe(false);
  });
});

describe('pogingen zijn begrensd (outbox/AC-45)', () => {
  test('outbox/AC-45: een rij met attempts 5 en een verlopen lease, of in backoff, wordt niet geclaimd maar failed met INTERNAL_ERROR', async () => {
    const [expiredTarget, backoffTarget, fourTarget] = await Promise.all([
      seedAccount(migrator, PREFIX),
      seedAccount(migrator, PREFIX),
      seedAccount(migrator, PREFIX),
    ]);
    await seedRow(migrator, expiredTarget, { attempts: 5, lockedUntilIn: -1, recipient: 'ontvanger@mc.test' });
    await seedRow(migrator, backoffTarget, { attempts: 5, sendAfterIn: 3600 });
    const four = await seedRow(migrator, fourTarget, { attempts: 4, lockedUntilIn: -1 });

    const claimed = mine(await claim(10, 300, 5));

    expect(claimed.map((row) => [row.id, row.attempts])).toStrictEqual([[four, 5]]);
    for (const target of [expiredTarget, backoffTarget]) {
      const row = only(await outboxRows(migrator, target));
      expect(row).toMatchObject({
        last_error: 'INTERNAL_ERROR',
        recipient: null,
        lease_in: null,
        attempts: 5,
        sent_at: null,
      });
      expect(row?.failed_at).toBeInstanceOf(Date);
    }
  });

  test('outbox/AC-45: een rij op de grens met een geldige lease (de poging loopt nog) blijft ongemoeid', async () => {
    const target = await seedAccount(migrator, PREFIX);
    await seedRow(migrator, target, { attempts: 5, lockedUntilIn: 300 });

    expect(mine(await claim(10, 300, 5))).toStrictEqual([]);

    expect(only(await outboxRows(migrator, target))).toMatchObject({ failed_at: null, last_error: null, attempts: 5 });
  });

  test('outbox/AC-45: een lagere p_max_attempts zet ook een rij met minder pogingen op failed, in plaats van hem te laten hangen', async () => {
    const target = await seedAccount(migrator, PREFIX);
    await seedRow(migrator, target, { attempts: 3, lockedUntilIn: -1 });

    expect(mine(await claim(10, 300, 3))).toStrictEqual([]);

    const row = only(await outboxRows(migrator, target));
    expect(row?.last_error).toBe('INTERNAL_ERROR');
    expect(row?.failed_at).toBeInstanceOf(Date);
  });

  test('outbox/AC-45: een uitgeputte rij toont failed in app.accounts.invitation (eerst queued)', async () => {
    const admin = await seedAdmin(migrator, PREFIX);
    const target = await seedAccount(migrator, PREFIX, { role: 'user' });
    await seedRow(migrator, target, { attempts: 5, lockedUntilIn: -1 });
    const invitation = async (): Promise<string | null | undefined> =>
      withUser(admin, async (tx) => {
        const result = await tx.execute(sql`select invitation from app.accounts where id = ${target}`);
        return z.object({ invitation: z.string().nullable() }).parse(result.rows[0]).invitation;
      });

    expect(await invitation()).toBe('queued');

    await claim(10, 300, 5);

    expect(await invitation()).toBe('failed');
  });

  test('outbox/AC-45: p_max_attempts 0 geeft 22023', async () => {
    expect(errorCode(await rejection(claim(10, 300, 0)))).toBe('22023');
  });
});

// De constante in stap 5 van app.enqueue_mail ('attempts < 5') is gelijk aan MAIL_MAX_ATTEMPTS, zoals MAX_PURGE_BATCH gelijk is
// aan de grens in app.purge_expired (test/jobs/purge.int.test.ts, jobs/AC-40): een rij met attempts net onder de grens telt als
// wachtend, een rij op de grens niet.
describe('MAIL_MAX_ATTEMPTS is gelijk aan de grens in app.enqueue_mail (outbox/AC-45)', () => {
  test('outbox/AC-45: MAIL_MAX_ATTEMPTS is 5', () => {
    expect(MAIL_MAX_ATTEMPTS).toBe(5);
  });

  test('outbox/AC-45: attempts MAIL_MAX_ATTEMPTS - 1 met een verlopen lease telt als wachtend (geen nieuwe rij), attempts MAIL_MAX_ATTEMPTS niet (nieuwe rij)', async () => {
    const admin = await seedAdmin(migrator, PREFIX);
    const below = await seedAccount(migrator, PREFIX);
    const atLimit = await seedAccount(migrator, PREFIX);
    await seedRow(migrator, below, { attempts: MAIL_MAX_ATTEMPTS - 1, lockedUntilIn: -1 });
    await seedRow(migrator, atLimit, { attempts: MAIL_MAX_ATTEMPTS, lockedUntilIn: -1 });

    for (const target of [below, atLimit]) {
      await withUser(admin, (tx) => tx.execute(sql`select app.enqueue_mail('core.invitation', ${target})`));
    }

    expect(await outboxRows(migrator, below)).toHaveLength(1);
    expect(await outboxRows(migrator, atLimit)).toHaveLength(2);
  });
});

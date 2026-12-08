import { sql } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'vitest';
import { createPool, createWithUser } from '../../src/core/api/db/testing.ts';
import type { Actor } from '../../src/core/api/db/types.ts';
import { migratorPool } from '../auth/role-register-harness.ts';
import { gate, required, sleep } from './harness.ts';
import {
  actorOf,
  cleanupAccounts,
  ensureKeeper,
  errorCode,
  MAIL_LOCK_NAMESPACE,
  only,
  outboxRows,
  rejection,
  seedAccount,
  seedAdmin,
  seedRow,
} from './mail-harness.ts';

// app.enqueue_mail by the API role (spec mail-outbox, part A: outbox/AC-4 through outbox/AC-7), against the real database with
// the real withUser and more than one connection (`pnpm test:db`, ADR 0044). The accounts and rows are committed (the race
// tests need that) and cleaned up after each test: the outbox rows go with the account (cascade).
const PREFIX = 'mq';
const migrator = migratorPool(6);
const apiPool = createPool(required('DATABASE_URL'), { applicationName: 'mail-enqueue-test', max: 6 });
const withUser = createWithUser(apiPool);

beforeAll(async () => {
  await ensureKeeper(migrator);
  await cleanupAccounts(migrator, PREFIX);
});
afterEach(async () => {
  await cleanupAccounts(migrator, PREFIX);
});
afterAll(async () => {
  await Promise.all([migrator.end(), apiPool.end()]);
});

function enqueue(actor: Actor, target: string, kind = 'core.invitation'): Promise<unknown> {
  return withUser(actor, (tx) => tx.execute(sql`select app.enqueue_mail(${kind}, ${target})`));
}

describe('app.enqueue_mail zet een rij (outbox/AC-4)', () => {
  test('outbox/AC-4: een admin met MFA zet één rij met recipient null, attempts 0 en send_after rond nu', async () => {
    const admin = await seedAdmin(migrator, PREFIX);
    const target = await seedAccount(migrator, PREFIX);

    await enqueue(admin, target);

    const rows = await outboxRows(migrator, target);
    expect(rows).toHaveLength(1);
    const row = only(rows);
    expect(row).toMatchObject({
      kind: 'core.invitation',
      user_id: target,
      recipient: null,
      attempts: 0,
      last_error: null,
      sent_at: null,
      failed_at: null,
      lease_in: null,
    });
    expect(Math.abs(row?.send_in ?? Number.POSITIVE_INFINITY)).toBeLessThan(10);
  });
});

describe('app.enqueue_mail weigert (outbox/AC-5)', () => {
  test('outbox/AC-5: een user, ook met een MFA-sessie, krijgt FORBIDDEN (42501) en er komt geen rij', async () => {
    const user = actorOf(await seedAccount(migrator, PREFIX, { role: 'user', credential: true }), 'mfa');
    const target = await seedAccount(migrator, PREFIX);

    expect(errorCode(await rejection(enqueue(user, target)))).toBe('FORBIDDEN');

    expect(await outboxRows(migrator, target)).toStrictEqual([]);
  });

  test('outbox/AC-5: een admin zonder MFA krijgt FORBIDDEN (42501) en er komt geen rij', async () => {
    const admin = await seedAdmin(migrator, PREFIX);
    const withoutMfa = actorOf(admin.userId, 'password');
    const target = await seedAccount(migrator, PREFIX);

    expect(errorCode(await rejection(enqueue(withoutMfa, target)))).toBe('FORBIDDEN');

    expect(await outboxRows(migrator, target)).toStrictEqual([]);
  });

  test('outbox/AC-5: de soort app.onbekend en een core-soort buiten de allowlist geven 22023', async () => {
    const admin = await seedAdmin(migrator, PREFIX);
    const target = await seedAccount(migrator, PREFIX);

    expect(errorCode(await rejection(enqueue(admin, target, 'app.onbekend')))).toBe('22023');
    expect(errorCode(await rejection(enqueue(admin, target, 'core.anders')))).toBe('22023');

    expect(await outboxRows(migrator, target)).toStrictEqual([]);
  });

  test('outbox/AC-5: een onbekende gebruiker geeft NOT_FOUND (23503)', async () => {
    const admin = await seedAdmin(migrator, PREFIX);

    expect(errorCode(await rejection(enqueue(admin, `${PREFIX}-bestaat-niet`)))).toBe('NOT_FOUND');
  });

  test('outbox/AC-5: een enqueue buiten een actor (zonder withUser, als app_migrator) heeft geen toegang: de actor ontbreekt (42501)', async () => {
    const target = await seedAccount(migrator, PREFIX);

    const error = await rejection(migrator.query('select app.enqueue_mail($1, $2)', ['core.invitation', target]));

    // Without an actor the function refuses (42501), or the role may not execute it (also 42501): in both cases no row.
    expect(errorCode(error)).toBe('42501');
    expect(await outboxRows(migrator, target)).toStrictEqual([]);
  });
});

describe('een enqueue draait mee terug (outbox/AC-6)', () => {
  test('outbox/AC-6: faalt de transactie na de enqueue, dan blijft er geen rij achter', async () => {
    const admin = await seedAdmin(migrator, PREFIX);
    const target = await seedAccount(migrator, PREFIX);

    const error = await rejection(
      withUser(admin, async (tx) => {
        await tx.execute(sql`select app.enqueue_mail('core.invitation', ${target})`);
        throw new Error('na de enqueue');
      }),
    );

    expect(error).toStrictEqual(new Error('na de enqueue'));
    expect(await outboxRows(migrator, target)).toStrictEqual([]);
  });

  test('outbox/AC-6: een databasefout na de enqueue (zoals een mislukte auditregel) laat ook geen rij achter', async () => {
    const admin = await seedAdmin(migrator, PREFIX);
    const target = await seedAccount(migrator, PREFIX);

    const error = await rejection(
      withUser(admin, async (tx) => {
        await tx.execute(sql`select app.enqueue_mail('core.invitation', ${target})`);
        await tx.execute(sql`select app.audit('core.verboden', 'account', ${target}, '{}'::jsonb)`);
      }),
    );

    expect(error).toBeDefined();
    expect(await outboxRows(migrator, target)).toStrictEqual([]);
  });
});

describe('dubbel (outbox/AC-7)', () => {
  test('outbox/AC-7: een tweede enqueue voor dezelfde gebruiker en soort terwijl de eerste rij wacht voegt geen rij toe', async () => {
    const admin = await seedAdmin(migrator, PREFIX);
    const target = await seedAccount(migrator, PREFIX);

    await enqueue(admin, target);
    await enqueue(admin, target);

    expect(await outboxRows(migrator, target)).toHaveLength(1);
  });

  test('outbox/AC-7: staat de rij in backoff, dan wordt send_after now en blijven attempts en het aantal rijen gelijk', async () => {
    const admin = await seedAdmin(migrator, PREFIX);
    const target = await seedAccount(migrator, PREFIX);
    const id = await seedRow(migrator, target, { attempts: 2, sendAfterIn: 3600 });

    await enqueue(admin, target);

    const row = only(await outboxRows(migrator, target));
    expect(row).toMatchObject({ id, attempts: 2, lease_in: null });
    expect(Math.abs(row?.send_in ?? Number.POSITIVE_INFINITY)).toBeLessThan(10);
  });

  test('outbox/AC-7: is de eerste rij geclaimd (locked_until in de toekomst), dan komt er een tweede rij; is de lease verstreken, dan niet', async () => {
    const admin = await seedAdmin(migrator, PREFIX);
    const claimed = await seedAccount(migrator, PREFIX);
    const expired = await seedAccount(migrator, PREFIX);
    await seedRow(migrator, claimed, { attempts: 1, lockedUntilIn: 300 });
    await seedRow(migrator, expired, { attempts: 1, lockedUntilIn: -1 });

    await enqueue(admin, claimed);
    await enqueue(admin, expired);

    expect(await outboxRows(migrator, claimed)).toHaveLength(2);
    expect(await outboxRows(migrator, expired)).toHaveLength(1);
  });

  test('outbox/AC-7: een verzonden of mislukte rij telt niet als wachtend', async () => {
    const admin = await seedAdmin(migrator, PREFIX);
    const target = await seedAccount(migrator, PREFIX);
    const sent = await seedRow(migrator, target);
    const failed = await seedRow(migrator, target);
    await migrator.query('update app.mail_outbox set sent_at = now() where id = $1', [sent]);
    await migrator.query(`update app.mail_outbox set failed_at = now(), last_error = 'SMTP_ERROR' where id = $1`, [
      failed,
    ]);

    await enqueue(admin, target);

    expect(await outboxRows(migrator, target)).toHaveLength(3);
  });

  test('outbox/AC-7: twee gelijktijdige enqueues (twee verbindingen) voor een gebruiker zonder rij geven één rij', async () => {
    const admin = await seedAdmin(migrator, PREFIX);
    const target = await seedAccount(migrator, PREFIX);

    await Promise.all([enqueue(admin, target), enqueue(admin, target), enqueue(admin, target)]);

    expect(await outboxRows(migrator, target)).toHaveLength(1);
  });

  test('outbox/AC-7: de tweede enqueue wacht op de eerste, ook als er nog geen rij is, en voegt daarna niets toe', async () => {
    const admin = await seedAdmin(migrator, PREFIX);
    const target = await seedAccount(migrator, PREFIX);
    const holding = gate();
    // The first transaction has done the enqueue and holds its lock (and its uncommitted row) a little longer.
    const first = withUser(admin, async (tx) => {
      await tx.execute(sql`select app.enqueue_mail('core.invitation', ${target})`);
      holding.open();
      await tx.execute(sql`select pg_sleep(0.6)`);
    });
    await holding.opened;

    const started = Date.now();
    await enqueue(admin, target);
    const waited = Date.now() - started;
    await first;

    expect(waited).toBeGreaterThanOrEqual(300);
    expect(await outboxRows(migrator, target)).toHaveLength(1);
  });

  test('outbox/AC-7: de lock is pg_advisory_xact_lock(0x6d61696c, hashtext(gebruiker)): een andere houder blokkeert de enqueue tot hij loslaat', async () => {
    const admin = await seedAdmin(migrator, PREFIX);
    const target = await seedAccount(migrator, PREFIX);
    const holder = await migrator.connect();
    try {
      await holder.query('begin');
      await holder.query('select pg_catalog.pg_advisory_xact_lock($1, pg_catalog.hashtext($2))', [
        MAIL_LOCK_NAMESPACE,
        target,
      ]);
      const pending = enqueue(admin, target);

      const whileHeld = await Promise.race([pending.then(() => 'klaar'), sleep(500).then(() => 'wacht')]);
      await holder.query('rollback');
      await pending;

      expect(whileHeld).toBe('wacht');
      expect(await outboxRows(migrator, target)).toHaveLength(1);
    } finally {
      holder.release(true);
    }
  });

  test('outbox/AC-7: de lock deelt zijn ruimte niet met de één-sleutelvorm hashtext(…) (zoals de laatste-admin-lock)', async () => {
    const admin = await seedAdmin(migrator, PREFIX);
    const target = await seedAccount(migrator, PREFIX);
    const holder = await migrator.connect();
    try {
      await holder.query('begin');
      await holder.query('select pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext($1))', [target]);

      const outcome = await Promise.race([enqueue(admin, target).then(() => 'klaar'), sleep(3000).then(() => 'wacht')]);

      expect(outcome).toBe('klaar');
    } finally {
      holder.release(true);
    }
  });
});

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

describe('app.enqueue_mail inserts a row (outbox/AC-4)', () => {
  test('outbox/AC-4: an admin with MFA inserts one row with recipient null, attempts 0 and send_after around now', async () => {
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

describe('app.enqueue_mail refuses (outbox/AC-5)', () => {
  test('outbox/AC-5: a user, even with an MFA session, gets FORBIDDEN (42501) and no row is added', async () => {
    const user = actorOf(await seedAccount(migrator, PREFIX, { role: 'user', credential: true }), 'mfa');
    const target = await seedAccount(migrator, PREFIX);

    expect(errorCode(await rejection(enqueue(user, target)))).toBe('FORBIDDEN');

    expect(await outboxRows(migrator, target)).toStrictEqual([]);
  });

  test('outbox/AC-5: an admin without MFA gets FORBIDDEN (42501) and no row is added', async () => {
    const admin = await seedAdmin(migrator, PREFIX);
    const withoutMfa = actorOf(admin.userId, 'password');
    const target = await seedAccount(migrator, PREFIX);

    expect(errorCode(await rejection(enqueue(withoutMfa, target)))).toBe('FORBIDDEN');

    expect(await outboxRows(migrator, target)).toStrictEqual([]);
  });

  test('outbox/AC-5: the kind app.unknown and a core kind outside the allowlist give 22023', async () => {
    const admin = await seedAdmin(migrator, PREFIX);
    const target = await seedAccount(migrator, PREFIX);

    expect(errorCode(await rejection(enqueue(admin, target, 'app.unknown')))).toBe('22023');
    expect(errorCode(await rejection(enqueue(admin, target, 'core.other')))).toBe('22023');

    expect(await outboxRows(migrator, target)).toStrictEqual([]);
  });

  test('outbox/AC-5: an unknown user gives NOT_FOUND (23503)', async () => {
    const admin = await seedAdmin(migrator, PREFIX);

    expect(errorCode(await rejection(enqueue(admin, `${PREFIX}-does-not-exist`)))).toBe('NOT_FOUND');
  });

  test('outbox/AC-5: an enqueue outside an actor (without withUser, as app_migrator) has no access: the actor is missing (42501)', async () => {
    const target = await seedAccount(migrator, PREFIX);

    const error = await rejection(migrator.query('select app.enqueue_mail($1, $2)', ['core.invitation', target]));

    // Without an actor the function refuses (42501), or the role may not execute it (also 42501): in both cases no row.
    expect(errorCode(error)).toBe('42501');
    expect(await outboxRows(migrator, target)).toStrictEqual([]);
  });
});

describe('an enqueue rolls back along (outbox/AC-6)', () => {
  test('outbox/AC-6: if the transaction fails after the enqueue, no row is left behind', async () => {
    const admin = await seedAdmin(migrator, PREFIX);
    const target = await seedAccount(migrator, PREFIX);

    const error = await rejection(
      withUser(admin, async (tx) => {
        await tx.execute(sql`select app.enqueue_mail('core.invitation', ${target})`);
        throw new Error('after the enqueue');
      }),
    );

    expect(error).toStrictEqual(new Error('after the enqueue'));
    expect(await outboxRows(migrator, target)).toStrictEqual([]);
  });

  test('outbox/AC-6: a database error after the enqueue (such as a failed audit row) also leaves no row behind', async () => {
    const admin = await seedAdmin(migrator, PREFIX);
    const target = await seedAccount(migrator, PREFIX);

    const error = await rejection(
      withUser(admin, async (tx) => {
        await tx.execute(sql`select app.enqueue_mail('core.invitation', ${target})`);
        await tx.execute(sql`select app.audit('core.forbidden', 'account', ${target}, '{}'::jsonb)`);
      }),
    );

    expect(error).toBeDefined();
    expect(await outboxRows(migrator, target)).toStrictEqual([]);
  });
});

describe('duplicate (outbox/AC-7)', () => {
  test('outbox/AC-7: a second enqueue for the same user and kind while the first row waits adds no row', async () => {
    const admin = await seedAdmin(migrator, PREFIX);
    const target = await seedAccount(migrator, PREFIX);

    await enqueue(admin, target);
    await enqueue(admin, target);

    expect(await outboxRows(migrator, target)).toHaveLength(1);
  });

  test('outbox/AC-7: if the row is in backoff, send_after becomes now and attempts and the number of rows stay the same', async () => {
    const admin = await seedAdmin(migrator, PREFIX);
    const target = await seedAccount(migrator, PREFIX);
    const id = await seedRow(migrator, target, { attempts: 2, sendAfterIn: 3600 });

    await enqueue(admin, target);

    const row = only(await outboxRows(migrator, target));
    expect(row).toMatchObject({ id, attempts: 2, lease_in: null });
    expect(Math.abs(row?.send_in ?? Number.POSITIVE_INFINITY)).toBeLessThan(10);
  });

  test('outbox/AC-7: if the first row is claimed (locked_until in the future), a second row is added; if the lease has expired, not', async () => {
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

  test('outbox/AC-7: a sent or failed row does not count as waiting', async () => {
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

  test('outbox/AC-7: two concurrent enqueues (two connections) for a user without a row give one row', async () => {
    const admin = await seedAdmin(migrator, PREFIX);
    const target = await seedAccount(migrator, PREFIX);

    await Promise.all([enqueue(admin, target), enqueue(admin, target), enqueue(admin, target)]);

    expect(await outboxRows(migrator, target)).toHaveLength(1);
  });

  test('outbox/AC-7: the second enqueue waits for the first, even when there is no row yet, and adds nothing after that', async () => {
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

  test('outbox/AC-7: the lock is pg_advisory_xact_lock(0x6d61696c, hashtext(user)): another holder blocks the enqueue until it lets go', async () => {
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

      const whileHeld = await Promise.race([pending.then(() => 'done'), sleep(500).then(() => 'waiting')]);
      await holder.query('rollback');
      await pending;

      expect(whileHeld).toBe('waiting');
      expect(await outboxRows(migrator, target)).toHaveLength(1);
    } finally {
      holder.release(true);
    }
  });

  test('outbox/AC-7: the lock does not share its space with the one-key form hashtext(…) (like the last-admin lock)', async () => {
    const admin = await seedAdmin(migrator, PREFIX);
    const target = await seedAccount(migrator, PREFIX);
    const holder = await migrator.connect();
    try {
      await holder.query('begin');
      await holder.query('select pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext($1))', [target]);

      const outcome = await Promise.race([
        enqueue(admin, target).then(() => 'done'),
        sleep(3000).then(() => 'waiting'),
      ]);

      expect(outcome).toBe('done');
    } finally {
      holder.release(true);
    }
  });
});

import { spawnSync } from 'node:child_process';
import { sql } from 'drizzle-orm';
import pg from 'pg';
import { afterAll, describe, expect, test } from 'vitest';
import { createPool, createWithUser } from '../../src/core/api/db/testing.ts';
import { latestMailTo, required, uniqueEmail } from './harness.ts';
import { mailsTo } from '../api/account-harness.ts';
import { UserId } from '../../src/core/shared/ids.ts';

// Last-admin rule (spec accounts/AC-9): two admins with MFA demote each other at the same time; exactly one succeeds.
const migrator = new pg.Pool({ connectionString: required('MIGRATOR_DATABASE_URL'), max: 2 });
const auth = new pg.Pool({ connectionString: required('AUTH_DATABASE_URL'), max: 2 });
const pool = createPool(required('DATABASE_URL'));
const withUser = createWithUser(pool);
afterAll(async () => {
  await Promise.all([migrator.end(), auth.end(), pool.end()]);
});

async function admin(id: string): Promise<void> {
  await auth.query('insert into "user" (id, name, email, "emailVerified") values ($1, $1, $2, true)', [
    id,
    `${id}@race.test`,
  ]);
  // Counted admin (ADR 0043 point 16): without a credential account an admin does not count for the last-admin rule.
  await auth.query(
    `insert into account (id, "accountId", "providerId", "userId", password, "createdAt", "updatedAt")
     values ($1, $2, 'credential', $2, 'hash', now(), now())`,
    [`${id}-credential`, id],
  );
  await migrator.query("select app.assign_role($1, 'admin')", [id]);
}

describe('laatste admin', () => {
  test('twee admins degraderen elkaar tegelijk: precies één slaagt en er blijft precies één admin', async () => {
    const [a, b] = [UserId.parse(`race-a-${String(Date.now())}`), UserId.parse(`race-b-${String(Date.now())}`)];
    await admin(a);
    await admin(b);
    // Precondition: a and b are the only admins. Other int tests commit admins too (dev-login: the seed admin), so
    // the test first sets those back to user instead of counting on a fresh database; an admin with MFA sees all roles.
    const others = await withUser({ userId: a, sessionStrength: 'mfa' }, async (tx) => {
      const { rows } = await tx.execute<{ user_id: string }>(
        sql`select user_id from public.user_roles where role = 'admin' and user_id not in (${a}, ${b})`,
      );
      return rows.map((row) => row.user_id);
    });
    await Promise.all(others.map((id) => migrator.query("select app.assign_role($1, 'user')", [id])));
    const admins = await withUser({ userId: a, sessionStrength: 'mfa' }, async (tx) => {
      const { rows } = await tx.execute<{ count: number }>(
        sql`select count(*)::integer as count from public.user_roles where role = 'admin'`,
      );
      return rows[0]?.count;
    });
    expect(admins).toBe(2);

    const demote = (actor: UserId, target: UserId) =>
      withUser({ userId: actor, sessionStrength: 'mfa' }, async (tx) => {
        await tx.execute(sql`select pg_sleep(0.05)`);
        await tx.execute(sql`select app.assign_role(${target}, 'user')`);
      });
    const results = await Promise.allSettled([demote(a, b), demote(b, a)]);

    const winner = results[0].status === 'fulfilled' ? a : b;
    const remaining = await withUser({ userId: winner, sessionStrength: 'mfa' }, async (tx) => {
      const { rows } = await tx.execute<{ user_id: string }>(
        sql`select user_id from public.user_roles where role = 'admin'`,
      );
      return rows.map((row) => row.user_id);
    });

    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    // Whoever comes second is already demoted (FORBIDDEN) or runs into the rule within the lock (LAST_ADMIN).
    const rejected = results.find((result): result is PromiseRejectedResult => result.status === 'rejected');
    const message: unknown = rejected?.reason instanceof Error ? rejected.reason.message : rejected?.reason;
    expect(['LAST_ADMIN', 'FORBIDDEN']).toContain(message);
    expect(remaining).toStrictEqual([winner]);
  });
});

describe('seed weigert buiten lokaal', () => {
  const run = (env: Record<string, string>) =>
    spawnSync(process.execPath, ['scripts/seed.mjs'], { env: { ...process.env, ...env }, encoding: 'utf8' });

  test('APP_ENV=test wordt geweigerd', () => {
    const result = run({ APP_ENV: 'test' });

    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain("seed weigert: APP_ENV is 'test'");
  });

  test('een niet-lokale database wordt geweigerd, ook met APP_ENV=local', () => {
    const result = run({ APP_ENV: 'local' });

    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain("seed weigert: database op 'test-db' is niet lokaal");
  });
});

async function roleOf(id: string | undefined): Promise<string | undefined> {
  return withUser({ userId: UserId.parse(id), sessionStrength: 'password' }, async (tx) => {
    const own = await tx.execute<{ role: string }>(sql`select role from public.user_roles`);
    return own.rows[0]?.role;
  });
}

describe('admin:create', () => {
  test('een nieuw adres wordt admin en krijgt een uitnodiging', async () => {
    const email = uniqueEmail('beheer');
    const result = spawnSync(
      process.execPath,
      ['scripts/admin-create.mjs', '--email', email, '--name', 'Nood Beheerder'],
      {
        env: process.env,
        encoding: 'utf8',
      },
    );
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toContain(`✓ ${email}: nieuw admin-account`);

    const mail = await latestMailTo(email);
    expect(mail.text).toContain('Hallo Nood Beheerder,');
    const { rows } = await auth.query<{ id: string }>('select id from "user" where email = $1', [email]);
    expect(await roleOf(rows[0]?.id)).toBe('admin');
  });

  // Review part B (finding F): the script sends the invitation directly with sendCoreMail; an SMTP error is exit code 1 with a
  // hint, and the account stays with the role admin.
  test('een onbereikbare SMTP_URL: exitcode 1, de melding noemt --reset-password, en het account bestaat met rol admin', async () => {
    const email = uniqueEmail('beheer-smtp');
    const result = spawnSync(
      process.execPath,
      ['scripts/admin-create.mjs', '--email', email, '--name', 'Nood Zonder Mail'],
      { env: { ...process.env, SMTP_URL: 'smtp://127.0.0.1:1' }, encoding: 'utf8' },
    );

    expect(result.status, result.stdout).toBe(1);
    expect(result.stderr).toContain('--reset-password');
    expect(result.stderr + result.stdout).not.toContain('ECONNREFUSED');
    expect(result.stderr + result.stdout).not.toContain('127.0.0.1');
    const { rows } = await auth.query<{ id: string }>('select id from "user" where email = $1', [email]);
    expect(rows).toHaveLength(1);
    expect(await roleOf(rows[0]?.id)).toBe('admin');
  });

  // Second review part B: --reset-password for an invited account sends via requestPasswordReset; Better Auth swallows an
  // SMTP error. The script must see that error (exit code 1, no "verstuurd") and must not show any SMTP text.
  const SMTP_DOWN = 'smtp://127.0.0.1:1';
  const adminCreate = (args: string[], smtpUrl?: string) =>
    spawnSync(process.execPath, ['scripts/admin-create.mjs', ...args], {
      env: smtpUrl === undefined ? process.env : { ...process.env, SMTP_URL: smtpUrl },
      encoding: 'utf8',
    });

  test('--reset-password voor een uitgenodigd account met een onbereikbare SMTP_URL: exitcode 1, geen "verstuurd", geen SMTP-tekst', async () => {
    const email = uniqueEmail('beheer-reset-down');
    adminCreate(['--email', email, '--name', 'Nood Reset'], SMTP_DOWN);

    const result = adminCreate(['--email', email, '--reset-password'], SMTP_DOWN);

    expect(result.status, result.stdout).toBe(1);
    expect(result.stdout).not.toContain('verstuurd');
    expect(result.stderr).not.toBe('');
    expect(result.stderr + result.stdout).not.toContain('ECONNREFUSED');
    expect(result.stderr + result.stdout).not.toContain('127.0.0.1');
    expect((await mailsTo(email)).length).toBe(0);
  });

  test('--reset-password voor een uitgenodigd account met een werkende SMTP: exitcode 0 en een uitnodigingsmail in Mailpit', async () => {
    const email = uniqueEmail('beheer-reset-up');
    adminCreate(['--email', email, '--name', 'Nood Reset'], SMTP_DOWN);

    const result = adminCreate(['--email', email, '--reset-password']);

    expect(result.status, result.stderr).toBe(0);
    const mail = await latestMailTo(email);
    expect(mail.text).toContain('Hallo Nood Reset,');
  });
});

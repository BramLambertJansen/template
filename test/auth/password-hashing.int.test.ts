import { verifyPassword } from 'better-auth/crypto';
import pg from 'pg';
import { afterAll, describe, expect, test } from 'vitest';
import { buildApp } from '../../src/api/app.ts';
import { createLoginPolicy } from '../../src/core/api/account/login-policy.ts';
import { roles } from '../../src/shared/roles.ts';
import { createInvitationMail } from '../../src/core/api/account/invitation-mail.ts';
import { createServices } from '../../src/api/services.ts';
import { authGateway, createAuth } from '../../src/core/api/auth/index.ts';
import type { TestPasswordHashing } from '../../src/core/api/auth/password-hashing.ts';
import { testPasswordHashing } from '../../src/core/api/auth/testing.ts';
import { createPool, createWithUser } from '../../src/core/api/db/testing.ts';
import { createSmtpMailer } from '../../src/core/api/mail/smtp.ts';
import { APP_ORIGIN, Browser, inviteAndSend, latestMailTo, required, tokenFrom, uniqueEmail } from './harness.ts';
import { accountMailTexts, accountPaths } from '../../src/shared/account.ts';
import { APP_NAME } from '../../src/shared/app.ts';

// Spec test-password-hashing, AC-1 to AC-3, against the real stack (`pnpm test:db`, R-TEST-01). Each app here builds its own
// createAuth, so the test does not depend on what test/auth/harness.ts passes: AC-1 without `passwordHashing` (the
// production path), AC-2 and AC-3 with `testPasswordHashing`.
const PASSWORD = 'ab-'.repeat(6);
const NEW_PASSWORD = 'cd-'.repeat(6);
const WRONG = 'xy-'.repeat(6);
const TEST_PREFIX = 'test-scrypt$';
const invitationMail = createInvitationMail({ appName: APP_NAME, texts: accountMailTexts });

const migrator = new pg.Pool({ connectionString: required('MIGRATOR_DATABASE_URL'), max: 1 });
const pools: pg.Pool[] = [migrator];
const closers: (() => Promise<unknown>)[] = [];

function appWith(passwordHashing?: TestPasswordHashing) {
  const sendMail = createSmtpMailer(required('SMTP_URL'), 'no-reply@template.test', { requireTls: false });
  const pool = createPool(required('DATABASE_URL'));
  const withUser = createWithUser(pool);
  const auth = createAuth({
    origin: APP_ORIGIN,
    secret: required('AUTH_SECRET'),
    databaseUrl: required('AUTH_DATABASE_URL'),
    clientIpHeader: required('CLIENT_IP_HEADER'),
    paths: accountPaths,
    sendInvitation: (invitation) => sendMail(invitationMail(invitation)),
    sendMail,
    loginRequiresMfa: createLoginPolicy(roles, withUser),
    ...(passwordHashing === undefined ? {} : { passwordHashing }),
  });
  closers.push(
    () => pool.end(),
    () => auth.closePool(),
  );
  const app = buildApp({
    appOrigin: APP_ORIGIN,
    auth: authGateway(auth),
    withUser,
    services: createServices(auth),
  });
  return { auth, app };
}

afterAll(async () => {
  await Promise.all([...pools.map((pool) => pool.end()), ...closers.map((close) => close())]);
});

type TestApp = ReturnType<typeof appWith>;

// Invite and set the password through reset-password, like an invited user.
async function activeAccount(t: TestApp, prefix: string): Promise<{ email: string; userId: string }> {
  const email = uniqueEmail(prefix);
  const { userId } = await inviteAndSend(t.auth, { name: 'Hash Test', email });
  const token = tokenFrom((await latestMailTo(email)).text);
  const reset = await new Browser(t.app).post('/api/auth/reset-password', { token, newPassword: PASSWORD });
  expect(reset.status).toBe(200);
  return { email, userId };
}

async function storedHash(userId: string): Promise<string> {
  const { rows } = await migrator.query<{ password: string }>(
    `select password from better_auth.account where "userId" = $1 and "providerId" = 'credential'`,
    [userId],
  );
  const hash = rows[0]?.password;
  if (hash === undefined) throw new Error('no credential account');
  return hash;
}

const signIn = (t: TestApp, email: string, password: string) =>
  new Browser(t.app).post('/api/auth/sign-in/email', { email, password });

async function expectUsualFailure(t: TestApp, email: string, password: string): Promise<void> {
  const failed = await signIn(t, email, password);
  const unknown = await signIn(t, uniqueEmail('does-not-exist'), password);
  expect(failed.status).toBe(401);
  expect(await failed.json()).toStrictEqual(await unknown.json());
}

describe('password hashing in the integration tests (test-password-hashing)', () => {
  test('test-password-hashing/AC-1: without passwordHashing the full flow works with the real Better Auth hash', async () => {
    const t = appWith();
    const { email, userId } = await activeAccount(t, 'hashing-default');

    const hash = await storedHash(userId);
    expect(hash.startsWith(TEST_PREFIX)).toBe(false);
    await expect(verifyPassword({ hash, password: PASSWORD })).resolves.toBe(true);
    expect((await signIn(t, email, PASSWORD)).status).toBe(200);
    await expectUsualFailure(t, email, WRONG);

    const browser = new Browser(t.app);
    expect((await browser.post('/api/auth/sign-in/email', { email, password: PASSWORD })).status).toBe(200);
    const change = await browser.post('/api/auth/change-password', {
      currentPassword: PASSWORD,
      newPassword: NEW_PASSWORD,
      // Required by the auth hook (framework §6): a password change always revokes the other sessions.
      revokeOtherSessions: true,
    });
    expect(change.status).toBe(200);
    expect((await signIn(t, email, NEW_PASSWORD)).status).toBe(200);
    await expectUsualFailure(t, email, PASSWORD);
    const changed = await storedHash(userId);
    expect(changed.startsWith(TEST_PREFIX)).toBe(false);
    await expect(verifyPassword({ hash: changed, password: NEW_PASSWORD })).resolves.toBe(true);
  });

  test('test-password-hashing/AC-2: with testPasswordHashing the stored hash starts with test-scrypt$ and sign-in works', async () => {
    const t = appWith(testPasswordHashing);
    const { email, userId } = await activeAccount(t, 'hashing-test');

    expect((await storedHash(userId)).startsWith(TEST_PREFIX)).toBe(true);
    expect((await signIn(t, email, PASSWORD)).status).toBe(200);
    await expectUsualFailure(t, email, WRONG);
  });

  test('test-password-hashing/AC-3: an account hashed with the default signs in through an app with testPasswordHashing', async () => {
    const production = appWith();
    const { email, userId } = await activeAccount(production, 'hashing-mixed');
    expect((await storedHash(userId)).startsWith(TEST_PREFIX)).toBe(false);
    const cheap = appWith(testPasswordHashing);

    expect((await signIn(cheap, email, PASSWORD)).status).toBe(200);
    await expectUsualFailure(cheap, email, WRONG);
  });
});

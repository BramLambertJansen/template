import { afterAll, afterEach, describe, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { createAccountTestApp, PASSWORD } from '../api/account-harness.ts';
import { ensureAccount } from '../../src/core/api/dev/ensure-account.ts';
import { Browser, createTestApp, freshTotp, required, uniqueEmail } from './harness.ts';

// The facts under docs/operations/auth-key-rotation.md: what a new AUTH_SECRET does to sessions, TOTP and recovery codes,
// with and without the versioned secrets of Better Auth (BETTER_AUTH_SECRETS). Real database, nothing mocked: an update of
// Better Auth that changes one of these facts makes this file red, and then the runbook changes too.
const NEW_SECRET = 'rotated-'.repeat(5);
const VERSIONED = `1:${NEW_SECRET}`;
const NEXT_SECRET = 'rotated-again-'.repeat(3);
const ENVELOPE = /^\$ba\$1\$/;

const t = createAccountTestApp();
const started: ReturnType<typeof createTestApp>[] = [];

// One instance of the app with its own secrets. Better Auth reads BETTER_AUTH_SECRETS once, while it starts.
async function startApp(env: Readonly<Record<string, string>>) {
  for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value);
  const instance = createTestApp();
  started.push(instance);
  await instance.auth.$context;
  vi.unstubAllEnvs();
  return instance.app;
}

afterEach(() => {
  vi.unstubAllEnvs();
});
afterAll(async () => {
  await Promise.all(started.flatMap(({ auth, pool }) => [auth.closePool(), pool.end()]));
  await t.close();
});

const enableBody = z.object({ totpURI: z.string(), backupCodes: z.array(z.string()) });

type App = typeof t.app;

async function signIn(app: App, email: string): Promise<Browser> {
  const browser = new Browser(app);
  const response = await browser.post('/api/auth/sign-in/email', { email, password: PASSWORD });
  expect(response.status).toBe(200);
  return browser;
}

// An account that set up TOTP on `app`; the browser holds an mfa session.
async function enrolled(app: App) {
  const email = uniqueEmail('rotation');
  const { userId } = await ensureAccount(t.auth, { email, name: 'Someone', password: PASSWORD });
  const browser = await signIn(app, email);
  const enable = await browser.post('/api/auth/two-factor/enable', { password: PASSWORD });
  const { totpURI, backupCodes } = enableBody.parse(await enable.json());
  const verify = await browser.post('/api/auth/two-factor/verify-totp', { code: freshTotp(totpURI) });
  expect(verify.status).toBe(200);
  return { email, userId, browser, totpURI, backupCodes };
}

async function hasSession(app: App, browser: Browser): Promise<boolean> {
  const moved = new Browser(app);
  for (const [name, value] of browser.cookies) moved.cookies.set(name, value);
  return (await (await moved.get('/api/auth/get-session')).json()) !== null;
}

async function stored(userId: string) {
  const { rows } = await t.authDb.query<{ secret: string; backupCodes: string }>(
    'select secret, "backupCodes" from "twoFactor" where "userId" = $1',
    [userId],
  );
  return rows[0];
}

const verifyTotp = (browser: Browser, totpURI: string) =>
  browser.post('/api/auth/two-factor/verify-totp', { code: freshTotp(totpURI) });

describe('a new AUTH_SECRET alone', () => {
  test('breaks TOTP and recovery codes of everyone who set them up before', async () => {
    const { email, totpURI, backupCodes } = await enrolled(t.app);
    const app = await startApp({ AUTH_SECRET: NEW_SECRET });

    const totp = await verifyTotp(await signIn(app, email), totpURI);
    const code = await (
      await signIn(app, email)
    ).post('/api/auth/two-factor/verify-backup-code', { code: backupCodes[0] });

    expect([totp.status, code.status]).toStrictEqual([500, 500]);
  });
});

describe('the new secret in BETTER_AUTH_SECRETS, the old one still in AUTH_SECRET', () => {
  test('ends every session: a cookie from before is refused', async () => {
    const { browser } = await enrolled(t.app);
    const app = await startApp({ BETTER_AUTH_SECRETS: VERSIONED });

    expect(await hasSession(t.app, browser)).toBe(true);
    expect(await hasSession(app, browser)).toBe(false);
  });

  test('keeps TOTP and recovery codes from before working', async () => {
    const { email, totpURI, backupCodes } = await enrolled(t.app);
    const app = await startApp({ BETTER_AUTH_SECRETS: VERSIONED });

    const totp = await verifyTotp(await signIn(app, email), totpURI);
    const code = await (
      await signIn(app, email)
    ).post('/api/auth/two-factor/verify-backup-code', { code: backupCodes[0] });

    expect([totp.status, code.status]).toStrictEqual([200, 200]);
  });

  test('re-encrypts only what is written again: a used recovery code rewrites the codes, a login leaves the TOTP secret', async () => {
    const { email, userId, totpURI, backupCodes } = await enrolled(t.app);
    const before = await stored(userId);
    const app = await startApp({ BETTER_AUTH_SECRETS: VERSIONED });

    await verifyTotp(await signIn(app, email), totpURI);
    expect(await stored(userId)).toStrictEqual(before);
    await (await signIn(app, email)).post('/api/auth/two-factor/verify-backup-code', { code: backupCodes[0] });

    const after = await stored(userId);
    expect(after?.secret).toBe(before?.secret);
    expect(after?.backupCodes).toMatch(ENVELOPE);
  });

  test('marks what is set up afterwards with the version; an instance without the variable cannot read that', async () => {
    const app = await startApp({ BETTER_AUTH_SECRETS: VERSIONED });
    const { email, userId, totpURI } = await enrolled(app);

    const row = await stored(userId);
    expect(row?.secret).toMatch(ENVELOPE);
    expect(row?.backupCodes).toMatch(ENVELOPE);

    expect((await verifyTotp(await signIn(t.app, email), totpURI)).status).toBe(500);
  });

  test('a next rotation puts the next version in front; without rows from before the first one, AUTH_SECRET may change too', async () => {
    const { email, totpURI, browser } = await enrolled(await startApp({ BETTER_AUTH_SECRETS: VERSIONED }));
    const next = { BETTER_AUTH_SECRETS: `2:${NEXT_SECRET},${VERSIONED}`, AUTH_SECRET: NEXT_SECRET };
    const app = await startApp(next);

    expect(await hasSession(app, browser)).toBe(false);
    expect((await verifyTotp(await signIn(app, email), totpURI)).status).toBe(200);
  });

  test('going back: the old secret as the newest version accepts old cookies and still reads what the new one wrote', async () => {
    const before = await enrolled(t.app);
    const during = await enrolled(await startApp({ BETTER_AUTH_SECRETS: VERSIONED }));
    const app = await startApp({ BETTER_AUTH_SECRETS: `2:${required('AUTH_SECRET')},${VERSIONED}` });

    expect(await hasSession(app, before.browser)).toBe(true);
    expect((await verifyTotp(await signIn(app, during.email), during.totpURI)).status).toBe(200);
  });
});

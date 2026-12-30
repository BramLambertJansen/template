import pg from 'pg';
import { afterAll, describe, expect, test } from 'vitest';
import {
  Browser,
  createTestApp,
  inviteAndSend,
  latestMailTo,
  required,
  freshTotp,
  tokenFrom,
  uniqueEmail,
} from '../auth/harness.ts';

// Spec accountbeheer-uitbreiding, accounts/AC-27: GET /api/me returns `twoFactor` (twoFactorEnabled of the session
// user), also for a user without an admin role. Against the real database, via `pnpm test:db`.
const PASSWORD = 'ab-'.repeat(6);
const { auth, app, pool } = createTestApp();
const migrator = new pg.Pool({ connectionString: required('MIGRATOR_DATABASE_URL'), max: 1 });
afterAll(async () => {
  await Promise.all([pool.end(), migrator.end()]);
});

async function signedIn(role: 'user' | 'admin'): Promise<Browser> {
  const email = uniqueEmail(role);
  const { userId } = await inviteAndSend(auth, { name: 'Someone', email });
  await migrator.query('select app.assign_role($1, $2)', [userId, role]);
  const token = tokenFrom((await latestMailTo(email)).text);
  const browser = new Browser(app);
  await browser.post('/api/auth/reset-password', { token, newPassword: PASSWORD });
  await browser.post('/api/auth/sign-in/email', { email, password: PASSWORD });
  return browser;
}

async function enableTotp(browser: Browser): Promise<void> {
  const enable = await browser.post('/api/auth/two-factor/enable', { password: PASSWORD });
  const payload: unknown = await enable.json();
  const totpURI =
    typeof payload === 'object' && payload !== null && 'totpURI' in payload && typeof payload.totpURI === 'string'
      ? payload.totpURI
      : '';
  const verify = await browser.post('/api/auth/two-factor/verify-totp', { code: freshTotp(totpURI) });
  expect(verify.status).toBe(200);
}

async function twoFactor(browser: Browser): Promise<unknown> {
  const response = await browser.get('/api/me');
  expect(response.status).toBe(200);
  const payload: unknown = await response.json();
  return typeof payload === 'object' && payload !== null && 'twoFactor' in payload ? payload.twoFactor : undefined;
}

describe('GET /api/me: twoFactor', () => {
  test('accounts/AC-27: a user without TOTP gets twoFactor false', async () => {
    expect(await twoFactor(await signedIn('user'))).toBe(false);
  });

  test('accounts/AC-27: a user with TOTP gets twoFactor true, also without an admin role', async () => {
    const browser = await signedIn('user');
    await enableTotp(browser);

    expect(await twoFactor(browser)).toBe(true);
  });

  test('accounts/AC-27: an admin with TOTP gets twoFactor true', async () => {
    const browser = await signedIn('admin');
    await enableTotp(browser);

    expect(await twoFactor(browser)).toBe(true);
  });
});

import { randomUUID } from 'node:crypto';
import { expect } from 'vitest';
import { z } from 'zod';
import { mailTexts } from '../../src/core/api/mail/texts.ts';
import { Browser, freshTotp } from '../auth/harness.ts';
import {
  confirmTokenFrom,
  type createAccountTestApp,
  json,
  NEW_PASSWORD,
  PASSWORD,
  waitForMail,
} from './account-harness.ts';

// Shared steps of the integration tests for eigen-account/AC-16 to AC-30 (ending what was open and the strength
// condition of the after hook).
export const SESSION_COOKIE = '__Host-auth.session_token';

const errorBody = z.object({ code: z.string().optional() });
const enableBody = z.object({ totpURI: z.string(), backupCodes: z.array(z.string()) });
const sessionBody = z.object({ session: z.object({ sessionStrength: z.string() }) }).nullable();

export async function outcome(response: Response): Promise<[number, string | undefined]> {
  return [response.status, errorBody.parse(await json(response)).code];
}

// null: the browser has no session.
export async function strengthOf(browser: Browser): Promise<string | null> {
  const body = sessionBody.parse(await json(await browser.get('/api/auth/get-session')));
  return body?.session.sessionStrength ?? null;
}

export const changePassword = (browser: Browser) =>
  browser.post('/api/auth/change-password', {
    currentPassword: PASSWORD,
    newPassword: NEW_PASSWORD,
    revokeOtherSessions: true,
  });

export const disableTotp = (browser: Browser, password = PASSWORD) =>
  browser.post('/api/auth/two-factor/disable', { password });

// Start an enrolment without confirming it; returns the otpauth URI.
export async function enableOnly(browser: Browser): Promise<string> {
  const enable = await browser.post('/api/auth/two-factor/enable', { password: PASSWORD });
  expect(enable.status).toBe(200);
  return z.object({ totpURI: z.string() }).parse(await json(enable)).totpURI;
}

// A code that the server does not accept now.
export const wrongCode = (current: string) => (current === '000000' ? '111111' : '000000');

export function openAccessSteps(t: ReturnType<typeof createAccountTestApp>) {
  // Enrol and confirm TOTP, keeping the recovery codes: this browser then has an mfa session.
  async function enrol(browser: Browser): Promise<{ uri: string; codes: string[] }> {
    const enable = await browser.post('/api/auth/two-factor/enable', { password: PASSWORD });
    const { totpURI, backupCodes } = enableBody.parse(await json(enable));
    const verify = await browser.post('/api/auth/two-factor/verify-totp', { code: freshTotp(totpURI) });
    expect(verify.status).toBe(200);
    return { uri: totpURI, codes: backupCodes };
  }

  // A new browser up to the second step: password correct, no session yet.
  async function waitingLogin(email: string, password = PASSWORD): Promise<Browser> {
    const browser = new Browser(t.app);
    const signIn = await browser.post('/api/auth/sign-in/email', { email, password });
    expect(await json(signIn)).toMatchObject({ twoFactorRedirect: true });
    return browser;
  }

  // An open reset (or invitation) link, as the row Better Auth makes for it; returns the token.
  async function openLink(userId: string): Promise<string> {
    const token = randomUUID().replaceAll('-', '');
    await t.authDb.query(
      `insert into verification (id, identifier, value, "expiresAt") values ($1, $2, $3, now() + interval '1 hour')`,
      [randomUUID(), `reset-password:${token}`, userId],
    );
    return token;
  }

  async function linkExists(token: string): Promise<boolean> {
    const { rows } = await t.authDb.query('select 1 from verification where identifier = $1', [
      `reset-password:${token}`,
    ]);
    return rows.length === 1;
  }

  async function linkCount(userId: string): Promise<number> {
    const { rows } = await t.authDb.query(
      `select 1 from verification where value = $1 and identifier like 'reset-password:%'`,
      [userId],
    );
    return rows.length;
  }

  async function userRow(userId: string) {
    const { rows } = await t.authDb.query<{
      session_version: number;
      email: string;
      twoFactorEnabled: boolean | null;
      last_login_at: Date | null;
    }>('select session_version, email, "twoFactorEnabled", last_login_at from "user" where id = $1', [userId]);
    const [row] = rows;
    if (row === undefined) throw new Error('test account missing');
    return row;
  }

  const useLink = (token: string, newPassword = NEW_PASSWORD) =>
    new Browser(t.app).post('/api/auth/reset-password', { token, newPassword });

  const confirmEmail = (browser: Browser, token: string) => t.call(browser, 'POST /api/me/email/bevestigen', { token });

  // Request an email change and confirm step 1; returns the token of step 2.
  async function startEmailChange(browser: Browser, oldEmail: string, newEmail: string): Promise<string> {
    expect((await browser.post('/api/auth/change-email', { newEmail })).status).toBe(200);
    const first = await waitForMail(oldEmail, mailTexts.confirmOld.subject);
    expect((await confirmEmail(browser, confirmTokenFrom(first.text))).status).toBe(200);
    const second = await waitForMail(newEmail, mailTexts.verifyNew.subject);
    return confirmTokenFrom(second.text);
  }

  return { enrol, waitingLogin, openLink, linkExists, linkCount, userRow, useLink, confirmEmail, startEmailChange };
}

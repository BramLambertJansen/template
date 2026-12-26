import { getMigrations } from 'better-auth/db/migration';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { z } from 'zod';
import { accountMailTexts, accountPaths } from '../../src/shared/account.ts';
import { APP_NAME } from '../../src/shared/app.ts';
import { createInvitationMail } from '../../src/core/api/account/invitation-mail.ts';
import { createAuthOptions, DISABLED_PATHS, DISABLED_PREFIXES } from '../../src/core/api/auth/options.ts';
import { AccountAlreadyActiveError, inviteUser, reinviteUser } from '../../src/core/api/auth/index.ts';
import {
  APP_ORIGIN,
  Browser,
  createTestApp,
  deliverInvitation,
  inviteAndSend,
  latestMailTo,
  required,
  tokenFrom,
  freshTotp,
  totp,
  uniqueEmail,
  invitationGreeting,
} from './harness.ts';

// Better Auth in the API (ADR 0041, 0043; spec accountbeheer). Runs via `pnpm test:db` against the real database
// (as auth_service) and Mailpit.
// Test passwords from repetition: valid for the length requirement, without looking like a real secret (Betterleaks).
const PASSWORD = 'ab-'.repeat(6);
const WRONG = 'xy-'.repeat(6);
const ELEVEN = 'ab-'.repeat(3) + 'ab';
const { auth, app, pool } = createTestApp();
const db = new pg.Pool({ connectionString: required('AUTH_DATABASE_URL'), max: 2 });
afterAll(async () => {
  await Promise.all([db.end(), pool.end()]);
});

async function invitedAndActivated(name: string): Promise<{ email: string; userId: string }> {
  const email = uniqueEmail(name);
  const { userId } = await inviteAndSend(auth, { name, email });
  const token = tokenFrom((await latestMailTo(email)).text);
  const response = await new Browser(app).post('/api/auth/reset-password', { token, newPassword: PASSWORD });
  expect(response.status).toBe(200);
  return { email, userId };
}

async function sessionStrength(browser: Browser): Promise<string | undefined> {
  const response = await browser.get('/api/auth/get-session');
  const body = z
    .object({ session: z.object({ sessionStrength: z.string() }) })
    .nullable()
    .parse(await response.json());
  return body?.session.sessionStrength;
}

describe('schema', () => {
  test('after the migrations Better Auth has nothing left to migrate', async () => {
    const options = createAuthOptions(
      {
        origin: APP_ORIGIN,
        secret: required('AUTH_SECRET'),
        sendInvitation: async () => {},
        paths: accountPaths,
        // This test only reads the schema, so the policy is never asked.
        loginRequiresMfa: () => Promise.resolve(false),
      },
      db,
      db,
    );
    const { toBeCreated, toBeAdded } = await getMigrations(options);

    expect({ toBeCreated, toBeAdded }).toStrictEqual({ toBeCreated: [], toBeAdded: [] });
  });

  test('session_strength accepts only password or mfa (CHECK, before the foreign key)', async () => {
    await expect(
      db.query(
        `insert into session ("id", "expiresAt", "token", "updatedAt", "userId", "session_strength")
         values ('s', '2099-01-01', 't', now(), 'unknown', 'none')`,
      ),
    ).rejects.toMatchObject({ code: '23514' });
  });
});

// Spec eigen-account: the newly closed paths, literal, so that a path missing from DISABLED_PATHS is still requested.
const NEWLY_CLOSED = [
  '/sign-in/social',
  '/link-social',
  '/unlink-account',
  '/list-accounts',
  '/account-info',
  '/refresh-token',
  '/get-access-token',
  '/verify-password',
  '/delete-user/callback',
  '/ok',
  '/error',
];
const CLOSED_PREFIXES = [...new Set([...DISABLED_PREFIXES, '/reset-password/', '/callback/'])];

// Every closed endpoint with its own registered method, parameters filled in. A closed path that is registered without a
// path (/two-factor/view-backup-codes) is requested with POST.
function closedEndpoints(): { method: string; path: string }[] {
  const registered = Object.values(auth.api).flatMap((endpoint) => {
    const path: unknown = Reflect.get(endpoint, 'path');
    if (typeof path !== 'string') return [];
    const options = z.object({ method: z.union([z.string(), z.array(z.string())]) });
    const { method } = options.parse(Reflect.get(endpoint, 'options'));
    return [method].flat().map((one) => ({ method: one, path }));
  });
  const exact = [...new Set([...DISABLED_PATHS, ...NEWLY_CLOSED])].flatMap((path) => {
    const own = registered.filter((endpoint) => endpoint.path === path);
    return own.length > 0 ? own : [{ method: 'POST', path }];
  });
  const prefixed = registered.filter((endpoint) => CLOSED_PREFIXES.some((prefix) => endpoint.path.startsWith(prefix)));
  return [...exact, ...prefixed].map(({ method, path }) => ({
    method,
    path: path.replace(':id', 'abc').replace(':token', 'abc?callbackURL=/'),
  }));
}

describe('closed to the public (ADR 0043, eigen-account/AC-32)', () => {
  const signedIn = new Browser(app);
  beforeAll(async () => {
    const { email } = await invitedAndActivated('closed');
    const response = await signedIn.post('/api/auth/sign-in/email', { email, password: PASSWORD });
    expect(response.status).toBe(200);
  });

  // Anonymous and with a valid session.
  test.each(closedEndpoints())('$method $path returns 404', async ({ method, path }) => {
    const statuses: number[] = [];
    for (const browser of [new Browser(app), signedIn]) {
      const response =
        method === 'GET' ? await browser.get(`/api/auth${path}`) : await browser.post(`/api/auth${path}`, {});
      statuses.push(response.status);
    }

    expect(statuses).toStrictEqual([404, 404]);
  });

  test('eigen-account/AC-32: the same session still gets a 200 from GET /get-session', async () => {
    const response = await signedIn.get('/api/auth/get-session');

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ session: { sessionStrength: 'password' } });
  });
});

describe('inviting (spec accounts/AC-5, AC-6)', () => {
  test('invitation: mail with link, set password, email verified, sign in with a password session', async () => {
    const email = uniqueEmail('new');
    await inviteAndSend(auth, { name: 'Nieuwe Gebruiker', email });
    const mail = await latestMailTo(email);

    const invitationMail = createInvitationMail({ appName: APP_NAME, texts: accountMailTexts });
    expect(mail.subject).toBe(invitationMail({ email, name: 'x', url: 'http://localhost/x' }).subject);
    expect(mail.text).toContain(invitationGreeting('Nieuwe Gebruiker'));
    expect(mail.text).toContain(`${APP_ORIGIN}${accountPaths.invitation}?token=`);

    const reset = await new Browser(app).post('/api/auth/reset-password', {
      token: tokenFrom(mail.text),
      newPassword: PASSWORD,
    });
    expect(reset.status).toBe(200);
    const { rows } = await db.query<{ emailVerified: boolean }>('select "emailVerified" from "user" where email = $1', [
      email,
    ]);
    expect(rows[0]?.emailVerified).toBe(true);

    const browser = new Browser(app);
    expect((await browser.post('/api/auth/sign-in/email', { email, password: PASSWORD })).status).toBe(200);
    expect([...browser.cookies.keys()]).toContain('__Host-auth.session_token');
    expect(await sessionStrength(browser)).toBe('password');
  });

  test('the link works only once', async () => {
    const email = uniqueEmail('once');
    await inviteAndSend(auth, { name: 'Once', email });
    const token = tokenFrom((await latestMailTo(email)).text);
    const browser = new Browser(app);

    expect((await browser.post('/api/auth/reset-password', { token, newPassword: PASSWORD })).status).toBe(200);
    expect((await browser.post('/api/auth/reset-password', { token, newPassword: PASSWORD })).status).toBe(400);
  });

  test('a password shorter than 12 characters is refused', async () => {
    const email = uniqueEmail('short');
    await inviteAndSend(auth, { name: 'Short', email });
    const token = tokenFrom((await latestMailTo(email)).text);

    expect((await new Browser(app).post('/api/auth/reset-password', { token, newPassword: ELEVEN })).status).toBe(400);
  });

  test('inviting again: only the newest link works', async () => {
    const email = uniqueEmail('again');
    const { userId } = await inviteAndSend(auth, { name: 'Again', email });
    const oldToken = tokenFrom((await latestMailTo(email)).text);
    await reinviteUser(auth, userId);
    await deliverInvitation(auth, userId);
    let newToken = oldToken;
    for (let attempt = 0; attempt < 20 && newToken === oldToken; attempt += 1)
      newToken = tokenFrom((await latestMailTo(email)).text);
    const browser = new Browser(app);

    expect(newToken).not.toBe(oldToken);
    expect((await browser.post('/api/auth/reset-password', { token: oldToken, newPassword: PASSWORD })).status).toBe(
      400,
    );
    expect((await browser.post('/api/auth/reset-password', { token: newToken, newPassword: PASSWORD })).status).toBe(
      200,
    );
  });

  test('inviting an active account again is refused', async () => {
    const { userId } = await invitedAndActivated('active');

    await expect(reinviteUser(auth, userId)).rejects.toBeInstanceOf(AccountAlreadyActiveError);
  });

  test('two concurrent invitations for the same address: exactly one succeeds', async () => {
    const email = uniqueEmail('race');
    const results = await Promise.allSettled([
      inviteUser(auth, { name: 'A', email }),
      inviteUser(auth, { name: 'B', email }),
    ]);

    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
  });

  test('rate limit counts per client IP from CLIENT_IP_HEADER (framework §6, Hardening)', async () => {
    const { email } = await invitedAndActivated('limit');
    const attacker = new Browser(app);
    const statuses: number[] = [];
    for (let attempt = 0; attempt < 4; attempt += 1) {
      statuses.push((await attacker.post('/api/auth/sign-in/email', { email, password: WRONG })).status);
    }
    const other = await new Browser(app).post('/api/auth/sign-in/email', { email, password: WRONG });

    expect(statuses.at(-1)).toBe(429);
    expect(other.status).toBe(401);
  });

  test('an unknown email address and a wrong password give the same error', async () => {
    const { email } = await invitedAndActivated('enum');
    const wrong = await new Browser(app).post('/api/auth/sign-in/email', { email, password: WRONG });
    const unknown = await new Browser(app).post('/api/auth/sign-in/email', {
      email: uniqueEmail('does-not-exist'),
      password: PASSWORD,
    });

    expect([wrong.status, unknown.status]).toStrictEqual([401, 401]);
    expect(await wrong.json()).toStrictEqual(await unknown.json());
  });
});

describe('MFA and session_strength (framework §6, ADR 0043)', () => {
  async function enrolled() {
    const { email } = await invitedAndActivated('mfa');
    const browser = new Browser(app);
    await browser.post('/api/auth/sign-in/email', { email, password: PASSWORD });
    const enable = await browser.post('/api/auth/two-factor/enable', { password: PASSWORD });
    const { totpURI } = z.object({ totpURI: z.string() }).parse(await enable.json());
    return { email, browser, totpURI };
  }

  test('confirming TOTP enrollment creates an mfa session', async () => {
    const { browser, totpURI } = await enrolled();
    expect(await sessionStrength(browser)).toBe('password');

    expect((await browser.post('/api/auth/two-factor/verify-totp', { code: freshTotp(totpURI) })).status).toBe(200);
    expect(await sessionStrength(browser)).toBe('mfa');
  });

  test('signing in with TOTP: first no session, after the code an mfa session', async () => {
    const { email, browser: first, totpURI } = await enrolled();
    await first.post('/api/auth/two-factor/verify-totp', { code: freshTotp(totpURI) });
    const browser = new Browser(app);

    const signIn = await browser.post('/api/auth/sign-in/email', { email, password: PASSWORD });
    expect(await signIn.json()).toMatchObject({ twoFactorRedirect: true });
    expect(await sessionStrength(browser)).toBeUndefined();

    expect((await browser.post('/api/auth/two-factor/verify-totp', { code: freshTotp(totpURI) })).status).toBe(200);
    expect(await sessionStrength(browser)).toBe('mfa');
  });

  test('a wrong code gives no session', async () => {
    const { email, browser: first, totpURI } = await enrolled();
    await first.post('/api/auth/two-factor/verify-totp', { code: freshTotp(totpURI) });
    const browser = new Browser(app);
    await browser.post('/api/auth/sign-in/email', { email, password: PASSWORD });
    const wrong = totp(totpURI) === '000000' ? '111111' : '000000';

    expect((await browser.post('/api/auth/two-factor/verify-totp', { code: wrong })).status).toBe(401);
    expect(await sessionStrength(browser)).toBeUndefined();
  });

  test('trustDevice is refused', async () => {
    const { browser, totpURI } = await enrolled();

    expect(
      (await browser.post('/api/auth/two-factor/verify-totp', { code: totp(totpURI), trustDevice: true })).status,
    ).toBe(400);
    expect(await sessionStrength(browser)).toBe('password');
  });

  test('turning off 2FA sets the session back to password', async () => {
    const { browser, totpURI } = await enrolled();
    await browser.post('/api/auth/two-factor/verify-totp', { code: freshTotp(totpURI) });

    expect((await browser.post('/api/auth/two-factor/disable', { password: PASSWORD })).status).toBe(200);
    expect(await sessionStrength(browser)).toBe('password');
  });

  test('signing out revokes the session in the database (spec accounts/AC-10)', async () => {
    const { browser } = await enrolled();
    const token = browser.cookies.get('__Host-auth.session_token')?.split('.')[0] ?? '';

    expect((await browser.post('/api/auth/sign-out')).status).toBe(200);
    expect((await db.query('select 1 from session where token = $1', [token])).rowCount).toBe(0);
    expect(await sessionStrength(browser)).toBeUndefined();
  });
});

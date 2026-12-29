import { afterAll, describe, expect, test } from 'vitest';
import {
  Browser,
  ensureTotpMargin,
  freshTotp,
  inviteAndSend,
  latestMailTo,
  tokenFrom,
  totp,
  uniqueEmail,
} from '../auth/harness.ts';
import { createAccountTestApp, json, NEW_PASSWORD, PASSWORD } from './account-harness.ts';
import {
  changePassword,
  disableTotp,
  enableOnly,
  openAccessSteps,
  outcome,
  SESSION_COOKIE,
  strengthOf,
  wrongCode,
} from './end-open-access-harness.ts';

// Spec eigen-account, "Ending what was open" (AC-16 to AC-22 and AC-29): a change of the second factor, the password
// or the email address ends other sessions, waiting logins and reset links. AC-57: a reset token that the database
// cannot read. Real database, Better Auth and Mailpit (`pnpm test:db`). Each browser has its own IP for the rate
// limit of Better Auth (3 per 10 s per IP and path).
const t = createAccountTestApp();
const s = openAccessSteps(t);
afterAll(async () => {
  await t.close();
});

const HISTORICAL = new Date('2000-01-01T00:00:00.000Z');

type Account = Awaited<ReturnType<typeof t.account>>;

async function expectSignedOut(browser: Browser): Promise<void> {
  expect(await outcome(await browser.get('/api/me'))).toStrictEqual([401, 'UNAUTHENTICATED']);
}

describe('TOTP on and off end the other sessions', () => {
  test.each(['user', 'admin'])(
    'eigen-account/AC-16: %s confirms the TOTP enrolment in A: B gets 401, A keeps working with mfa',
    async (role) => {
      const { browser: a, email, userId } = await t.account(role);
      const b = await t.signIn(email);
      const before = await s.userRow(userId);

      await s.enrol(a);

      await expectSignedOut(b);
      expect((await a.get('/api/me')).status).toBe(200);
      expect(await strengthOf(a)).toBe('mfa');
      // An admin only counts as logged in after the enrolment (ADR 0052): the order in the after hook may not lose it.
      if (role === 'admin') {
        expect(before.last_login_at).toBeNull();
        expect((await s.userRow(userId)).last_login_at).toBeInstanceOf(Date);
      }
    },
  );

  test('eigen-account/AC-17: turning TOTP off in A: B gets 401, A keeps working with strength password', async () => {
    const { browser: a, email } = await t.account('user');
    const { uri } = await s.enrol(a);
    const b = await s.waitingLogin(email);
    expect((await b.post('/api/auth/two-factor/verify-totp', { code: freshTotp(uri) })).status).toBe(200);
    expect(await strengthOf(b)).toBe('mfa');

    const response = await disableTotp(a);

    expect(response.status).toBe(200);
    await expectSignedOut(b);
    expect((await a.get('/api/me')).status).toBe(200);
    expect(await strengthOf(a)).toBe('password');
  });
});

describe('no change of the factor ends nothing', () => {
  test('eigen-account/AC-18: TOTP on: a login with TOTP, verify-totp and a refused disable keep sessions and link', async () => {
    const { browser: a, email, userId } = await t.account('user');
    const { uri } = await s.enrol(a);
    const link = await s.openLink(userId);
    const { session_version: version } = await s.userRow(userId);
    // Three codes of one secret: enrolment, the login in B and the confirmation in A.
    await ensureTotpMargin(uri);
    const b = await s.waitingLogin(email);
    expect((await b.post('/api/auth/two-factor/verify-totp', { code: freshTotp(uri) })).status).toBe(200);
    expect((await a.get('/api/me')).status).toBe(200);

    expect((await a.post('/api/auth/two-factor/verify-totp', { code: freshTotp(uri) })).status).toBe(200);
    expect(await outcome(await disableTotp(a, NEW_PASSWORD))).toStrictEqual([400, 'INVALID_PASSWORD']);

    expect((await b.get('/api/me')).status).toBe(200);
    expect((await s.userRow(userId)).session_version).toBe(version);
    expect(await s.linkExists(link)).toBe(true);
  }, 20_000);

  test('eigen-account/AC-18: TOTP off: enable, a wrong code and disable keep sessions and link', async () => {
    const { browser: a, email, userId } = await t.account('user');
    const b = await t.signIn(email);
    const link = await s.openLink(userId);
    const { session_version: version } = await s.userRow(userId);

    const totpURI = await enableOnly(a);
    const wrong = await a.post('/api/auth/two-factor/verify-totp', { code: wrongCode(totp(totpURI)) });
    expect(await outcome(wrong)).toStrictEqual([401, 'INVALID_CODE']);
    expect((await disableTotp(a)).status).toBe(200);

    expect((await b.get('/api/me')).status).toBe(200);
    expect((await a.get('/api/me')).status).toBe(200);
    expect((await s.userRow(userId)).session_version).toBe(version);
    expect(await s.linkExists(link)).toBe(true);
  });
});

describe('get-totp-uri and disable ask for an mfa session when TOTP is on', () => {
  const getUri = (browser: Browser) => browser.post('/api/auth/two-factor/get-totp-uri', { password: PASSWORD });

  async function withStrength(userId: string, strength: 'password' | 'mfa') {
    await t.authDb.query('update session set session_strength = $2 where "userId" = $1', [userId, strength]);
  }

  test('eigen-account/AC-19: a password session gets 403 MFA_REQUIRED; no totpURI, TOTP and sessions unchanged', async () => {
    const { browser, userId } = await t.account('user');
    await s.enrol(browser);
    await withStrength(userId, 'password');
    const sessions = await t.sessionsOf(userId);

    const uriResponse = await getUri(browser);
    const uriBody = await json(uriResponse);
    const disabled = await disableTotp(browser);

    expect([uriResponse.status, uriBody]).toMatchObject([403, { code: 'MFA_REQUIRED' }]);
    expect(uriBody).not.toHaveProperty('totpURI');
    expect(await outcome(disabled)).toStrictEqual([403, 'MFA_REQUIRED']);
    expect((await s.userRow(userId)).twoFactorEnabled).toBe(true);
    expect(await t.sessionsOf(userId)).toStrictEqual(sessions);
  });

  test('eigen-account/AC-19: an mfa session gets 200 on both without revokeOtherSessions', async () => {
    const { browser } = await t.account('user');
    await s.enrol(browser);

    const uriResponse = await getUri(browser);

    expect(uriResponse.status).toBe(200);
    expect(await json(uriResponse)).toHaveProperty('totpURI');
    expect((await disableTotp(browser)).status).toBe(200);
  });

  test('eigen-account/AC-19: during an unconfirmed enrolment get-totp-uri gives 200 with strength password', async () => {
    const { browser } = await t.account('user');
    expect((await browser.post('/api/auth/two-factor/enable', { password: PASSWORD })).status).toBe(200);

    const response = await getUri(browser);

    expect(response.status).toBe(200);
    expect(await json(response)).toHaveProperty('totpURI');
    expect(await strengthOf(browser)).toBe('password');
  });
});

// The two changes that leave a waiting login behind; each returns what a login that starts afterwards needs.
const CHANGES = {
  'a password change': async (account: Account) => {
    expect((await changePassword(account.browser)).status).toBe(200);
    return { email: account.email, password: NEW_PASSWORD };
  },
  'step 2 of an email change': async (account: Account) => {
    const email = uniqueEmail('changed');
    const token = await s.startEmailChange(account.browser, account.email, email);
    expect((await s.confirmEmail(account.browser, token)).status).toBe(200);
    return { email, password: PASSWORD };
  },
};

// A waiting login with a user who already has TOTP, then the change in the first browser.
async function changeWhileWaiting(change: keyof typeof CHANGES) {
  const account = await t.account('user');
  const { uri, codes } = await s.enrol(account.browser);
  await t.authDb.query('update "user" set last_login_at = $2 where id = $1', [account.userId, HISTORICAL]);
  const waiting = await s.waitingLogin(account.email);
  const after = await CHANGES[change](account);
  return { account, uri, codes, waiting, after, sessions: await t.sessionsOf(account.userId) };
}

async function expectRefusedLogin(run: Awaited<ReturnType<typeof changeWhileWaiting>>, response: Response) {
  expect(await outcome(response)).toStrictEqual([401, 'UNAUTHENTICATED']);
  expect(run.waiting.cookies.has(SESSION_COOKIE)).toBe(false);
  expect(await t.sessionsOf(run.account.userId)).toStrictEqual(run.sessions);
  expect((await s.userRow(run.account.userId)).last_login_at).toEqual(HISTORICAL);
}

describe.each(['a password change', 'step 2 of an email change'] as const)('a waiting login and %s', (change) => {
  test(`eigen-account/AC-20: ${change}: a correct TOTP code of the waiting login gives 401, a new login works`, async () => {
    const run = await changeWhileWaiting(change);
    // Three codes of one secret: enrolment, the refused code and the login afterwards.
    await ensureTotpMargin(run.uri);

    const response = await run.waiting.post('/api/auth/two-factor/verify-totp', { code: freshTotp(run.uri) });

    await expectRefusedLogin(run, response);
    const later = await s.waitingLogin(run.after.email, run.after.password);
    expect((await later.post('/api/auth/two-factor/verify-totp', { code: freshTotp(run.uri) })).status).toBe(200);
    expect((await later.get('/api/me')).status).toBe(200);
  }, 20_000);

  test(`eigen-account/AC-20: ${change}: a correct recovery code of the waiting login gives 401, a new login works`, async () => {
    const run = await changeWhileWaiting(change);
    const [first = '', second = ''] = run.codes;

    const response = await run.waiting.post('/api/auth/two-factor/verify-backup-code', { code: first });

    await expectRefusedLogin(run, response);
    const later = await s.waitingLogin(run.after.email, run.after.password);
    expect((await later.post('/api/auth/two-factor/verify-backup-code', { code: second })).status).toBe(200);
    expect((await later.get('/api/me')).status).toBe(200);
  }, 20_000);
});

// prepare sets up what has to exist before the links are opened; what it returns is the change itself.
type Prepare = (account: Account) => Promise<(links: readonly string[]) => Promise<Response>>;

const LINK_CHANGES: readonly (readonly [string, Prepare])[] = [
  ['a password change', ({ browser }) => Promise.resolve(() => changePassword(browser))],
  [
    'step 2 of an email change',
    ({ browser, email }) =>
      Promise.resolve(async () => {
        const token = await s.startEmailChange(browser, email, uniqueEmail('links'));
        return s.confirmEmail(browser, token);
      }),
  ],
  [
    'turning TOTP on',
    ({ browser }) =>
      Promise.resolve(async () => {
        const totpURI = await enableOnly(browser);
        return browser.post('/api/auth/two-factor/verify-totp', { code: freshTotp(totpURI) });
      }),
  ],
  [
    'turning TOTP off',
    async ({ browser }) => {
      await s.enrol(browser);
      return () => disableTotp(browser);
    },
  ],
  ['using one of the links', () => Promise.resolve(([first = '']: readonly string[]) => s.useLink(first))],
];

describe('every change removes the open reset links', () => {
  test.each(LINK_CHANGES)(
    'eigen-account/AC-21: %s leaves no reset link; another user keeps sessions and links',
    async (_, prepare) => {
      const account = await t.account('user');
      const other = await t.account('user', 'Other');
      const otherLink = await s.openLink(other.userId);
      const otherSessions = await t.sessionsOf(other.userId);
      const change = await prepare(account);
      const links = [await s.openLink(account.userId), await s.openLink(account.userId)];

      expect((await change(links)).status).toBe(200);

      expect(await s.linkCount(account.userId)).toBe(0);
      expect(await outcome(await s.useLink(links[1] ?? ''))).toStrictEqual([400, 'INVALID_TOKEN']);
      expect(await t.sessionsOf(other.userId)).toStrictEqual(otherSessions);
      expect(await s.linkExists(otherLink)).toBe(true);
    },
  );
});

describe('the reset token counts only in the body', () => {
  async function openReset() {
    const account = await t.account('user');
    const link = await s.openLink(account.userId);
    const { session_version: version } = await s.userRow(account.userId);
    return { ...account, link, version, sessions: await t.sessionsOf(account.userId) };
  }

  test.each([
    ['only in the query', {}],
    ['in the query next to an empty token in the body', { token: '' }],
  ])('eigen-account/AC-22: the token %s: 400 INVALID_TOKEN and nothing changes', async (_, extra) => {
    const run = await openReset();

    const response = await new Browser(t.app).post(`/api/auth/reset-password?token=${run.link}`, {
      newPassword: NEW_PASSWORD,
      ...extra,
    });

    expect(await outcome(response)).toStrictEqual([400, 'INVALID_TOKEN']);
    expect(await s.linkExists(run.link)).toBe(true);
    expect(await t.sessionsOf(run.userId)).toStrictEqual(run.sessions);
    expect((await s.userRow(run.userId)).session_version).toBe(run.version);
    await expect(t.signIn(run.email, PASSWORD)).resolves.toBeInstanceOf(Browser);
  });

  test.each([
    ['without a query', false],
    ['with another token in the query', true],
  ])('eigen-account/AC-22: the token in the body %s: 200 and session_version goes up', async (_, withQuery) => {
    const run = await openReset();
    const other = await t.account('user', 'Other');
    const otherLink = await s.openLink(other.userId);
    const path = withQuery ? `/api/auth/reset-password?token=${otherLink}` : '/api/auth/reset-password';

    const response = await new Browser(t.app).post(path, { token: run.link, newPassword: NEW_PASSWORD });

    expect(response.status).toBe(200);
    expect((await s.userRow(run.userId)).session_version).toBe(run.version + 1);
    await expect(t.signIn(run.email, NEW_PASSWORD)).resolves.toBeInstanceOf(Browser);
    expect(await s.linkExists(otherLink)).toBe(true);
  });

  test('a reset token in the body that is no text: 400 INVALID_TOKEN and nothing changes', async () => {
    const run = await openReset();

    const response = await new Browser(t.app).post(`/api/auth/reset-password?token=${run.link}`, {
      token: 5,
      newPassword: NEW_PASSWORD,
    });

    expect(await outcome(response)).toStrictEqual([400, 'INVALID_TOKEN']);
    expect(await s.linkExists(run.link)).toBe(true);
    expect(await t.sessionsOf(run.userId)).toStrictEqual(run.sessions);
    expect((await s.userRow(run.userId)).session_version).toBe(run.version);
    await expect(t.signIn(run.email, PASSWORD)).resolves.toBeInstanceOf(Browser);
  });

  // PostgreSQL cannot read a text with a NUL character: such a token is as invalid as any other wrong one.
  describe.each([
    ['without a query', false],
    ['with the good token in the query', true],
  ])('a NUL character in the body, %s', (_, withQuery) => {
    test.each([
      ['at the start of the token', (link: string) => `\u0000${link}`],
      ['in the middle of the token', (link: string) => `${link.slice(0, 16)}\u0000${link.slice(16)}`],
      ['at the end of the token', (link: string) => `${link}\u0000`],
      ['as the whole token', () => '\u0000'],
    ])('eigen-account/AC-57: a NUL character %s: 400 INVALID_TOKEN, the link still works', async (_, tokenOf) => {
      const run = await openReset();
      const path = withQuery ? `/api/auth/reset-password?token=${run.link}` : '/api/auth/reset-password';

      const response = await new Browser(t.app).post(path, { token: tokenOf(run.link), newPassword: NEW_PASSWORD });

      // The status on its own first: a 500 has no body, and reading that would hide which answer came.
      expect(response.status).toBe(400);
      expect(await outcome(response)).toStrictEqual([400, 'INVALID_TOKEN']);
      expect(await s.linkExists(run.link)).toBe(true);
      expect(await t.sessionsOf(run.userId)).toStrictEqual(run.sessions);
      expect((await s.userRow(run.userId)).session_version).toBe(run.version);
      await expect(t.signIn(run.email, PASSWORD)).resolves.toBeInstanceOf(Browser);
      expect((await s.useLink(run.link)).status).toBe(200);
    });
  });
});

describe('the first password through an invitation', () => {
  test('eigen-account/AC-29: the other invitation link lapses and session_version goes up by 1', async () => {
    const email = uniqueEmail('two-invitations');
    const { userId } = await inviteAndSend(t.auth, { name: 'Invited Twice', email });
    await t.migrator.query('select app.assign_role($1, $2)', [userId, 'user']);
    const first = tokenFrom((await latestMailTo(email)).text);
    const second = await s.openLink(userId);
    const { session_version: version } = await s.userRow(userId);

    expect((await s.useLink(first, PASSWORD)).status).toBe(200);
    const late = await s.useLink(second, NEW_PASSWORD);

    expect(await outcome(late)).toStrictEqual([400, 'INVALID_TOKEN']);
    expect((await s.userRow(userId)).session_version).toBe(version + 1);
    await expect(t.signIn(email, PASSWORD)).resolves.toBeInstanceOf(Browser);
    await expect(t.signIn(email, NEW_PASSWORD)).rejects.toThrow('sign-in failed: 401');
  });
});

import { inspect } from 'node:util';
import { betterAuth } from 'better-auth';
import { memoryAdapter } from 'better-auth/adapters/memory';
import { makeSignature } from 'better-auth/crypto';
import type { Pool } from 'pg';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { defineAccountPaths } from '../../shared/account/paths.ts';
import { unsafeCast } from '../../shared/unsafe-cast.ts';
import { createApp } from '../http/create-app.ts';
import type { Mail } from '../mail/smtp.ts';
import { authGateway, type Auth } from './auth.ts';
import { captureMailError, MailSendError } from './mail-outcome.ts';
import { createMailing } from './mailing.ts';
import { createAuthOptions } from './options.ts';
import { confirmEmail } from './profile.ts';

// Spec eigen-account, "When a mail of the email change cannot be sent" (AC-37, AC-38): the real Better Auth on a memory
// adapter, with a mail server whose refusal holds the old and the new address. A refused connection holds none, so the
// integration tests cannot show this.
const ORIGIN = 'https://app.example.test';
const SECRET = 'abcdefghijklmnop0123456789qrstuvwxyz';
const OLD = 'old@example.test';
const FREE = 'free@example.test';
const TAKEN = 'taken@example.test';
const MARKER = 'relay-marker';

afterEach(() => {
  vi.restoreAllMocks();
});

function refusal(newEmail: string): Error {
  const response = `550 5.1.1 <${OLD}> <${newEmail}>: rejected by ${MARKER}`;
  return Object.assign(new Error(response), { response, command: 'RCPT TO' });
}

// Only the pool methods that the hooks of createAuthOptions call; no database.
function emptyPool(): Pool {
  const query = () => Promise.resolve({ rows: [], rowCount: 0 });
  const connect = () => Promise.resolve({ query, release: () => undefined });
  return unsafeCast<Pool>({ query, connect }, 'test: only query and connect are called');
}

// A signed-in user and another account. The mail server works until `refuse` is called.
async function setup(newEmail: string) {
  const sent: Mail[] = [];
  let refusing = false;
  const sendMail = (mail: Mail) => {
    if (refusing) return Promise.reject(refusal(newEmail));
    sent.push(mail);
    return Promise.resolve();
  };
  // This test completes no sign-in, so the policy is never asked.
  const loginRequiresMfa = () => Promise.resolve(false);
  const config = { origin: ORIGIN, secret: SECRET, paths: defineAccountPaths({}), sendMail, loginRequiresMfa };
  const options = createAuthOptions({ ...config, sendInvitation: () => Promise.resolve() }, emptyPool(), emptyPool());
  const db = { user: [], session: [], account: [], verification: [], rateLimit: [], twoFactor: [] };
  const better = betterAuth({ ...options, database: memoryAdapter(db) });
  const context = await better.$context;
  const user = await context.internalAdapter.createUser(
    { email: OLD, name: 'Old', emailVerified: true },
    { method: 'admin' },
  );
  await context.internalAdapter.createUser({ email: TAKEN, name: 'Taken', emailVerified: true }, { method: 'admin' });
  const session = await context.internalAdapter.createSession(user.id);
  const signature = encodeURIComponent(await makeSignature(session.token, SECRET));
  const cookie = `${context.authCookies.sessionToken.name}=${session.token}.${signature}`;
  const auth = unsafeCast<Auth>(
    Object.assign(better, {
      mailing: createMailing(config),
      claimOnce: () => Promise.resolve(true),
      endOpenAccess: () => Promise.resolve(),
    }),
    'test: Better Auth with the members of createAuth that the change-email request and step 1 use',
  );
  const changeEmail = () =>
    new Request(`${ORIGIN}/api/auth/change-email`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: ORIGIN, 'sec-fetch-site': 'same-origin', cookie },
      body: JSON.stringify({ newEmail }),
    });
  const refuse = () => {
    refusing = true;
  };
  return { auth, user, session, cookie, sent, changeEmail, refuse };
}

// Every console method; returns the calls made after this point.
function captureConsole(): unknown[][] {
  const lines: unknown[][] = [];
  for (const method of ['log', 'info', 'warn', 'error', 'debug', 'trace', 'dir', 'table'] as const) {
    vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
      lines.push(args);
    });
  }
  return lines;
}

const shown = (value: unknown) => inspect(value, { depth: 10, breakLength: Infinity });

function expectNothingOfTheRefusal(text: string, newEmail: string): void {
  for (const secret of [OLD, newEmail, MARKER, 'RCPT TO']) expect(text).not.toContain(secret);
}

describe('a mail server that refuses a mail of the email change', () => {
  test.each([
    ['a free address', FREE],
    ['the address of another account', TAKEN],
  ])(
    'eigen-account/AC-37: a change to %s shows nothing of the refusal and logs one MailSendError line',
    async (_, newEmail) => {
      const { auth, changeEmail, refuse } = await setup(newEmail);
      const app = createApp({ appOrigin: ORIGIN, auth: authGateway(auth) });
      refuse();
      const lines = captureConsole();

      const response = await app.fetch(changeEmail());
      const body = await response.text();

      expectNothingOfTheRefusal(`${body}\n${shown([...response.headers])}`, newEmail);
      expectNothingOfTheRefusal(shown(lines), newEmail);
      const unexpected = lines.filter(([message]) => message === 'unexpected error');
      expect(unexpected).toStrictEqual([
        ['unexpected error', expect.objectContaining({ errorClass: 'MailSendError' })],
      ]);
      expect(response.status).toBe(500);
    },
  );

  // The gateway does not look at the path, so no spelling of one falls outside the check.
  test('a failed mail on any path of the gateway is a MailSendError, not the answer of the endpoint', async () => {
    const handler = async () => {
      await captureMailError(() => Promise.reject(refusal(FREE)));
      return Response.json({ status: true });
    };
    const gateway = authGateway(unsafeCast<Auth>({ handler }, 'test: the gateway calls only handler here'));

    await expect(gateway.handler(new Request(`${ORIGIN}/api/auth/another-path`))).rejects.toBeInstanceOf(MailSendError);
  });

  test('eigen-account/AC-38: confirming step 1 rejects with a bare MailSendError and Better Auth logs nothing', async () => {
    const { auth, user, session, cookie, sent, changeEmail, refuse } = await setup(FREE);
    expect((await auth.handler(changeEmail())).status).toBe(200);
    const token = decodeURIComponent(/\/email-bevestigen\?token=(\S+)/.exec(sent[0]?.text ?? '')?.[1] ?? '');
    expect(token).not.toBe('');
    refuse();
    const lines = captureConsole();

    const error: unknown = await confirmEmail(auth, {
      userId: user.id,
      sessionId: session.id,
      name: user.name,
      token,
      headers: new Headers({ cookie }),
    }).then(
      (step) => ({ resolved: step }),
      (rejection: unknown) => rejection,
    );

    expect(error).toBeInstanceOf(MailSendError);
    expect(error instanceof Error ? error.cause : 'not an error').toBeUndefined();
    expectNothingOfTheRefusal(shown(error), FREE);
    expect(lines).toStrictEqual([]);
  });
});

import type { Pool } from 'pg';
import { describe, expect, test, vi } from 'vitest';
import { defineAccountPaths } from '../../shared/account/paths.ts';
import * as limits from '../../shared/limits.ts';
import { unsafeCast } from '../../shared/unsafe-cast.ts';
import type { Mail } from '../mail/smtp.ts';
import { mailTextSets } from '../mail/texts.ts';
import { MailSendError, runWithMailOutcome } from './mail-outcome.ts';
import { createAuthOptions } from './options.ts';

// sendResetPassword (spec accountbeheer-uitbreiding, accounts/AC-16): with a credential account the reset mail with TTL,
// without one the invitation (7 days). Without a database: a simulated pool answers the two queries from the spec
// (credential check and the `update … "expiresAt" = least(…)`), recognised by their SQL.
const ORIGIN = 'https://app.example.test';
const USER = { id: 'u1', email: 'rita@example.test', name: 'Rita' };

// The TTL is in limits.ts only after the build; until then this assertion fails, not an import.
function resetTtl(): number {
  const value: unknown = Reflect.get(limits, 'RESET_LINK_TTL_SECONDS');
  expect(value).toBe(3600);
  return Number(value);
}

interface Fixture {
  readonly send: (token: string) => Promise<void>;
  readonly events: string[];
  readonly queries: { sql: string; params: readonly unknown[] }[];
  readonly sendMail: ReturnType<typeof vi.fn<(mail: Mail) => Promise<void>>>;
  readonly sendInvitation: ReturnType<typeof vi.fn<(invitation: { url: string }) => Promise<void>>>;
}

interface FixtureOptions {
  readonly credential?: boolean;
  readonly updated?: boolean;
  readonly mail?: boolean;
  // Another path of the invitation screen than the default.
  readonly invitation?: string;
}

function fixture(options: FixtureOptions = {}): Fixture {
  const { credential = true, updated = true, mail = true, invitation } = options;
  const events: string[] = [];
  const queries: Fixture['queries'] = [];
  const query = (sql: string, params: readonly unknown[] = []) => {
    queries.push({ sql, params });
    if (/^\s*update/i.test(sql)) {
      events.push('update');
      return Promise.resolve({ rows: [], rowCount: updated ? 1 : 0 });
    }
    events.push('select');
    return Promise.resolve({ rows: credential ? [{}] : [], rowCount: credential ? 1 : 0 });
  };
  const client = { query, release: () => undefined };
  const pool = unsafeCast<Pool>(
    { query, connect: () => Promise.resolve(client) },
    'test: only query and connect are used',
  );
  const sendMail = vi.fn<(mail: Mail) => Promise<void>>(() => {
    events.push('mail');
    return Promise.resolve();
  });
  const sendInvitation = vi.fn<(invitation: { url: string }) => Promise<void>>(() => {
    events.push('invitation');
    return Promise.resolve();
  });
  const config = {
    origin: ORIGIN,
    secret: 'x'.repeat(32),
    sendInvitation,
    appName: 'Voorbeeld',
    // The reset mail below is checked in Dutch, so the set is named.
    mailLanguage: { texts: mailTextSets.nl, locale: 'nl' },
    paths: defineAccountPaths(invitation === undefined ? {} : { invitation }),
    ...(mail ? { sendMail } : {}),
    // This test signs nobody in, so the policy is never asked.
    loginRequiresMfa: () => Promise.resolve(false),
  };
  const sendResetPassword = createAuthOptions(config, pool, pool).emailAndPassword.sendResetPassword;
  type Arg = Parameters<typeof sendResetPassword>[0];
  const send = (token: string) =>
    sendResetPassword(unsafeCast<Arg>({ user: USER, url: '', token }, 'test: only user and token are read'));
  return { send, events, queries, sendMail, sendInvitation };
}

describe('sendResetPassword: choice between reset mail and invitation', () => {
  test('accounts/AC-16: RESET_LINK_TTL_SECONDS is 1 hour', () => {
    expect(resetTtl()).toBe(3600);
  });

  test('accounts/AC-16: with a credential account: first shorten the expiresAt to the TTL, then the reset mail with soort=reset', async () => {
    const ttl = resetTtl();
    const { send, events, queries, sendMail, sendInvitation } = fixture();

    await send('tok en/1');

    const update = queries.find((query) => /^\s*update/i.test(query.sql));
    expect(update).toBeDefined();
    expect(JSON.stringify([update?.sql, update?.params])).toContain(String(ttl));
    expect(update?.sql).toContain('least');
    expect(events.indexOf('update')).toBeLessThan(events.indexOf('mail'));
    expect(sendInvitation).not.toHaveBeenCalled();
    expect(sendMail).toHaveBeenCalledOnce();
    const mail = sendMail.mock.calls[0]?.[0];
    expect(mail?.to).toBe(USER.email);
    expect(mail?.subject).toBe('Nieuw wachtwoord instellen voor Voorbeeld');
    expect(mail?.text).toContain(
      'Een beheerder heeft een link voor je aangevraagd om een nieuw wachtwoord in te stellen.',
    );
    expect(mail?.text).toContain('De link is 1 uur geldig.');
    expect(mail?.text).toContain(`${ORIGIN}/uitnodiging?token=${encodeURIComponent('tok en/1')}&soort=reset`);
    expect(mail?.html).toContain('Wachtwoord instellen');
  });

  test('accounts/AC-16: without a credential account (invitation): the invitation of 7 days, no update and no reset mail', async () => {
    const { send, queries, sendMail, sendInvitation } = fixture({ credential: false });

    await send('abc');

    expect(sendInvitation).toHaveBeenCalledWith(expect.objectContaining({ url: `${ORIGIN}/uitnodiging?token=abc` }));
    expect(sendMail).not.toHaveBeenCalled();
    expect(queries.some((query) => /^\s*update/i.test(query.sql))).toBe(false);
  });

  // Changed by spec mail-outbox (part B, OV-13): outside a mail-outcome context the callback throws a MailSendError without
  // cause and without text of the original error (Better Auth logs at most that fixed message); inside a context it
  // resolves and the error is in the context (see the tests below).
  test('accounts/AC-16: if the update gives no row, a MailSendError and no mail (fail-closed)', async () => {
    const { send, sendMail, sendInvitation } = fixture({ updated: false });

    const error: unknown = await send('abc').then(
      () => undefined,
      (caught: unknown) => caught,
    );

    expect(error).toBeInstanceOf(MailSendError);
    expect(error instanceof Error ? error.cause : 'no error').toBeUndefined();
    expect(sendMail).not.toHaveBeenCalled();
    expect(sendInvitation).not.toHaveBeenCalled();
  });

  test('accounts/AC-16: with a credential but without sendMail a MailSendError, no fallback to the invitation', async () => {
    const { send, sendInvitation } = fixture({ mail: false });

    const error: unknown = await send('abc').then(
      () => undefined,
      (caught: unknown) => caught,
    );

    expect(error).toBeInstanceOf(MailSendError);
    expect(sendInvitation).not.toHaveBeenCalled();
  });
});

describe('sendResetPassword inside a mail-outcome context (spec mail-outbox, OV-13)', () => {
  test('outbox/AC-38: an SMTP rejection in the invitation branch resolves the callback; the error lies in the context, without text', async () => {
    const { send, sendInvitation } = fixture({ credential: false });
    sendInvitation.mockRejectedValueOnce(new Error('550 rita@example.test: rejected'));

    const outcome = await runWithMailOutcome(() => send('abc'), 'invitation');

    expect(outcome.failed).toBe(true);
    expect(JSON.stringify(outcome)).not.toContain('rita@example.test');
    expect(JSON.stringify(outcome)).not.toContain('rejected');
  });

  test('outbox/AC-38: an SMTP rejection in the reset branch resolves the callback; the error lies in the context', async () => {
    const { send, sendMail } = fixture();
    sendMail.mockRejectedValueOnce(new Error('550 rita@example.test: rejected'));

    const outcome = await runWithMailOutcome(() => send('abc'), 'reset');

    expect(outcome.failed).toBe(true);
  });

  test('outbox/AC-38: the fail-closed errors (no token row, no mailer) also resolve with the error in the context, without mail', async () => {
    const noRow = fixture({ updated: false });
    const noMailer = fixture({ mail: false });

    const first = await runWithMailOutcome(() => noRow.send('abc'), 'reset');
    const second = await runWithMailOutcome(() => noMailer.send('abc'), 'reset');

    expect([first.failed, second.failed]).toStrictEqual([true, true]);
    expect(noRow.sendMail).not.toHaveBeenCalled();
    expect(noMailer.sendInvitation).not.toHaveBeenCalled();
  });

  test('outbox/AC-38: a successful send leaves the context without an error', async () => {
    const { send, sendMail } = fixture();

    const outcome = await runWithMailOutcome(() => send('abc'), 'reset');

    expect(outcome.failed).toBe(false);
    expect(sendMail).toHaveBeenCalledOnce();
  });

  // Review part B (finding 3): between the check in sendCoreMail and the callback the user can set a password; the
  // callback then takes the credential branch. With an expected kind that does not match, it sends nothing and sets
  // skipped (no error).
  test('outbox/AC-24: context invitation, account with a credential: no send, skipped, not failed', async () => {
    const { send, sendMail, sendInvitation } = fixture({ credential: true });

    const outcome = await runWithMailOutcome(() => send('abc'), 'invitation');

    expect(outcome).toMatchObject({ skipped: true, failed: false });
    expect(sendMail).not.toHaveBeenCalled();
    expect(sendInvitation).not.toHaveBeenCalled();
  });

  test('outbox/AC-24: context reset, account without a credential: no send, skipped, not failed', async () => {
    const { send, sendMail, sendInvitation } = fixture({ credential: false });

    const outcome = await runWithMailOutcome(() => send('abc'), 'reset');

    expect(outcome).toMatchObject({ skipped: true, failed: false });
    expect(sendMail).not.toHaveBeenCalled();
    expect(sendInvitation).not.toHaveBeenCalled();
  });

  test('outbox/AC-24: a matching expectation does send and leaves skipped at false', async () => {
    const invitation = fixture({ credential: false });
    const reset = fixture({ credential: true });

    const first = await runWithMailOutcome(() => invitation.send('abc'), 'invitation');
    const second = await runWithMailOutcome(() => reset.send('abc'), 'reset');

    expect([first.skipped, second.skipped]).toStrictEqual([false, false]);
    expect(invitation.sendInvitation).toHaveBeenCalledOnce();
    expect(reset.sendMail).toHaveBeenCalledOnce();
  });
});

// Spec account-module, "Invitation and mail (PR 4)": both links follow the path of the invitation screen.
async function linksFor(invitation?: string): Promise<readonly [string | undefined, string | undefined]> {
  const own = invitation === undefined ? {} : { invitation };
  const invited = fixture({ ...own, credential: false });
  const reset = fixture(own);
  await invited.send('tok en/1');
  await reset.send('tok en/1');
  const link = reset.sendMail.mock.calls[0]?.[0].text.split('\n').find((line) => line.startsWith(`${ORIGIN}/`));
  return [invited.sendInvitation.mock.calls[0]?.[0].url, link];
}

describe('account-module: the path in the links', () => {
  test('account-module/AC-23: with another invitation path the invitation link and the reset link point to it', async () => {
    expect(await linksFor('/hello/there')).toStrictEqual([
      `${ORIGIN}/hello/there?token=tok%20en%2F1`,
      `${ORIGIN}/hello/there?token=${encodeURIComponent('tok en/1')}&soort=reset`,
    ]);
  });

  test('account-module/AC-23: with the default path both links equal the links of before', async () => {
    expect(await linksFor()).toStrictEqual([
      `${ORIGIN}/uitnodiging?token=tok%20en%2F1`,
      `${ORIGIN}/uitnodiging?token=${encodeURIComponent('tok en/1')}&soort=reset`,
    ]);
  });
});

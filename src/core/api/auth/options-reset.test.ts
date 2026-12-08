import type { Pool } from 'pg';
import { describe, expect, test, vi } from 'vitest';
import * as limits from '../../shared/limits.ts';
import { unsafeCast } from '../../shared/unsafe-cast.ts';
import type { Mail } from '../mail/smtp.ts';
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

function fixture(options: { credential?: boolean; updated?: boolean; mail?: boolean } = {}): Fixture {
  const { credential = true, updated = true, mail = true } = options;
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
    'test: alleen query en connect worden gebruikt',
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
    ...(mail ? { sendMail } : {}),
  };
  const sendResetPassword = createAuthOptions(config, pool).emailAndPassword.sendResetPassword;
  type Arg = Parameters<typeof sendResetPassword>[0];
  const send = (token: string) =>
    sendResetPassword(unsafeCast<Arg>({ user: USER, url: '', token }, 'test: alleen user en token worden gelezen'));
  return { send, events, queries, sendMail, sendInvitation };
}

describe('sendResetPassword: keuze tussen resetmail en uitnodiging', () => {
  test('accounts/AC-16: RESET_LINK_TTL_SECONDS is 1 uur', () => {
    expect(resetTtl()).toBe(3600);
  });

  test('accounts/AC-16: met een credential-account: eerst de expiresAt verkorten tot de TTL, dan de resetmail met soort=reset', async () => {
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

  test('accounts/AC-16: zonder credential-account (uitnodiging): de uitnodiging van 7 dagen, geen update en geen resetmail', async () => {
    const { send, queries, sendMail, sendInvitation } = fixture({ credential: false });

    await send('abc');

    expect(sendInvitation).toHaveBeenCalledWith(expect.objectContaining({ url: `${ORIGIN}/uitnodiging?token=abc` }));
    expect(sendMail).not.toHaveBeenCalled();
    expect(queries.some((query) => /^\s*update/i.test(query.sql))).toBe(false);
  });

  // Changed by spec mail-outbox (part B, OV-13): outside a mail-outcome context the callback throws a MailSendError without
  // cause and without text of the original error (Better Auth logs at most that fixed message); inside a context it
  // resolves and the error is in the context (see the tests below).
  test('accounts/AC-16: geeft de update geen rij, dan een MailSendError en geen mail (fail-closed)', async () => {
    const { send, sendMail, sendInvitation } = fixture({ updated: false });

    const error: unknown = await send('abc').then(
      () => undefined,
      (caught: unknown) => caught,
    );

    expect(error).toBeInstanceOf(MailSendError);
    expect(error instanceof Error ? error.cause : 'geen fout').toBeUndefined();
    expect(sendMail).not.toHaveBeenCalled();
    expect(sendInvitation).not.toHaveBeenCalled();
  });

  test('accounts/AC-16: met credential maar zonder sendMail een MailSendError, geen terugval op de uitnodiging', async () => {
    const { send, sendInvitation } = fixture({ mail: false });

    const error: unknown = await send('abc').then(
      () => undefined,
      (caught: unknown) => caught,
    );

    expect(error).toBeInstanceOf(MailSendError);
    expect(sendInvitation).not.toHaveBeenCalled();
  });
});

describe('sendResetPassword binnen een mail-outcome-context (spec mail-outbox, OV-13)', () => {
  test('outbox/AC-38: een SMTP-afwijzing in de uitnodigingstak lost de callback op; de fout ligt in de context, zonder tekst', async () => {
    const { send, sendInvitation } = fixture({ credential: false });
    sendInvitation.mockRejectedValueOnce(new Error('550 rita@example.test: rejected'));

    const outcome = await runWithMailOutcome(() => send('abc'), 'invitation');

    expect(outcome.failed).toBe(true);
    expect(JSON.stringify(outcome)).not.toContain('rita@example.test');
    expect(JSON.stringify(outcome)).not.toContain('rejected');
  });

  test('outbox/AC-38: een SMTP-afwijzing in de resettak lost de callback op; de fout ligt in de context', async () => {
    const { send, sendMail } = fixture();
    sendMail.mockRejectedValueOnce(new Error('550 rita@example.test: rejected'));

    const outcome = await runWithMailOutcome(() => send('abc'), 'reset');

    expect(outcome.failed).toBe(true);
  });

  test('outbox/AC-38: de fail-closed-fouten (geen tokenrij, geen mailer) lossen ook op met de fout in de context, zonder mail', async () => {
    const noRow = fixture({ updated: false });
    const noMailer = fixture({ mail: false });

    const first = await runWithMailOutcome(() => noRow.send('abc'), 'reset');
    const second = await runWithMailOutcome(() => noMailer.send('abc'), 'reset');

    expect([first.failed, second.failed]).toStrictEqual([true, true]);
    expect(noRow.sendMail).not.toHaveBeenCalled();
    expect(noMailer.sendInvitation).not.toHaveBeenCalled();
  });

  test('outbox/AC-38: een geslaagde verzending laat de context zonder fout', async () => {
    const { send, sendMail } = fixture();

    const outcome = await runWithMailOutcome(() => send('abc'), 'reset');

    expect(outcome.failed).toBe(false);
    expect(sendMail).toHaveBeenCalledOnce();
  });

  // Review part B (finding 3): between the check in sendCoreMail and the callback the user can set a password; the
  // callback then takes the credential branch. With an expected kind that does not match, it sends nothing and sets
  // skipped (no error).
  test('outbox/AC-24: context invitation, account mét credential: geen verzending, skipped, niet failed', async () => {
    const { send, sendMail, sendInvitation } = fixture({ credential: true });

    const outcome = await runWithMailOutcome(() => send('abc'), 'invitation');

    expect(outcome).toMatchObject({ skipped: true, failed: false });
    expect(sendMail).not.toHaveBeenCalled();
    expect(sendInvitation).not.toHaveBeenCalled();
  });

  test('outbox/AC-24: context reset, account zonder credential: geen verzending, skipped, niet failed', async () => {
    const { send, sendMail, sendInvitation } = fixture({ credential: false });

    const outcome = await runWithMailOutcome(() => send('abc'), 'reset');

    expect(outcome).toMatchObject({ skipped: true, failed: false });
    expect(sendMail).not.toHaveBeenCalled();
    expect(sendInvitation).not.toHaveBeenCalled();
  });

  test('outbox/AC-24: een passende verwachting verstuurt wel en laat skipped op false', async () => {
    const invitation = fixture({ credential: false });
    const reset = fixture({ credential: true });

    const first = await runWithMailOutcome(() => invitation.send('abc'), 'invitation');
    const second = await runWithMailOutcome(() => reset.send('abc'), 'reset');

    expect([first.skipped, second.skipped]).toStrictEqual([false, false]);
    expect(invitation.sendInvitation).toHaveBeenCalledOnce();
    expect(reset.sendMail).toHaveBeenCalledOnce();
  });
});

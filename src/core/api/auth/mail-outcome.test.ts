import { describe, expect, test } from 'vitest';
import { unsafeCast } from '../../shared/unsafe-cast.ts';
import {
  captureMailError,
  type MailOutcome,
  mailMatchesExpectation,
  MailSendError,
  runWithMailOutcome,
} from './mail-outcome.ts';

// The helper around sendResetPassword (spec mail-outbox, part B, OV-13, outbox/AC-38): Better Auth logs every error the
// callback throws, and an SMTP rejection often carries the address or the envelope. Inside a context captureMailError catches
// the error and records only that there was an error; outside a context it throws a new MailSendError without cause and
// without text.
// Chosen form (the spec leaves it open): `runWithMailOutcome(work, expected)` returns `{ value, failed, skipped }`;
// `captureMailError(send)` returns void; `MailSendError` comes from this file.
// A thrown value that is not an Error (a string): what an adapter sometimes rejected with.
function nonError(): Promise<void> {
  return Promise.reject(unsafeCast<Error>('550 rita@example.test', 'test: deliberately a string instead of an Error'));
}

// The expected kind (OV-13 extended, review part B): 'invitation' or 'reset'; these tests do not touch it.
const inContext = <T>(work: () => T | Promise<T>) => runWithMailOutcome(work, 'invitation');

const SMTP_TEXT = '550 rita@example.test: rejected, relay denied for https://app.example.test/uitnodiging?token=geheim';

function smtpFailure(): Promise<void> {
  return Promise.reject(Object.assign(new Error(SMTP_TEXT), { response: SMTP_TEXT, command: 'RCPT TO' }));
}

// Everything a logger would show of an error: message, name, cause, stack and a JSON rendering.
// The file location in a stack frame carries the checkout path, which can hold one of the words below (lesson #1491).
// Only that location goes, and only on `at` lines; the header line and function names stay in the check.
function withoutFrameLocation(line: string): string {
  if (!/^\s+at /.test(line)) return line;
  const inParentheses = line.replace(/\(.+:\d+:\d+\)$/, '(<location>)');
  return inParentheses === line ? line.replace(/^(\s+at ).+:\d+:\d+$/, '$1<location>') : inParentheses;
}

function visibleText(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  const stack = (error.stack ?? '').split('\n').map(withoutFrameLocation).join('\n');
  return [error.name, error.message, String(error.cause), stack, JSON.stringify(error)].join('\n');
}

async function rejectionOf(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => undefined,
    (error: unknown) => error,
  );
}

describe('captureMailError inside a context', () => {
  test('outbox/AC-38: resolves (does not throw) and records that there was an error', async () => {
    const outcome = await inContext(() => captureMailError(smtpFailure));

    expect(outcome.failed).toBe(true);
  });

  test('outbox/AC-38: the recorded outcome holds no text, address, link or error object of the SMTP server', async () => {
    const outcome = await inContext(() => captureMailError(smtpFailure));

    const shown = JSON.stringify(outcome);
    for (const secret of ['rita@example.test', 'rejected', 'geheim', 'relay denied', 'RCPT TO']) {
      expect(shown).not.toContain(secret);
    }
    expect(Object.values(outcome).some((value) => value instanceof Error)).toBe(false);
  });

  test('outbox/AC-38: a context without a skipped send reports skipped false, also after an error', async () => {
    const fine = await inContext(() => captureMailError(() => Promise.resolve()));
    const failed = await inContext(() => captureMailError(smtpFailure));

    expect([fine.skipped, failed.skipped]).toStrictEqual([false, false]);
  });

  test('outbox/AC-38: a send without an error leaves failed at false', async () => {
    const outcome = await inContext(() => captureMailError(() => Promise.resolve()));

    expect(outcome.failed).toBe(false);
  });

  test('outbox/AC-38: a thrown value that is no Error is caught too', async () => {
    const outcome = await inContext(() => captureMailError(nonError));

    expect(outcome.failed).toBe(true);
  });

  test('outbox/AC-38: the value of the work stays available next to the outcome', async () => {
    const outcome = await inContext(async () => {
      await captureMailError(() => Promise.resolve());
      return 'done';
    });

    expect(outcome.value).toBe('done');
  });

  test('outbox/AC-38: one error in the work is enough, even when a later send succeeds', async () => {
    const outcome = await inContext(async () => {
      await captureMailError(smtpFailure);
      await captureMailError(() => Promise.resolve());
    });

    expect(outcome.failed).toBe(true);
  });

  test('outbox/AC-38: two concurrent contexts do not share their outcome', async () => {
    const [failing, fine] = await Promise.all([
      inContext(async () => {
        await new Promise((resolve) => setTimeout(resolve, 10));
        await captureMailError(smtpFailure);
      }),
      inContext(async () => {
        await captureMailError(() => new Promise<void>((resolve) => setTimeout(resolve, 30)));
      }),
    ]);

    expect([failing.failed, fine.failed]).toStrictEqual([true, false]);
  });

  test('outbox/AC-38: an error in the work itself (no mail error) passes through runWithMailOutcome unchanged', async () => {
    const error = await rejectionOf(
      inContext(() => {
        throw new Error('work failed');
      }),
    );

    expect(error).toBeInstanceOf(Error);
    expect(error instanceof Error ? error.message : '').toBe('work failed');
  });
});

// Spec eigen-account: a caller that does not expect one kind of mail leaves `expected` out. Typed here with it
// optional, so that this compiles whether or not the signature already allows it.
const withoutExpected = unsafeCast<<T>(work: () => T | Promise<T>) => Promise<MailOutcome<T>>>(
  runWithMailOutcome,
  'test: call runWithMailOutcome without its second argument',
);

describe('runWithMailOutcome without an expected mail', () => {
  test('eigen-account/AC-37: both kinds of mail match and nothing counts as skipped', async () => {
    const outcome = await withoutExpected(() => [
      mailMatchesExpectation('invitation'),
      mailMatchesExpectation('reset'),
    ]);

    expect(outcome).toStrictEqual({ value: [true, true], failed: false, skipped: false });
  });
});

describe('captureMailError outside a context', () => {
  test('outbox/AC-38: throws a MailSendError', async () => {
    const error = await rejectionOf(captureMailError(smtpFailure));

    expect(error).toBeInstanceOf(MailSendError);
  });

  test('outbox/AC-38: the MailSendError has no cause and no text of the SMTP server (message, stack, JSON)', async () => {
    const error = await rejectionOf(captureMailError(smtpFailure));

    expect(error).toBeInstanceOf(Error);
    expect(error instanceof Error ? error.cause : 'no error').toBeUndefined();
    const shown = visibleText(error);
    for (const secret of ['rita@example.test', 'rejected', 'geheim', 'relay denied', 'RCPT TO', 'token']) {
      expect(shown).not.toContain(secret);
    }
  });

  test('outbox/AC-38: a thrown value that is no Error also gives a MailSendError without that value', async () => {
    const error = await rejectionOf(captureMailError(nonError));

    expect(error).toBeInstanceOf(MailSendError);
    expect(visibleText(error)).not.toContain('rita@example.test');
  });

  test('outbox/AC-38: a successful send does not throw', async () => {
    await expect(captureMailError(() => Promise.resolve())).resolves.toBeUndefined();
  });
});

describe('MailSendError', () => {
  test('outbox/AC-38: is an Error with a fixed message without an address', () => {
    const error = new MailSendError();

    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe('MailSendError');
    expect(error.message).not.toBe('');
    expect(error.cause).toBeUndefined();
  });
});

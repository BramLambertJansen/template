import { describe, expect, test } from 'vitest';
import { unsafeCast } from '../../shared/unsafe-cast.ts';
import { captureMailError, MailSendError, runWithMailOutcome } from './mail-outcome.ts';

// The helper around sendResetPassword (spec mail-outbox, part B, OV-13, outbox/AC-38): Better Auth logs every error the
// callback throws, and an SMTP rejection often carries the address or the envelope. Inside a context captureMailError catches
// the error and records only that there was an error; outside a context it throws a new MailSendError without cause and
// without text.
// Chosen form (the spec leaves it open): `runWithMailOutcome(work, expected)` returns `{ value, failed, skipped }`;
// `captureMailError(send)` returns void; `MailSendError` comes from this file.
// A thrown value that is not an Error (a string): what an adapter sometimes rejected with.
function nonError(): Promise<void> {
  return Promise.reject(unsafeCast<Error>('550 rita@example.test', 'test: bewust een string in plaats van een Error'));
}

// The expected kind (OV-13 extended, review part B): 'invitation' or 'reset'; these tests do not touch it.
const inContext = <T>(work: () => T | Promise<T>) => runWithMailOutcome(work, 'invitation');

const SMTP_TEXT = '550 rita@example.test: rejected, relay denied for https://app.example.test/uitnodiging?token=geheim';

function smtpFailure(): Promise<void> {
  return Promise.reject(Object.assign(new Error(SMTP_TEXT), { response: SMTP_TEXT, command: 'RCPT TO' }));
}

// Everything a logger would show of an error: message, name, cause, stack and a JSON rendering.
function visibleText(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  return [error.name, error.message, String(error.cause), error.stack ?? '', JSON.stringify(error)].join('\n');
}

async function rejectionOf(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => undefined,
    (error: unknown) => error,
  );
}

describe('captureMailError binnen een context', () => {
  test('outbox/AC-38: lost op (gooit niet) en legt vast dat er een fout was', async () => {
    const outcome = await inContext(() => captureMailError(smtpFailure));

    expect(outcome.failed).toBe(true);
  });

  test('outbox/AC-38: de vastgelegde uitkomst bevat geen tekst, adres, link of fout-object van de SMTP-server', async () => {
    const outcome = await inContext(() => captureMailError(smtpFailure));

    const shown = JSON.stringify(outcome);
    for (const secret of ['rita@example.test', 'rejected', 'geheim', 'relay denied', 'RCPT TO']) {
      expect(shown).not.toContain(secret);
    }
    expect(Object.values(outcome).some((value) => value instanceof Error)).toBe(false);
  });

  test('outbox/AC-38: een context zonder overgeslagen verzending meldt skipped false, ook na een fout', async () => {
    const fine = await inContext(() => captureMailError(() => Promise.resolve()));
    const failed = await inContext(() => captureMailError(smtpFailure));

    expect([fine.skipped, failed.skipped]).toStrictEqual([false, false]);
  });

  test('outbox/AC-38: een verzending zonder fout laat failed op false', async () => {
    const outcome = await inContext(() => captureMailError(() => Promise.resolve()));

    expect(outcome.failed).toBe(false);
  });

  test('outbox/AC-38: ook een gegooide waarde die geen Error is, wordt afgevangen', async () => {
    const outcome = await inContext(() => captureMailError(nonError));

    expect(outcome.failed).toBe(true);
  });

  test('outbox/AC-38: de waarde van het werk blijft beschikbaar naast de uitkomst', async () => {
    const outcome = await inContext(async () => {
      await captureMailError(() => Promise.resolve());
      return 'klaar';
    });

    expect(outcome.value).toBe('klaar');
  });

  test('outbox/AC-38: één fout in het werk is genoeg, ook als een latere verzending slaagt', async () => {
    const outcome = await inContext(async () => {
      await captureMailError(smtpFailure);
      await captureMailError(() => Promise.resolve());
    });

    expect(outcome.failed).toBe(true);
  });

  test('outbox/AC-38: twee gelijktijdige contexten delen hun uitkomst niet', async () => {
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

  test('outbox/AC-38: een fout in het werk zelf (geen mailfout) gaat ongewijzigd door runWithMailOutcome heen', async () => {
    const error = await rejectionOf(
      inContext(() => {
        throw new Error('werk faalde');
      }),
    );

    expect(error).toBeInstanceOf(Error);
    expect(error instanceof Error ? error.message : '').toBe('werk faalde');
  });
});

describe('captureMailError buiten een context', () => {
  test('outbox/AC-38: gooit een MailSendError', async () => {
    const error = await rejectionOf(captureMailError(smtpFailure));

    expect(error).toBeInstanceOf(MailSendError);
  });

  test('outbox/AC-38: de MailSendError heeft geen cause en geen tekst van de SMTP-server (message, stack, JSON)', async () => {
    const error = await rejectionOf(captureMailError(smtpFailure));

    expect(error).toBeInstanceOf(Error);
    expect(error instanceof Error ? error.cause : 'geen fout').toBeUndefined();
    const shown = visibleText(error);
    for (const secret of ['rita@example.test', 'rejected', 'geheim', 'relay denied', 'RCPT TO', 'token']) {
      expect(shown).not.toContain(secret);
    }
  });

  test('outbox/AC-38: ook een gegooide waarde die geen Error is, geeft een MailSendError zonder die waarde', async () => {
    const error = await rejectionOf(captureMailError(nonError));

    expect(error).toBeInstanceOf(MailSendError);
    expect(visibleText(error)).not.toContain('rita@example.test');
  });

  test('outbox/AC-38: een geslaagde verzending gooit niet', async () => {
    await expect(captureMailError(() => Promise.resolve())).resolves.toBeUndefined();
  });
});

describe('MailSendError', () => {
  test('outbox/AC-38: is een Error met een vaste melding zonder adres', () => {
    const error = new MailSendError();

    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe('MailSendError');
    expect(error.message).not.toBe('');
    expect(error.cause).toBeUndefined();
  });
});

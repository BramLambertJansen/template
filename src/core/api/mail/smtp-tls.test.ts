import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { startFakeSmtp, type FakeSmtp } from '../../../../test/support/fake-smtp.ts';
import { createSmtpMailer } from './smtp.ts';

// Spec create-server, "Start-up checks for mail and environment", AC-15: the real nodemailer against a local server
// without STARTTLS.

const MAIL = { to: 'to@example.test', subject: 'TLS', text: 'body-of-the-test' };
const CONTENT_COMMANDS = /^(AUTH|MAIL|DATA)\b/i;

let server: FakeSmtp;
beforeEach(async () => {
  server = await startFakeSmtp();
});
afterEach(async () => {
  await server.close();
});

// With a login, so that a client that does not stop would send AUTH in plaintext.
function mailer(requireTls: boolean) {
  const login = ['mail-user', 'pw-'.repeat(4)].join(':');
  return createSmtpMailer(`smtp://${login}@127.0.0.1:${String(server.port)}`, 'from@example.test', { requireTls });
}

describe('create-server/AC-15: STARTTLS', () => {
  test('create-server/AC-15: with requireTls true sending fails and no AUTH, MAIL or DATA reaches the server', async () => {
    const outcome = await mailer(true)(MAIL).then(
      () => 'sent',
      () => 'failed',
    );

    expect(outcome).toBe('failed');
    // The server was reached: the failure is not a connection that never happened.
    expect(server.commands.some((line) => line.startsWith('EHLO'))).toBe(true);
    expect(server.commands.filter((line) => CONTENT_COMMANDS.test(line))).toStrictEqual([]);
    expect(server.messages).toStrictEqual([]);
  });

  // Guard: holds before the build too.
  test('create-server/AC-15: with requireTls false the same server receives the mail', async () => {
    await mailer(false)(MAIL);

    expect(server.messages).toHaveLength(1);
    expect(server.messages[0]).toContain(MAIL.text);
  });
});

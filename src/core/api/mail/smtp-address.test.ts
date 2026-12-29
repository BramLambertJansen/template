import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { z } from 'zod';
import { startFakeSmtp, type FakeSmtp } from '../../../../test/support/fake-smtp.ts';
import { createSmtpMailer } from './smtp.ts';

// Which recipient reaches the mail server: the real nodemailer against a local server.

const ENVELOPE_COMMANDS = /^(MAIL|RCPT|DATA)\b/i;

let server: FakeSmtp;
beforeEach(async () => {
  server = await startFakeSmtp();
});
afterEach(async () => {
  await server.close();
});

function send(to: string): Promise<void> {
  const mailer = createSmtpMailer(`smtp://127.0.0.1:${String(server.port)}`, 'from@example.test', {
    requireTls: false,
  });
  return mailer({ to, subject: 'Address', text: 'body-of-the-test' });
}

describe('SMTP recipient address', () => {
  test.each([
    ['a whole address in quotes', '"a@example.test"'],
    ['two at signs', 'a@b.test@c.test'],
  ])('a malformed recipient (%s) is refused and no mail reaches the server', async (_name, to) => {
    await expect(send(to)).rejects.toMatchObject({ code: 'EENVELOPE' });

    expect(server.commands.filter((line) => ENVELOPE_COMMANDS.test(line))).toStrictEqual([]);
    expect(server.messages).toStrictEqual([]);
  });

  test.each(['first+tag@example.test', "o'brien@example.test", 'Ann.Example@example.test'])(
    'the valid address %s arrives unchanged as the recipient',
    async (to) => {
      expect(z.email().safeParse(to).success).toBe(true);

      await send(to);

      expect(server.commands.filter((line) => line.startsWith('RCPT'))).toStrictEqual([`RCPT TO:<${to}>`]);
      expect(server.messages).toHaveLength(1);
    },
  );
});

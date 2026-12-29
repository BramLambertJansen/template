import { describe, expect, test, vi } from 'vitest';
import { defineAccountPaths, type AccountPaths } from '../../shared/account/paths.ts';
import type { Mail } from '../mail/smtp.ts';
import { createMailing } from './mailing.ts';

// Spec account-module, "Own account (PR 5)": both links of an email change follow the path of the confirmation screen.
const ORIGIN = 'https://app.example.test';
const USER = { name: 'Rita', email: 'rita@example.test' };
const TOKEN = 'tok en/1';

// The links of step 1 (old address) and step 2 (new address).
async function linksFor(own: Partial<AccountPaths>): Promise<readonly (string | undefined)[]> {
  const sendMail = vi.fn<(mail: Mail) => Promise<void>>(() => Promise.resolve());
  const mailing = createMailing({ origin: ORIGIN, sendMail, paths: defineAccountPaths(own) });
  await mailing?.confirmOld(USER, 'new@example.test', TOKEN);
  await mailing?.verifyNew(USER, TOKEN);
  return sendMail.mock.calls.map(([mail]) => mail.text.split('\n').find((line) => line.startsWith(`${ORIGIN}/`)));
}

describe('the links of an email change', () => {
  test('account-module/AC-25: with another emailConfirm path both links point to it', async () => {
    const link = `${ORIGIN}/profiel/e-mail?token=tok%20en%2F1`;

    expect(await linksFor({ emailConfirm: '/profiel/e-mail' })).toStrictEqual([link, link]);
  });

  test('account-module/AC-25: with the default path both links equal the links of before', async () => {
    const link = `${ORIGIN}/email-bevestigen?token=tok%20en%2F1`;

    expect(await linksFor({})).toStrictEqual([link, link]);
  });

  // A guard (spec eigen-account, OV-19): the English API path does not move the page, so sent links keep working.
  test('eigen-account/AC-55: both mails still link to the page /email-bevestigen with the token', async () => {
    const links = await linksFor({});

    expect(links).toHaveLength(2);
    for (const link of links) {
      const url = new URL(link ?? '');
      expect([url.origin, url.pathname, url.searchParams.get('token')]).toStrictEqual([
        ORIGIN,
        '/email-bevestigen',
        TOKEN,
      ]);
    }
  });
});

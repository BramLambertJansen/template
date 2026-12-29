import { invitationMailTextSets } from '../../shared/account/mail-texts.ts';
import { mailTextSets } from '../mail/texts.ts';
import { describe, expect, test } from 'vitest';
import type { AccountMailTexts } from '../../shared/account/mail-texts.ts';
import type { Invitation } from '../auth/index.ts';
import type { Mail } from '../mail/smtp.ts';
import { createInvitationMail } from './invitation-mail.ts';

// The app gives its own name; the kit mail takes it as an argument.
const APP_NAME = 'Testapp';
const INVITATION: Invitation = {
  email: 'ada@example.test',
  name: 'Ada',
  url: 'https://app.example.test/uitnodiging?token=t1',
};

// Making the mail function must succeed, then it is used.
function mailOf(texts: AccountMailTexts, invitation: Invitation = INVITATION): Mail {
  const language = { texts: mailTextSets.nl, invitationTexts: invitationMailTextSets.nl, locale: 'nl' };
  const config = { appName: APP_NAME, texts, language };
  expect(() => createInvitationMail(config)).not.toThrow();
  return createInvitationMail(config)(invitation);
}

// Invitation (spec accountbeheer) in the mail layout: subject, the spec text and the link in text and HTML.
test('invitation: subject, text and HTML with the link', () => {
  const mail = mailOf({});
  expect(mail.to).toBe('ada@example.test');
  expect(mail.subject).toBe(`Uitnodiging voor ${APP_NAME}`);
  expect(mail.text).toContain(`Je bent uitgenodigd voor ${APP_NAME}. Stel via deze link je wachtwoord in:`);
  expect(mail.text.endsWith(APP_NAME)).toBe(true);
  const snapshotText = mail.text.replace(
    `Je bent uitgenodigd voor ${APP_NAME}.`,
    'Je bent uitgenodigd voor App-template.',
  );
  expect(`${snapshotText.slice(0, -APP_NAME.length)}App-template`).toMatchSnapshot();
  expect(mail.html).toContain('href="https://app.example.test/uitnodiging?token=t1"');
  expect(mail.html).toContain('Wachtwoord instellen');
});

describe('own invitation mail texts', () => {
  test('account-module/AC-24: an overridden subject changes only the subject', () => {
    const kit = mailOf({});

    const own = mailOf({ subject: (appName) => `Welcome to ${appName}` });

    expect(kit.subject).toBe('Uitnodiging voor Testapp');
    expect(own).toStrictEqual({ ...kit, subject: 'Welcome to Testapp' });
  });

  test('account-module/AC-46: a key that the kit does not have throws with that key, before any invitation', () => {
    // Through a variable: the compiler refuses the unknown key in a literal.
    const wrong = { action: 'Openen', ondertitel: 'See you soon' };

    expect(() => createInvitationMail({ appName: APP_NAME, texts: wrong })).toThrow('ondertitel');
    expect(() => createInvitationMail({ appName: APP_NAME, texts: { action: 'Openen' } })).not.toThrow();
  });

  test('account-module/AC-47: markup in an own text stands escaped in the HTML', () => {
    const mail = mailOf({ intro: () => 'Read <b>this</b> first.' });

    expect(mail.html).toContain('Read &lt;b&gt;this&lt;/b&gt; first.');
    expect(mail.html).not.toContain('<b>');
  });
});

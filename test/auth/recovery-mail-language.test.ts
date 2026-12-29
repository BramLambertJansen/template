import { afterEach, expect, test, vi } from 'vitest';
import type { CreateAuthConfig } from '../../src/core/api/auth/index.ts';
import type { Mail } from '../../src/core/api/mail/smtp.ts';
import { UI_LANGUAGES, UI_LOCALES, type UiLanguage } from '../../src/core/shared/language.ts';

// Spec ui-language, AC-5: `admin:create` and `account:recover` send in the language of the app. Kit test: the scripts it
// guards are kit, so an update brings it to every app. Nothing is sent and no database is opened.
const { sendMail, createAuth } = vi.hoisted(() => ({
  sendMail: vi.fn<(mail: Mail) => Promise<void>>().mockResolvedValue(undefined),
  createAuth: vi.fn<(config: CreateAuthConfig) => unknown>(() => ({
    $context: Promise.resolve({}),
  })),
}));
vi.mock('../../src/core/api/auth/index.ts', () => ({ createAuth }));
vi.mock('../../src/core/api/mail/smtp.ts', () => ({ createSmtpMailer: () => sendMail }));
vi.mock('../../scripts/db/database-guard.mjs', () => ({ checkMailTarget: () => null, mailNeedsTls: () => false }));

const INVITATION = { email: 'ada@app.example.test', name: 'Ada', url: 'https://app.example.test/x?token=t' };

afterEach(() => {
  vi.doUnmock('../../src/shared/app.ts');
  vi.unstubAllEnvs();
  vi.clearAllMocks();
  vi.resetModules();
});

async function openIn(language: UiLanguage) {
  vi.resetModules();
  vi.doMock('../../src/shared/app.ts', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../src/shared/app.ts')>()),
    APP_LANGUAGE: language,
  }));
  vi.stubEnv('APP_ORIGIN', 'https://app.example.test');
  vi.stubEnv('SMTP_URL', 'smtp://mail.example.test:2525');
  vi.stubEnv('MAIL_FROM', 'no-reply@app.example.test');
  vi.stubEnv('AUTH_SECRET', 'auth-secret-for-the-test-0123456789');
  const { openRecovery } = await import('../../scripts/db/recovery-steps.mjs');
  await openRecovery({ script: 'account:recover', databaseUrls: {}, authUrl: 'postgres://auth@db.example.test/app' });
}

test.each(UI_LANGUAGES)('ui-language/AC-5: recovery passes its %s mail language to createAuth', async (language) => {
  await openIn(language);

  const { mailTextSets } = await import('../../src/core/api/mail/texts.ts');
  const { invitationMailTextSets } = await import('../../src/core/shared/account/mail-texts.ts');
  expect(createAuth).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      mailLanguage: {
        texts: mailTextSets[language],
        invitationTexts: invitationMailTextSets[language],
        locale: UI_LOCALES[language],
      },
    }),
  );
});

test.each(UI_LANGUAGES)('ui-language/AC-5: recovery sends the invitation in %s', async (language) => {
  await openIn(language);
  await createAuth.mock.calls[0]?.[0].sendInvitation(INVITATION);

  const { mailTextSets } = await import('../../src/core/api/mail/texts.ts');
  const { html = '' } = sendMail.mock.calls[0]?.[0] ?? {};
  // The words of the invitation itself may be the app's own; the language tag and the line under the button are not.
  expect(sendMail).toHaveBeenCalledOnce();
  expect(html).toContain(`<html lang="${UI_LOCALES[language]}">`);
  expect(html).toContain(mailTextSets[language].linkFallback);
});

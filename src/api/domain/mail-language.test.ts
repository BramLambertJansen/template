import { afterEach, expect, test, vi } from 'vitest';
import { UI_LANGUAGES, UI_LOCALES, type UiLanguage } from '#core/shared/language.ts';

const { runServer, createAuth } = vi.hoisted(() => ({
  runServer: vi.fn().mockResolvedValue(undefined),
  createAuth: vi.fn(() => ({ $context: Promise.resolve({}) })),
}));
vi.mock('#core/api/server.ts', () => ({ runServer }));
vi.mock('../env.ts', () => ({ appEnv: () => ({}) }));
vi.mock('#core/api/auth/index.ts', () => ({ createAuth }));
vi.mock('#core/api/mail/smtp.ts', () => ({ createSmtpMailer: () => vi.fn() }));
vi.mock('../../../scripts/db/database-guard.mjs', () => ({ checkMailTarget: () => null, mailNeedsTls: () => false }));

afterEach(() => {
  vi.doUnmock('#shared/app.ts');
  vi.unstubAllEnvs();
  vi.clearAllMocks();
  vi.resetModules();
});

function pickLanguage(language: UiLanguage): void {
  vi.resetModules();
  vi.doMock('#shared/app.ts', async (importOriginal) => ({
    ...(await importOriginal<typeof import('#shared/app.ts')>()),
    APP_LANGUAGE: language,
  }));
}

async function expectedLanguage(language: UiLanguage) {
  const { mailTextSets } = await import('#core/api/mail/texts.ts');
  const { invitationMailTextSets } = await import('#core/shared/account/mail-texts.ts');
  return {
    texts: mailTextSets[language],
    invitationTexts: invitationMailTextSets[language],
    locale: UI_LOCALES[language],
  };
}

test.each(UI_LANGUAGES)('ui-language/AC-5: the app mail configuration follows APP_LANGUAGE %s', async (language) => {
  pickLanguage(language);

  const { appMailLanguage } = await import('./mail-language.ts');
  expect(appMailLanguage).toStrictEqual(await expectedLanguage(language));
});

test.each(UI_LANGUAGES)(
  'ui-language/AC-5: the app server passes its %s mail language to runServer',
  async (language) => {
    pickLanguage(language);

    await import('../server.ts');
    expect(runServer).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ mailLanguage: await expectedLanguage(language) }),
    );
  },
);

test.each(UI_LANGUAGES)('ui-language/AC-5: recovery passes its %s mail language to createAuth', async (language) => {
  pickLanguage(language);
  vi.stubEnv('APP_ORIGIN', 'https://app.example.test');
  vi.stubEnv('SMTP_URL', 'smtp://mail.example.test:2525');
  vi.stubEnv('MAIL_FROM', 'no-reply@app.example.test');
  vi.stubEnv('AUTH_SECRET', 'auth-secret-for-the-test-0123456789');

  const { openRecovery } = await import('../../../scripts/db/recovery-steps.mjs');
  await openRecovery({ script: 'account:recover', databaseUrls: {}, authUrl: 'postgres://auth@db.example.test/app' });

  expect(createAuth).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ mailLanguage: await expectedLanguage(language) }),
  );
});

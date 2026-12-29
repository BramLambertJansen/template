import { afterEach, expect, test, vi } from 'vitest';
import { UI_LANGUAGES, UI_LOCALES, type UiLanguage } from '#core/shared/language.ts';

const { runServer } = vi.hoisted(() => ({ runServer: vi.fn().mockResolvedValue(undefined) }));
vi.mock('#core/api/server.ts', () => ({ runServer }));
vi.mock('../env.ts', () => ({ appEnv: () => ({}) }));

afterEach(() => {
  vi.doUnmock('#shared/app.ts');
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

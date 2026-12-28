import { expect, test, vi } from 'vitest';

// Spec ui-language, point 6: the app files pick their sets by APP_LANGUAGE. The words an app lays over a set are left
// out, so an app may reword any text without turning this test red.
vi.mock('#core/web/copy/override.ts', () => ({ overrideTexts: (texts: unknown) => texts }));

test.each(['en', 'nl'] as const)(
  'ui-language: the account and error texts of the app follow APP_LANGUAGE %s',
  async (language) => {
    vi.resetModules();
    vi.doMock('#shared/app.ts', () => ({ APP_NAME: 'App-template', APP_LANGUAGE: language }));
    // Loaded after the reset, so both sides hold the same functions.
    const { accountTextSets } = await import('#core/web/copy/account.ts');
    const { coreErrorTextSets } = await import('#core/web/copy/errors.ts');
    const { copy } = await import('./ui.ts');
    const { errorTexts } = await import('./errors.ts');

    expect(copy).toMatchObject(accountTextSets[language]);
    expect(errorTexts).toMatchObject(coreErrorTextSets[language]);
  },
);

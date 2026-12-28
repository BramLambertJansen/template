import { expect, test, vi } from 'vitest';

// Spec ui-language, point 6: the app files pick their sets by APP_LANGUAGE. Compared between the two picks, so the test
// holds for whatever words an app lays over the sets, and in an app on either language.
async function textsOfAnApp(language: 'en' | 'nl') {
  vi.resetModules();
  vi.doMock('#shared/app.ts', () => ({ APP_NAME: 'App-template', APP_LANGUAGE: language }));
  const { copy } = await import('./ui.ts');
  const { errorTexts } = await import('./errors.ts');
  return { login: copy.login, internalError: errorTexts.INTERNAL_ERROR };
}

test('ui-language: the account and error texts of the app follow APP_LANGUAGE', async () => {
  const english = await textsOfAnApp('en');
  const dutch = await textsOfAnApp('nl');

  expect(english.login.title).not.toBe(dutch.login.title);
  expect(english.internalError).not.toBe(dutch.internalError);
});

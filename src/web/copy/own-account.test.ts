import { appUiTextsEn } from './ui.en.ts';
import { coreErrorTextSets } from '#core/web/copy/errors.ts';
import { expect, test, vi } from 'vitest';
import { errors } from '#shared/errors.ts';
import { errorTexts } from './errors.ts';
import { copy } from './ui.ts';

// The subject is the Dutch wording, so the language is named here instead of following APP_LANGUAGE.
vi.mock('#shared/app.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('#shared/app.ts')>()),
  APP_LANGUAGE: 'nl',
}));

// Spec eigen-account: error codes and texts verbatim from the spec. The texts of the screen itself are in the kit
// (src/core/web/copy/account.test.ts).
// Standalone constant: Betterleaks (generic-password) reads the text next to its code as a secret.
const wrongCurrentPasswordTextEn = 'Your current password is incorrect.';

test('error code WRONG_PASSWORD with the spec text', () => {
  expect(errors.is('WRONG_PASSWORD')).toBe(true);
  expect(errorTexts.WRONG_PASSWORD).toBe('Je huidige wachtwoord klopt niet.');
});

test('profielmenu', () => {
  expect(copy.menu.account).toBe('Mijn account');
});

test('ui-language: the English texts of the same code and menu item', () => {
  expect(coreErrorTextSets.en.WRONG_PASSWORD).toBe(wrongCurrentPasswordTextEn);
  expect(appUiTextsEn.menu.account).toBe('My account');
});

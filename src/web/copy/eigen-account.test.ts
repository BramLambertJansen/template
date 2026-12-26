import { expect, test } from 'vitest';
import { errors } from '#shared/errors.ts';
import { errorTexts } from './errors.ts';
import { copy } from './ui.ts';

// Spec eigen-account: error codes and texts verbatim from the spec. The texts of the screen itself are in the kit
// (src/core/web/copy/account.test.ts).
test('foutcode WRONG_PASSWORD met de spectekst', () => {
  expect(errors.is('WRONG_PASSWORD')).toBe(true);
  expect(errorTexts.WRONG_PASSWORD).toBe('Je huidige wachtwoord klopt niet.');
});

test('profielmenu, paginatitel, naam en wachtwoord', () => {
  expect(copy.menu.account).toBe('Mijn account');
});

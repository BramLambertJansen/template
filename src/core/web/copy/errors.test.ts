import { describe, expect, test } from 'vitest';
import { coreErrorTexts } from './errors.ts';

// Spec account-module, "Account actions (PR 3)": the texts word for word, as they were in the app.
describe('coreErrorTexts', () => {
  test.each([
    ['ALREADY_ACTIVE', 'Dit account is al actief. Een nieuwe uitnodiging is niet nodig.'],
    ['LAST_ADMIN', 'Er moet minstens één beheerder overblijven.'],
    ['OWN_ACCOUNT', 'Dit kan niet bij je eigen account.'],
    ['ACCOUNT_INVITED', 'Dit account is nog niet actief. Nodig opnieuw uit of trek de uitnodiging in.'],
    ['ACCOUNT_BLOCKED', 'Dit account is geblokkeerd. Deblokkeer het eerst.'],
    ['ACCOUNT_DEACTIVATED', 'E-mailadres of wachtwoord klopt niet.'],
  ])('account-module/AC-33: %s has its text', (code, text) => {
    const texts: Readonly<Record<string, string>> = coreErrorTexts;

    expect(texts[code]).toBe(text);
  });
});

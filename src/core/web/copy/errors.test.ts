import { describe, expect, test } from 'vitest';
import { coreErrorTexts } from './errors.ts';

// Standalone constant: Betterleaks (generic-password) reads `WRONG_PASSWORD: '…'` as a secret.
const wrongCurrentPasswordText = 'Je huidige wachtwoord klopt niet.';

// Spec account-module, "Account actions (PR 3)": the texts word for word, as they were in the app.
describe('coreErrorTexts', () => {
  test.each([
    ['ALREADY_ACTIVE', 'Dit account is al actief. Een nieuwe uitnodiging is niet nodig.'],
    ['LAST_ADMIN', 'Er moet minstens één beheerder overblijven.'],
    ['OWN_ACCOUNT', 'Dit kan niet bij je eigen account.'],
    ['ACCOUNT_INVITED', 'Dit account is nog niet actief. Nodig opnieuw uit of trek de uitnodiging in.'],
    ['ACCOUNT_BLOCKED', 'Dit account is geblokkeerd. Deblokkeer het eerst.'],
    ['ACCOUNT_DEACTIVATED', 'E-mailadres of wachtwoord klopt niet.'],
    ['INVITATION_INVALID', 'Deze uitnodiging is verlopen of al gebruikt. Vraag een nieuwe aan.'],
    ['RESET_LINK_INVALID', 'Deze link is verlopen of al gebruikt. Vraag een beheerder om een nieuwe.'],
    ['AUTH_BUSY', 'Het lukt nu even niet. Probeer het over een minuut opnieuw.'],
    ['WRONG_PASSWORD', wrongCurrentPasswordText],
    ['SESSION_NOT_FRESH', 'Log opnieuw in om dit te wijzigen.'],
    ['EMAIL_LINK_INVALID', 'Deze link is verlopen of al gebruikt. Vraag de wijziging opnieuw aan.'],
    ['INVALID_CREDENTIALS', 'E-mailadres of wachtwoord klopt niet.'],
    ['INVALID_TOTP', 'Deze code klopt niet. Probeer het opnieuw.'],
    ['INVALID_BACKUP_CODE', 'Deze herstelcode klopt niet of is al gebruikt.'],
    ['RATE_LIMITED', 'Te veel pogingen. Probeer het over een paar minuten opnieuw.'],
    ['INTERNAL_ERROR', 'Er ging iets mis. Probeer het later opnieuw.'],
  ])('account-module/AC-33: %s has its text', (code, text) => {
    const texts: Readonly<Record<string, string>> = coreErrorTexts;

    expect(texts[code]).toBe(text);
  });
});

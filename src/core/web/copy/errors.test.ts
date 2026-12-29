import { describe, expect, test } from 'vitest';
import { coreErrorTextSets } from './errors.ts';

// Standalone constant: Betterleaks (generic-password) reads `WRONG_PASSWORD: '…'` as a secret.
const wrongCurrentPasswordText = 'Je huidige wachtwoord klopt niet.';

// Spec account-module, "Account actions (PR 3)": the texts word for word, as they were in the app.
const wrongCurrentPasswordTextEn = 'Your current password is incorrect.';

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
    const texts: Readonly<Record<string, string>> = coreErrorTextSets.nl;

    expect(texts[code]).toBe(text);
  });

  test.each([
    ['ALREADY_ACTIVE', 'This account is already active. A new invitation is not needed.'],
    ['LAST_ADMIN', 'At least one administrator must remain.'],
    ['OWN_ACCOUNT', 'You cannot do this with your own account.'],
    ['ACCOUNT_INVITED', 'This account is not active yet. Invite again or revoke the invitation.'],
    ['ACCOUNT_BLOCKED', 'This account is blocked. Unblock it first.'],
    ['ACCOUNT_DEACTIVATED', 'Email address or password is incorrect.'],
    ['INVITATION_INVALID', 'This invitation has expired or has already been used. Ask an administrator for a new one.'],
    ['RESET_LINK_INVALID', 'This link has expired or has already been used. Ask an administrator for a new one.'],
    ['AUTH_BUSY', 'This is temporarily unavailable. Try again in a minute.'],
    ['SESSION_NOT_FRESH', 'Sign in again to change this.'],
    ['EMAIL_LINK_INVALID', 'This link has expired or has already been used. Request the change again.'],
    ['INVALID_CREDENTIALS', 'Email address or password is incorrect.'],
    ['INVALID_TOTP', 'This code is incorrect. Try again.'],
    ['INVALID_BACKUP_CODE', 'This recovery code is incorrect or has already been used.'],
    ['RATE_LIMITED', 'Too many attempts. Try again in a few minutes.'],
    ['INTERNAL_ERROR', 'Something went wrong. Try again later.'],
    ['WRONG_PASSWORD', wrongCurrentPasswordTextEn],
  ])('ui-language: %s has its English text', (code, text) => {
    const texts: Readonly<Record<string, string>> = coreErrorTextSets.en;

    expect(texts[code]).toBe(text);
  });

  test.each([
    ['UPSTREAM_INVALID', 'Een externe dienst gaf een onverwacht antwoord. Probeer het later opnieuw.'],
    ['UPSTREAM_UNAVAILABLE', 'Een externe dienst is nu niet bereikbaar. Probeer het later opnieuw.'],
    ['UPSTREAM_TIMEOUT', 'Een externe dienst reageerde niet op tijd. Probeer het later opnieuw.'],
  ])('uitgaande-client/AC-16: %s has its text', (code, text) => {
    const texts: Readonly<Record<string, string>> = coreErrorTextSets.nl;

    expect(texts[code]).toBe(text);
  });
});

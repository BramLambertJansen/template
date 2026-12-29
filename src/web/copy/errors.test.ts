import { coreErrorTextSets } from '#core/web/copy/errors.ts';
import { describe, expect, test, vi } from 'vitest';
import { errors } from '#shared/errors.ts';
import { errorTexts } from './errors.ts';
import { expectAbsent } from '../../../test/support/absence.ts';

// The subject is the Dutch wording, so the language is named here instead of following APP_LANGUAGE.
vi.mock('#shared/app.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('#shared/app.ts')>()),
  APP_LANGUAGE: 'nl',
}));

describe('errorTexts', () => {
  test('every error code from the registry has a text, and there are no texts without a code', () => {
    expect(Object.keys(errorTexts).sort()).toStrictEqual([...errors.codes].sort());
  });

  test('no text names a code or is empty', () => {
    for (const [code, text] of Object.entries(errorTexts)) {
      expect(text.length, code).toBeGreaterThan(0);
      expectAbsent(text, /[A-Z]{2,}_[A-Z]/, {
        recognizes: ['OWN_ACCOUNT', 'Fout: ALREADY_EXISTS.'],
        allows: ['Dit kan niet bij je eigen account.'],
      });
    }
  });
});

// Spec accountbeheer-uitbreiding, error texts on blocking (ADR 0043): verbatim from the spec.
test('OWN_ACCOUNT, ACCOUNT_INVITED and ACCOUNT_BLOCKED have the texts from the spec', () => {
  expect(errorTexts.OWN_ACCOUNT).toBe('Dit kan niet bij je eigen account.');
  expect(errorTexts.ACCOUNT_INVITED).toBe(
    'Dit account is nog niet actief. Nodig opnieuw uit of trek de uitnodiging in.',
  );
  expect(errorTexts.ACCOUNT_BLOCKED).toBe('Dit account is geblokkeerd. Deblokkeer het eerst.');
});

// The kit e2e specs expect the text in force (errorTexts); the literals of this app are pinned here.
test('ALREADY_EXISTS and FORBIDDEN have the text of this app', () => {
  expect(errorTexts.ALREADY_EXISTS).toBe('Dit bestaat al.');
  expect(errorTexts.FORBIDDEN).toBe('Je hebt geen toegang tot deze pagina.');
});

test('ui-language: the English texts of OWN_ACCOUNT, ACCOUNT_INVITED and ACCOUNT_BLOCKED', () => {
  expect(coreErrorTextSets.en.OWN_ACCOUNT).toBe('You cannot do this with your own account.');
  expect(coreErrorTextSets.en.ACCOUNT_INVITED).toBe(
    'This account is not active yet. Invite again or revoke the invitation.',
  );
  expect(coreErrorTextSets.en.ACCOUNT_BLOCKED).toBe('This account is blocked. Unblock it first.');
});

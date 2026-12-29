import { describe, expect, test } from 'vitest';
import { invitationMailTextSets } from '#core/shared/account/mail-texts.ts';
import { validationTextSets } from '#core/shared/account/validation-texts.ts';
import { accountTextSets } from '#core/web/copy/account.ts';
import { designSystemTexts } from '#core/web/copy/design-system.ts';
import { coreErrorTextSets } from '#core/web/copy/errors.ts';
import { uiTextSets } from '#core/web/copy/ui.ts';
import { APP_LANGUAGE } from '#shared/app.ts';
import { devTextsEn } from '#web/dev/texts.en.ts';
import { errorTexts } from './errors.ts';
import { appErrorTextsEn } from './errors.en.ts';
import { appUiTextsEn } from './ui.en.ts';
import { copy, roleLabels } from './ui.ts';
import { englishViolations, texts, type Entry } from './word-list.test-helper.ts';

// The mail texts of the API are checked in test/starter/app-language-sets.test.ts.
const SHIPPED: readonly Entry[] = [
  ...texts(uiTextSets.en, 'uiTexts'),
  ...texts(accountTextSets.en, 'accountTexts'),
  ...texts(coreErrorTextSets.en, 'coreErrorTexts'),
  ...texts(validationTextSets.en, 'validationTexts'),
  ...texts(invitationMailTextSets.en, 'invitationMailTexts'),
  ...texts(designSystemTexts, 'designSystemTexts'),
  ...texts(appUiTextsEn, 'appUiTexts'),
  ...texts(appErrorTextsEn, 'appErrorTexts'),
  ...texts(devTextsEn, 'devTexts'),
];

// The texts an app wrote itself stand next to the picked set in one language: they count here when that is English.
const OWN: readonly Entry[] =
  APP_LANGUAGE === 'en'
    ? [...texts(copy, 'copy'), ...texts(roleLabels, 'roleLabels'), ...texts(errorTexts, 'errorTexts')]
    : [];

describe('ui-language/AC-8: the English word list', () => {
  test('every English set of app and core follows it', () => {
    const all = [...SHIPPED, ...OWN];

    expect(all.length).toBeGreaterThan(200);
    expect(englishViolations(all)).toStrictEqual([]);
  });

  test('self-test: it reports the labels and words to avoid, and passes the right ones', () => {
    expect(
      englishViolations([
        ['button', 'Login'],
        ['label', 'E-mail'],
        ['sentence', 'Your username is wrong.'],
        ['button', 'Submit'],
        ['heading', 'Delete Account'],
        ['good', 'Sign in'],
        ['good', 'Email address'],
        ['good', 'We sent you an email.'],
        ['good', 'Step 1 of 2: Contact'],
        ['good', 'Go to My account'],
        ['good', 'Name Z–A'],
      ]),
    ).toStrictEqual([
      'button: "login" in "Login" → sign in',
      'label: "e-mail" in "E-mail" → email',
      'sentence: "username" in "Your username is wrong." → email address',
      'button: "Submit" → "Send"',
      'heading: "Account" in "Delete Account" → sentence case, or a name for NAMES in word-list.test-helper.ts',
    ]);
  });
});

import { describe, expect, test } from 'vitest';
import { accountTextSets } from '#core/web/copy/account.ts';
import { coreErrorTextSets } from '#core/web/copy/errors.ts';
import { uiTextSets } from '#core/web/copy/ui.ts';
import { APP_LANGUAGE } from '#shared/app.ts';
import { errorTexts } from './errors.ts';
import { appErrorTextsNl } from './errors.nl.ts';
import { appUiTextsNl } from './ui.nl.ts';
import { copy, roleLabels } from './ui.ts';
import { texts, violations, type Entry, type WordList } from './word-list.test-helper.ts';

// Word list (framework §7, .claude/rules/web.md): the Dutch texts follow the same words.
// A label is an infinitive ("Annuleren", not "Annuleer"); no English words in the interface.
// A new word belongs in this list, with the right alternative.
const DUTCH: WordList = {
  labels: {
    Annuleer: 'Annuleren',
    'Sla op': 'Opslaan',
    Bewaar: 'Opslaan',
    Verwijder: 'Verwijderen',
    Verstuur: 'Versturen',
    Sluit: 'Sluiten',
    'Log in': 'Inloggen',
    'Log uit': 'Uitloggen',
    Wijzig: 'Wijzigen',
    Bevestig: 'Bevestigen',
  },
  // As pairs, not as an object: the secret scanner (Betterleaks) takes `password: '…'` for a password.
  words: [
    ['login', 'Inloggen'],
    ['logout', 'Uitloggen'],
    ['submit', 'Versturen'],
    ['cancel', 'Annuleren'],
    ['save', 'Opslaan'],
    ['email', 'E-mailadres (label) of e-mail (in een zin)'],
    ['password', 'Wachtwoord'],
    ['username', 'E-mailadres'],
  ],
};

const SHIPPED: readonly Entry[] = [
  ...texts(uiTextSets.nl, 'uiTexts'),
  ...texts(accountTextSets.nl, 'accountTexts'),
  ...texts(coreErrorTextSets.nl, 'coreErrorTexts'),
  ...texts(appUiTextsNl, 'appUiTexts'),
  ...texts(appErrorTextsNl, 'appErrorTexts'),
];

// The texts an app wrote itself stand next to the picked set in one language: they count here when that is Dutch.
const OWN: readonly Entry[] =
  APP_LANGUAGE === 'nl'
    ? [...texts(copy, 'copy'), ...texts(roleLabels, 'roleLabels'), ...texts(errorTexts, 'errorTexts')]
    : [];

describe('the Dutch word list', () => {
  test('ui-language/AC-8: every Dutch set of app and core follows it', () => {
    const all = [...SHIPPED, ...OWN];

    expect(all.length).toBeGreaterThan(50);
    expect(violations(all, DUTCH)).toStrictEqual([]);
  });

  test('self-test: it catches a known mistake', () => {
    expect(
      violations(
        [
          ['knop', 'Annuleer'],
          ['zin', 'Je login is verlopen.'],
          ['goed', 'Annuleren'],
          ['zin', 'Je e-mail is verstuurd.'],
        ],
        DUTCH,
      ),
    ).toStrictEqual(['knop: "Annuleer" → "Annuleren"', 'zin: "login" in "Je login is verlopen." → Inloggen']);
  });
});

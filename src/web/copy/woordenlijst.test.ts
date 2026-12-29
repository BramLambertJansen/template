import { describe, expect, test, vi } from 'vitest';
import { accountTextSets } from '#core/web/copy/account.ts';
import { coreErrorTextSets } from '#core/web/copy/errors.ts';
import { uiTextSets } from '#core/web/copy/ui.ts';
import { errorTexts } from './errors.ts';
import { copy, roleLabels } from './ui.ts';

// The subject is the Dutch wording, so the language is named here instead of following APP_LANGUAGE.
vi.mock('#shared/app.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('#shared/app.ts')>()),
  APP_LANGUAGE: 'nl',
}));

// Woordenlijst (framework §7, .claude/rules/web.md): all visible text is Dutch and follows the same words.
// A label is an infinitive ("Annuleren", not "Annuleer"); no English words in the interface.
// A new word belongs in this list, with the right alternative.

// A whole text that reads exactly so (buttons and menu items), and what it must say instead.
const LABELS: Readonly<Record<string, string>> = {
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
};

// A word that may appear nowhere (case-insensitive, whole word), and what it must say instead.
// As pairs, not as an object: the secret scanner (Betterleaks) takes `password: '…'` for a password.
const WORDS: readonly (readonly [string, string])[] = [
  ['login', 'Inloggen'],
  ['logout', 'Uitloggen'],
  ['submit', 'Versturen'],
  ['cancel', 'Annuleren'],
  ['save', 'Opslaan'],
  ['email', 'E-mailadres (label) of e-mail (in een zin)'],
  ['password', 'Wachtwoord'],
  ['username', 'E-mailadres'],
];

/** All texts in a copy object, with their path; functions (texts with a value) are called with a sample value. */
function texts(value: unknown, path: string): [string, string][] {
  if (typeof value === 'string') return [[path, value]];
  if (typeof value === 'function') {
    const result: unknown = Reflect.apply(value, undefined, ['voorbeeld@template.test']);
    return texts(result, `${path}()`);
  }
  if (typeof value === 'object' && value !== null)
    return Object.entries(value).flatMap(([key, child]) => texts(child, `${path}.${key}`));
  return [];
}

function violations(entries: readonly [string, string][]): string[] {
  return entries.flatMap(([path, text]) => {
    const label = LABELS[text.trim()];
    const found = label === undefined ? [] : [`${path}: "${text}" → "${label}"`];
    for (const [word, instead] of WORDS) {
      if (new RegExp(`\\b${word}\\b`, 'i').test(text)) found.push(`${path}: "${word}" in "${text}" → ${instead}`);
    }
    return found;
  });
}

describe('woordenlijst', () => {
  test('alle copy van app en core volgt de woordenlijst', () => {
    const all = [
      ...texts(copy, 'copy'),
      ...texts(roleLabels, 'roleLabels'),
      ...texts(errorTexts, 'errorTexts'),
      ...texts(uiTextSets.nl, 'uiTexts'),
      ...texts(accountTextSets.nl, 'accountTexts'),
      ...texts(coreErrorTextSets.nl, 'coreErrorTexts'),
    ];

    expect(all.length).toBeGreaterThan(50);
    expect(violations(all)).toStrictEqual([]);
  });

  test('de lijst vangt een bekende fout (zelftest)', () => {
    expect(
      violations([
        ['knop', 'Annuleer'],
        ['zin', 'Je login is verlopen.'],
        ['goed', 'Annuleren'],
        ['zin', 'Je e-mail is verstuurd.'],
      ]),
    ).toStrictEqual(['knop: "Annuleer" → "Annuleren"', 'zin: "login" in "Je login is verlopen." → Inloggen']);
  });
});

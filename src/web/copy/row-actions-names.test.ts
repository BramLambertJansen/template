import { expect, test } from 'vitest';
import { accountTextSets } from '#core/web/copy/account.ts';
import { uiTextSets } from '#core/web/copy/ui.ts';
import { appUiTextsEn } from './ui.en.ts';
import { appUiTextsNl } from './ui.nl.ts';

// Spec tabs-and-row-actions: the dots show the core text `rowActions` as their tip, so their name must start with it, or
// someone who says what they see does not reach the button.
const APP_SETS = { en: appUiTextsEn, nl: appUiTextsNl };

test.each(['en', 'nl'] as const)(
  'tabs-and-row-actions/AC-45: the names of the dots start with the tip in the language set %s',
  (language) => {
    const tip = uiTextSets[language].rowActions;
    const names = [APP_SETS[language].files.rowActions('X'), accountTextSets[language].accounts.rowActions('X')];

    expect(tip).not.toBe('');
    expect(names.map((name) => name.slice(0, tip.length))).toStrictEqual([tip, tip]);
  },
);

test('tabs-and-row-actions/AC-45: every language set is checked', () => {
  expect(Object.keys(uiTextSets).sort()).toStrictEqual(Object.keys(APP_SETS).sort());
});

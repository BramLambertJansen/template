import { DEFAULT_UI_LANGUAGE, type UiLanguage } from '../../shared/language.ts';
import type { TextsOf } from '../../shared/override-texts.ts';
import { accountTextsEn } from './account.en.ts';
import { accountTextsNl } from './account.nl.ts';

type AccountTextSet = TextsOf<typeof accountTextsEn>;

export const accountTextSets = { en: accountTextsEn, nl: accountTextsNl } as const satisfies Record<
  UiLanguage,
  AccountTextSet
>;

export const accountTexts: AccountTextSet = accountTextSets[DEFAULT_UI_LANGUAGE];

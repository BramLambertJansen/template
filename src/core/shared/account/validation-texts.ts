import { DEFAULT_UI_LANGUAGE, type UiLanguage } from '../language.ts';
import type { TextsOf } from '../override-texts.ts';
import { validationTextsEn } from './validation-texts.en.ts';
import { validationTextsNl } from './validation-texts.nl.ts';

// A full set of the validation messages of the account module.
export type ValidationTexts = TextsOf<typeof validationTextsEn>;

export const validationTextSets = { en: validationTextsEn, nl: validationTextsNl } satisfies Record<
  UiLanguage,
  ValidationTexts
>;

// The set of the exported schemas and contracts; an app gives its own to createAccountContracts.
export const validationTexts: ValidationTexts = validationTextSets[DEFAULT_UI_LANGUAGE];

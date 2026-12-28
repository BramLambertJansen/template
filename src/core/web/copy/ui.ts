import { DEFAULT_UI_LANGUAGE, type UiLanguage } from '../../shared/language.ts';
import type { TextsOf } from '../../shared/override-texts.ts';
import { uiTextsEn } from './ui.en.ts';
import { uiTextsNl } from './ui.nl.ts';

// A full set of the fixed texts of the core components.
export type UiTexts = TextsOf<typeof uiTextsEn>;

export const uiTextSets = { en: uiTextsEn, nl: uiTextsNl } as const satisfies Record<UiLanguage, UiTexts>;

// The set where no provider is (UiLanguageProvider); core components read theirs with useUiTexts().
export const uiTexts: UiTexts = uiTextSets[DEFAULT_UI_LANGUAGE];

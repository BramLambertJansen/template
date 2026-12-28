import type { CoreErrorCode } from '../../shared/errors.ts';
import { DEFAULT_UI_LANGUAGE, type UiLanguage } from '../../shared/language.ts';
import { coreErrorTextsEn } from './errors.en.ts';
import { coreErrorTextsNl } from './errors.nl.ts';

export const coreErrorTextSets = { en: coreErrorTextsEn, nl: coreErrorTextsNl } as const satisfies Record<
  UiLanguage,
  Record<CoreErrorCode, string>
>;

export const coreErrorTexts: Readonly<Record<CoreErrorCode, string>> = coreErrorTextSets[DEFAULT_UI_LANGUAGE];

import type { UiLanguage } from '#core/shared/language.ts';
import type { TextsOf } from '#core/shared/override-texts.ts';
import { APP_LANGUAGE } from '#shared/app.ts';
import { devTextsEn } from './texts.en.ts';
import { devTextsNl } from './texts.nl.ts';

const sets = { en: devTextsEn, nl: devTextsNl } satisfies Record<UiLanguage, TextsOf<typeof devTextsEn>>;

export const devTexts = sets[APP_LANGUAGE];

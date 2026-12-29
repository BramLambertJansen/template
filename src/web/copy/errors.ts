import type { UiLanguage } from '#core/shared/language.ts';
import type { TextsOf } from '#core/shared/override-texts.ts';
import { coreErrorTextSets } from '#core/web/copy/errors.ts';
import { overrideTexts } from '#core/web/copy/override.ts';
import { APP_LANGUAGE } from '#shared/app.ts';
import type { ErrorCode } from '#shared/errors.ts';
import { appErrorTextsEn } from '#web/copy/errors.en.ts';
import { appErrorTextsNl } from '#web/copy/errors.nl.ts';

// The kit texts in the language of the app (spec ui-language).
const coreErrorTexts = coreErrorTextSets[APP_LANGUAGE];
const sets = { en: appErrorTextsEn, nl: appErrorTextsNl } satisfies Record<UiLanguage, TextsOf<typeof appErrorTextsEn>>;

// Text per error code (framework §5): TypeScript requires one for every code from src/shared/errors.ts. The template's
// own codes are in errors.en.ts and errors.nl.ts; add a code of your own here, in the language of your app.
export const errorTexts = {
  ...overrideTexts(coreErrorTexts, {}),
  ...sets[APP_LANGUAGE],
} as const satisfies Record<ErrorCode, string>;

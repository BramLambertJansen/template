import { coreErrorTextSets } from '#core/web/copy/errors.ts';
import { overrideTexts } from '#core/web/copy/override.ts';
import { APP_LANGUAGE } from '#shared/app.ts';
import type { ErrorCode } from '#shared/errors.ts';

// The kit texts in the language of the app (spec ui-language).
const coreErrorTexts = coreErrorTextSets[APP_LANGUAGE];

// Text per error code (framework §5): TypeScript requires one for every code from src/shared/errors.ts. Verbatim from
// the spec where it gives a text.
export const errorTexts = {
  ...overrideTexts(coreErrorTexts, {}),
  // Spec bestandsopslag, letterlijk.
  FILE_TYPE_NOT_ALLOWED: 'Dit bestandstype is niet toegestaan.',
  FILE_TOO_LARGE: 'Dit bestand is te groot.',
  FILE_UPLOAD_INCOMPLETE: 'De upload is niet afgerond. Probeer het opnieuw.',
  FILE_LIMIT_REACHED: 'Je hebt het maximum aantal bestanden bereikt.',
} as const satisfies Record<ErrorCode, string>;

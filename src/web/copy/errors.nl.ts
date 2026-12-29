import type { TextsOf } from '#core/shared/override-texts.ts';
import type { appErrorTextsEn } from '#web/copy/errors.en.ts';

// The Dutch set. Spec bestandsopslag, letterlijk.
export const appErrorTextsNl = {
  FILE_TYPE_NOT_ALLOWED: 'Dit bestandstype is niet toegestaan.',
  FILE_TOO_LARGE: 'Dit bestand is te groot.',
  FILE_UPLOAD_INCOMPLETE: 'De upload is niet afgerond. Probeer het opnieuw.',
  FILE_LIMIT_REACHED: 'Je hebt het maximum aantal bestanden bereikt.',
} as const satisfies TextsOf<typeof appErrorTextsEn>;

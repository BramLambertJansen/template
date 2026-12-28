import type { TextsOf } from '#core/shared/override-texts.ts';
import type { devTextsEn } from './texts.en.ts';

export const devTextsNl = {
  open: 'Rol wisselen (alleen lokaal)',
  panel: 'Rol wisselen',
  title: 'Lokaal inloggen als',
  close: 'Sluiten',
} as const satisfies TextsOf<typeof devTextsEn>;

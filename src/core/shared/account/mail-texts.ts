import { DEFAULT_UI_LANGUAGE, type UiLanguage } from '../language.ts';
import type { TextOverrides, TextsOf } from '../override-texts.ts';
import { invitationMailTextsEn } from './mail-texts.en.ts';
import { invitationMailTextsNl } from './mail-texts.nl.ts';

export type InvitationMailTexts = TextsOf<typeof invitationMailTextsEn>;

export const invitationMailTextSets = { en: invitationMailTextsEn, nl: invitationMailTextsNl } satisfies Record<
  UiLanguage,
  InvitationMailTexts
>;

// The texts of the invitation mail; an app lays its own over them (src/shared/account.ts).
export const invitationMailTexts: InvitationMailTexts = invitationMailTextSets[DEFAULT_UI_LANGUAGE];
export type AccountMailTexts = TextOverrides<typeof invitationMailTextsEn>;

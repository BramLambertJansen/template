import type { InvitationMailTexts } from '../../shared/account/mail-texts.ts';
import { DEFAULT_UI_LANGUAGE, type UiLanguage } from '../../shared/language.ts';
import type { TextsOf } from '../../shared/override-texts.ts';
import { mailTextsEn } from './texts.en.ts';
import { mailTextsNl } from './texts.nl.ts';

export { invitationMailTextSets } from '../../shared/account/mail-texts.ts';

type MailTexts = TextsOf<typeof mailTextsEn>;

export const mailTextSets = { en: mailTextsEn, nl: mailTextsNl } satisfies Record<UiLanguage, MailTexts>;
export const mailTexts: MailTexts = mailTextSets[DEFAULT_UI_LANGUAGE];

export interface CoreMailLanguage {
  readonly texts: MailTexts;
  readonly locale: string;
}

export interface MailLanguage extends CoreMailLanguage {
  readonly invitationTexts: InvitationMailTexts;
}

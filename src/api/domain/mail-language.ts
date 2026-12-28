import { mailTextSets } from '#core/api/mail/texts.ts';
import { invitationMailTextSets } from '#core/shared/account/mail-texts.ts';
import { UI_LOCALES } from '#core/shared/language.ts';
import { APP_LANGUAGE } from '#shared/app.ts';

export const appMailLanguage = {
  texts: mailTextSets[APP_LANGUAGE],
  invitationTexts: invitationMailTextSets[APP_LANGUAGE],
  locale: UI_LOCALES[APP_LANGUAGE],
};

import { invitationMailTextSets, mailTextSets } from '#core/api/mail/texts.ts';
import { APP_LANGUAGE } from '#shared/app.ts';

export const appMailLanguage = {
  texts: mailTextSets[APP_LANGUAGE],
  invitationTexts: invitationMailTextSets[APP_LANGUAGE],
  // A language-only BCP 47 tag keeps the existing Dutch mail HTML at lang="nl".
  locale: APP_LANGUAGE,
};

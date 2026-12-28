import { invitationMailTexts, type AccountMailTexts } from '../../shared/account/mail-texts.ts';
import { INVITATION_TTL_SECONDS } from '../../shared/limits.ts';
import { overrideTexts } from '../../shared/override-texts.ts';
import type { Invitation } from '../auth/index.ts';
import { renderMail } from '../mail/layout.ts';
import type { Mail } from '../mail/smtp.ts';
import type { MailLanguage } from '../mail/texts.ts';

const DAY_SECONDS = 24 * 60 * 60;

// Text from the spec accountbeheer (subject "Uitnodiging voor {appnaam}"), in the mail layout of core. The own texts are
// laid over those of the kit once, when the function is made, so a wrong key stops the server at startup.
export function createInvitationMail(config: {
  readonly appName: string;
  readonly texts: AccountMailTexts;
  readonly language?: MailLanguage | undefined;
}): (invitation: Invitation) => Mail {
  const { appName, language } = config;
  const texts = overrideTexts(language?.invitationTexts ?? invitationMailTexts, config.texts);
  return ({ email, name, url }) => ({
    to: email,
    subject: texts.subject(appName),
    ...renderMail(
      {
        appName,
        greeting: texts.greeting(name),
        paragraphs: [texts.intro(appName)],
        action: { label: texts.action, url },
        closing: [texts.closing(INVITATION_TTL_SECONDS / DAY_SECONDS)],
      },
      language,
    ),
  });
}

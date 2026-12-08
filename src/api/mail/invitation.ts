import type { Invitation } from '#core/api/auth/index.ts';
import { renderMail } from '#core/api/mail/layout.ts';
import type { Mail } from '#core/api/mail/smtp.ts';
import { APP_NAME } from '#shared/app.ts';
import { INVITATION_TTL_SECONDS } from '#core/shared/limits.ts';

const DAY_SECONDS = 24 * 60 * 60;

// Text from the spec accountbeheer (subject "Uitnodiging voor {appnaam}"), in the mail layout of core.
export function invitationMail({ email, name, url }: Invitation): Mail {
  const days = String(INVITATION_TTL_SECONDS / DAY_SECONDS);
  return {
    to: email,
    subject: `Uitnodiging voor ${APP_NAME}`,
    ...renderMail({
      appName: APP_NAME,
      greeting: `Hallo ${name},`,
      paragraphs: [`Je bent uitgenodigd voor ${APP_NAME}. Stel via deze link je wachtwoord in:`],
      action: { label: 'Wachtwoord instellen', url },
      closing: [`De link werkt ${days} dagen en één keer. Verwachtte je deze mail niet, dan kun je hem negeren.`],
    }),
  };
}

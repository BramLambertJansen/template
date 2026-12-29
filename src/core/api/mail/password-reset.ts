import { RESET_LINK_TTL_SECONDS } from '../../shared/limits.ts';
import { renderMail } from './layout.ts';
import type { Mail } from './smtp.ts';
import { mailTexts, type CoreMailLanguage } from './texts.ts';

const HOUR_SECONDS = 60 * 60;

// Reset mail (spec accountbeheer-uitbreiding, table "All visible text verbatim"): an admin requested a reset link for
// an active account; the link points to the invitation screen (paths.invitation) with ?token=…&soort=reset.
export function passwordResetMail(
  input: {
    readonly appName: string;
    readonly name: string;
    readonly to: string;
    readonly url: string;
  },
  language?: CoreMailLanguage,
): Mail {
  const { appName, name, to, url } = input;
  const { greeting, passwordReset } = language?.texts ?? mailTexts;
  const hours = RESET_LINK_TTL_SECONDS / HOUR_SECONDS;
  return {
    to,
    subject: passwordReset.subject(appName),
    ...renderMail(
      {
        appName,
        greeting: greeting(name),
        paragraphs: [passwordReset.intro(hours)],
        action: { label: passwordReset.action, url },
      },
      language,
    ),
  };
}

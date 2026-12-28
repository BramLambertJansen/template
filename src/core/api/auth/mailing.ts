import type { AccountPaths } from '../../shared/account/paths.ts';
import {
  addressTakenMail,
  confirmOldAddressMail,
  emailChangedMail,
  verifyNewAddressMail,
} from '../mail/email-change.ts';
import { passwordResetMail } from '../mail/password-reset.ts';
import type { SendMail } from '../mail/smtp.ts';
import type { CoreMailLanguage } from '../mail/texts.ts';

// What an email change sends (spec eigen-account). Present as soon as AuthConfig.sendMail exists; without it
// `changeEmail` is off. Both links point to the screen of the SPA (path `emailConfirm`), which confirms with a POST
// (framework §6).

export interface MailAccount {
  readonly name: string;
  readonly email: string;
}

export interface Mailing {
  // Step 1: to the old address, with the link to step 1.
  readonly confirmOld: (user: MailAccount, newEmail: string, token: string) => Promise<void>;
  // Step 2: to the new address.
  readonly verifyNew: (user: MailAccount, token: string) => Promise<void>;
  // Neutral mail to the old address when the new one is already taken.
  readonly taken: (user: MailAccount, newEmail: string) => Promise<void>;
  // Notice to the old address after the address has changed.
  readonly changed: (user: MailAccount, newEmail: string) => Promise<void>;
  // Reset mail from an admin (spec accountbeheer-uitbreiding); url is the full link to the invitation screen, with &soort=reset.
  readonly resetPassword: (user: MailAccount, url: string) => Promise<void>;
}

export interface MailingConfig {
  readonly origin: string;
  readonly sendMail?: SendMail | undefined;
  readonly mailLanguage?: CoreMailLanguage;
  // Without it: the host name of the origin.
  readonly appName?: string | undefined;
  readonly paths: Pick<AccountPaths, 'emailConfirm'>;
}

export function createMailing(config: MailingConfig): Mailing | null {
  const { sendMail, mailLanguage } = config;
  if (sendMail === undefined) return null;
  const appName = config.appName ?? new URL(config.origin).hostname;
  const linkFor = (token: string) => `${config.origin}${config.paths.emailConfirm}?token=${encodeURIComponent(token)}`;
  return {
    confirmOld: (user, newEmail, token) =>
      sendMail(
        confirmOldAddressMail(
          { appName, name: user.name, to: user.email, newEmail, url: linkFor(token) },
          mailLanguage,
        ),
      ),
    verifyNew: (user, token) =>
      sendMail(verifyNewAddressMail({ appName, name: user.name, to: user.email, url: linkFor(token) }, mailLanguage)),
    taken: (user, newEmail) =>
      sendMail(addressTakenMail({ appName, name: user.name, to: user.email, newEmail }, mailLanguage)),
    changed: (user, newEmail) =>
      sendMail(emailChangedMail({ appName, name: user.name, to: user.email, newEmail }, mailLanguage)),
    resetPassword: (user, url) =>
      sendMail(passwordResetMail({ appName, name: user.name, to: user.email, url }, mailLanguage)),
  };
}

import { z } from 'zod';
import { MAX_EMAIL_LENGTH } from '../../shared/limits.ts';

const plainAddress = z.email().max(MAX_EMAIL_LENGTH);

// The sender of every mail (spec create-server, "Start-up checks for mail and environment"): MAIL_FROM when it is set,
// otherwise no-reply@ the host of APP_ORIGIN; null for a value that is not one plain address.
export function senderAddress(appOrigin: string, mailFrom: string | undefined): string | null {
  if (mailFrom === undefined || mailFrom === '') return `no-reply@${new URL(appOrigin).hostname}`;
  return plainAddress.safeParse(mailFrom).success ? mailFrom : null;
}

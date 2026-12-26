import { createFileRoute } from '@tanstack/react-router';
import { EmailConfirmPage } from '#core/web/account/own-account/email-confirm-page.tsx';
import { accountRoutes } from '#web/lib/account.ts';

// The link from the email change (path `emailConfirm` in src/shared/account.ts). Signed out: first log in and then
// back to this link, with the token.
export const Route = createFileRoute('/_app/email-bevestigen')({
  ...accountRoutes.emailConfirm,
  component: EmailConfirmPage,
});

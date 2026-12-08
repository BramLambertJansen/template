import { createFileRoute } from '@tanstack/react-router';
import { z } from 'zod';
import { EmailConfirmPage } from '#web/features/account/email-confirm-page.tsx';
import { guard } from '#web/lib/session.ts';

// Spec eigen-account: the link from the email change (EMAIL_CONFIRM_PATH in src/core/api/auth/mailing.ts). Anonymous:
// first log in and then back to this link, with the token.
export const Route = createFileRoute('/_app/email-bevestigen')({
  validateSearch: z.object({ token: z.string().optional().catch(undefined) }),
  beforeLoad: guard('me:update'),
  component: EmailConfirmRoute,
});

function EmailConfirmRoute() {
  return <EmailConfirmPage token={Route.useSearch().token} />;
}

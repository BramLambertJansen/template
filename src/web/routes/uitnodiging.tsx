import { createFileRoute } from '@tanstack/react-router';
import { z } from 'zod';
import { InvitationPage } from '#web/features/invitation/invitation-page.tsx';

// Public (framework §3): the link from the invitation mail and from the reset mail (`soort=reset`, spec
// accountbeheer-uitbreiding; INVITATION_PATH in src/core/api/auth/options.ts). Without or with an unknown kind: the
// invitation.
export const Route = createFileRoute('/uitnodiging')({
  validateSearch: z.object({
    token: z.string().optional().catch(undefined),
    soort: z.enum(['uitnodiging', 'reset']).optional().catch(undefined),
  }),
  component: InvitationRoute,
});

function InvitationRoute() {
  const { token, soort } = Route.useSearch();
  return <InvitationPage token={token} soort={soort ?? 'uitnodiging'} />;
}

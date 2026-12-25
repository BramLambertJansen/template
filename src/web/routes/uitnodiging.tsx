import { createFileRoute } from '@tanstack/react-router';
import { InvitationPage } from '#core/web/account/invitation/invitation-page.tsx';
import { accountRoutes } from '#web/lib/account.ts';

// Public (framework §3): the link from the invitation mail and from the reset mail (`soort=reset`).
export const Route = createFileRoute('/uitnodiging')({ ...accountRoutes.invitation, component: InvitationPage });

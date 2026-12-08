import { createFileRoute } from '@tanstack/react-router';
import { AccountPage } from '#web/features/account/account-page.tsx';
import { guard } from '#web/lib/session.ts';

// Spec eigen-account: every logged-in role; an admin without an MFA session is sent by the guard to the TOTP step
// first.
export const Route = createFileRoute('/_app/account')({ beforeLoad: guard('me:update'), component: AccountPage });

import { createFileRoute } from '@tanstack/react-router';
import { AccountPage } from '#core/web/account/own-account/account-page.tsx';
import { accountRoutes } from '#web/lib/account.ts';

// Every logged-in role (guard of the account module); an admin without an MFA session goes to the TOTP step first.
export const Route = createFileRoute('/_app/account')({ ...accountRoutes.account, component: AccountPage });

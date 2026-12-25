import { createFileRoute } from '@tanstack/react-router';
import { AccountsPage } from '#core/web/account/accounts/accounts-page.tsx';
import { accountRoutes } from '#web/lib/account.ts';

// Guard and search of the account list come from the account module (spec account-module, thin route file).
export const Route = createFileRoute('/_app/admin/accounts')({ ...accountRoutes.accounts, component: AccountsPage });

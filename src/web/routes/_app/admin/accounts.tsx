import { createFileRoute } from '@tanstack/react-router';
import { accountContracts } from '#shared/account.ts';
import { AccountsPage } from '#web/features/accounts/accounts-page.tsx';
import { guard } from '#web/lib/session.ts';

const { accountsSearch } = accountContracts;

export const Route = createFileRoute('/_app/admin/accounts')({
  // Invalid values become the default value, not an error page (spec lijstpagina); the API validates again.
  validateSearch: accountsSearch.web,
  beforeLoad: guard('accounts:read'),
  component: AccountsPage,
});

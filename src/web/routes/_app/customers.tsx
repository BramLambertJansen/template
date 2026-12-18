import { createFileRoute } from '@tanstack/react-router';
import { customersSearch } from '#shared/contracts/customers.ts';
import { CustomersPage } from '#web/features/customers/customers-page.tsx';
import { guard } from '#web/lib/session.ts';

export const Route = createFileRoute('/_app/customers')({
  // Invalid values become the default value, no error page (spec lijstpagina); the API validates again.
  validateSearch: customersSearch.web,
  beforeLoad: guard('customers:read'),
  component: CustomersPage,
});

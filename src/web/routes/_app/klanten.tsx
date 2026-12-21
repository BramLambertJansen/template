import { createFileRoute } from '@tanstack/react-router';
import { CustomersPage } from '#web/features/customers/customers-page.tsx';
import { guard } from '#web/lib/session.ts';

// Klanten (spec customers): the own customers for everyone with customers:read; RouteError as ErrorBoundary through the
// router.
export const Route = createFileRoute('/_app/klanten')({
  beforeLoad: guard('customers:read'),
  component: CustomersPage,
});

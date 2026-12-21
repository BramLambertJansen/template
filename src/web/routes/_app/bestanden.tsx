import { createFileRoute } from '@tanstack/react-router';
import { filesSearch } from '#shared/contracts/files.ts';
import { FilesPage } from '#web/features/files/files-page.tsx';
import { guard } from '#web/lib/session.ts';

// Bestanden (spec bestandsopslag): own documents for everyone with files:read; RouteError as ErrorBoundary through the
// router.
export const Route = createFileRoute('/_app/bestanden')({
  // Invalid values become the default value, not an error page (spec lijstpagina); the API validates again.
  validateSearch: filesSearch.web,
  beforeLoad: guard('files:read'),
  component: FilesPage,
});

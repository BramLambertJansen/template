import { createFileRoute } from '@tanstack/react-router';
import { filesSearch } from '#shared/contracts/files.ts';
import { FilesPage } from '#web/features/files/files-page.tsx';
import { guard } from '#web/lib/session.ts';

// Bestanden (spec bestandsopslag): own documents for everyone with files:read; RouteError as ErrorBoundary through the
// router.
export const Route = createFileRoute('/_app/bestanden')({
  // q and sort in the URL; an invalid value becomes the default, not an error page (spec bestandsopslag, part D).
  validateSearch: filesSearch.web,
  beforeLoad: guard('files:read'),
  component: FilesPage,
});

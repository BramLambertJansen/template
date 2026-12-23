import { createFileRoute } from '@tanstack/react-router';
import { filesSearch } from '#shared/contracts/files.ts';
import { FilesPage } from '#web/features/files/files-page.tsx';
import { guard } from '#web/lib/session.ts';

// Bestanden (spec bestandsopslag): own documents for everyone with files:read; RouteError as ErrorBoundary through the
// router. Search and sort are in the URL; an unknown value falls back to the default.
export const Route = createFileRoute('/_app/bestanden')({
  validateSearch: filesSearch.web,
  beforeLoad: guard('files:read'),
  component: FilesPage,
});

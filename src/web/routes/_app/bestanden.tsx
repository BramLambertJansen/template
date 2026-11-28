import { createFileRoute } from '@tanstack/react-router';
import { FilesPage } from '#web/features/files/files-page.tsx';
import { guard } from '#web/lib/session.ts';

// Bestanden (spec bestandsopslag): eigen documenten voor iedereen met files:read; RouteError als ErrorBoundary via de router.
export const Route = createFileRoute('/_app/bestanden')({ beforeLoad: guard('files:read'), component: FilesPage });

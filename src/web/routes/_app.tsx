import { createFileRoute } from '@tanstack/react-router';
import { AppLayout } from '#web/features/layout/app-layout.tsx';
import { guard } from '#web/lib/session.ts';

// All logged-in screens: guard on app.use (every role), then the shell (AppLayout). Every child route also has its own
// guard.
export const Route = createFileRoute('/_app')({ beforeLoad: guard('app.use'), component: AppLayout });

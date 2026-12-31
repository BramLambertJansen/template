import { createFileRoute } from '@tanstack/react-router';
import { z } from 'zod';
import { TrialScreen } from '#web/features/design-system/trial-screen.tsx';
import { guard } from '#web/lib/session.ts';

// The example of a work screen (spec trial-screen), behind the guard of the catalogue and in a chunk of its own.
export const Route = createFileRoute('/_app/design-system_/example')({
  beforeLoad: guard('design-system:read'),
  // `kind` is the chosen kind of product; an unknown value shows all.
  validateSearch: z.object({ kind: z.string().optional().catch(undefined) }),
  component: TrialScreen,
});

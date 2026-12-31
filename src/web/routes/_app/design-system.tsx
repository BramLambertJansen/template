import { createFileRoute } from '@tanstack/react-router';
import { z } from 'zod';
import { shellSearch } from '#core/web/lib/shell-search.ts';
import { DesignSystemPage } from '#web/features/design-system/design-system-page.tsx';
import { guard } from '#web/lib/session.ts';

// The component catalogue (framework §7, spec design-system): admins only, also in production. autoCodeSplitting
// (vite.config.ts) puts the component in its own chunk, outside the entry chunk (test/ui/bundle.test.ts, AC-6).
export const Route = createFileRoute('/_app/design-system')({
  beforeLoad: guard('design-system:read'),
  // `vak` is the open tab (spec designsystem-toolbox); an unknown value opens the first. `schil` and `items` choose the
  // shell with example navigation (spec schillen; AppLayout reads them), an unknown value falls back to the default.
  validateSearch: z.object({
    q: z.string().optional().catch(undefined),
    vak: z.string().optional().catch(undefined),
    // The page of the PagedView example.
    page: z.number().optional().catch(undefined),
    ...shellSearch,
  }),
  component: DesignSystemPage,
});

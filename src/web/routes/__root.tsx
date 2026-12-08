import { createRootRouteWithContext, Outlet } from '@tanstack/react-router';
import { lazy, Suspense } from 'react';
import { isDev } from '#core/web/lib/env.ts';
import type { RouterContext } from '#web/lib/session.ts';

// Root of the file routes (framework §5). ErrorBoundary and "not found" per route through the router (main.tsx).
// Locally every screen has the dev role switcher (ADR 0043); in the production bundle src/web/dev is empty.
const DevRoleSwitcher = isDev
  ? lazy(() => import('#web/dev/role-switcher.tsx').then((module) => ({ default: module.DevRoleSwitcher })))
  : null;

function Root() {
  return (
    <>
      <Outlet />
      {DevRoleSwitcher === null ? null : (
        <Suspense fallback={null}>
          <DevRoleSwitcher />
        </Suspense>
      )}
    </>
  );
}

export const Route = createRootRouteWithContext<RouterContext>()({ component: Root });

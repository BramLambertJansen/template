import type { QueryClient } from '@tanstack/react-query';
import { createRouter, type RouterHistory } from '@tanstack/react-router';
import { NotFound, RouteError } from '#core/web/ui/route-error.tsx';
import { routeTree } from '../routeTree.gen.ts';
import { expireSession } from './session.ts';

// The router of the app: file routes, the query client as context for the guards, and per route the same ErrorBoundary
// and "not found" (framework §5). Shared by main.tsx and the route tests.
export function createAppRouter(queryClient: QueryClient, history?: RouterHistory) {
  return createRouter({
    routeTree,
    context: { queryClient },
    defaultErrorComponent: RouteError,
    defaultNotFoundComponent: NotFound,
    defaultPreload: 'intent',
    ...(history === undefined ? {} : { history }),
  });
}

export type AppRouter = ReturnType<typeof createAppRouter>;

// 401 from a query or mutation → log in with the return path (framework §5). Only if there was a session in this tab:
// then it has expired (spec: "Je sessie is verlopen."); on a first visit the guard already redirects.
export function leaveExpiredSession(router: AppRouter): void {
  if (!expireSession(router.options.context.queryClient)) return;
  const search = { redirect: router.state.location.href, sessie: 'verlopen' } as const;
  // ignoreBlocker: a warning about unsaved changes must not keep the screen, someone else may be at the keyboard now.
  void router.navigate({ to: '/login', search, ignoreBlocker: true });
}

declare module '@tanstack/react-router' {
  interface Register {
    router: AppRouter;
  }
}

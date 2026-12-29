import { isRedirect } from '@tanstack/react-router';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { unsafeCast } from '#core/shared/unsafe-cast.ts';
import { ForbiddenError } from '#core/web/lib/guard.ts';
import { createQueryClient } from '#core/web/lib/query.ts';
import { can } from '#shared/permissions.ts';
import { roles } from '#shared/roles.ts';
import { visibleNavItems } from '#web/ui/index.ts';
import { navItems } from './nav.ts';
import { createAppRouter } from './router.ts';
import { actorFromMe } from './session.ts';

// Review 2026-12-01 (nav-permission-not-tied-to-guard): the menu item and the guard of the route are independent of
// each other. Per role from the registry: an item is visible exactly when the guards of all routes on the path (also
// the layout) let the role through. Tests the structure over navItems and the route tree, not the content; an app with
// its own items and roles stays covered.

afterEach(() => {
  vi.unstubAllGlobals();
});

function signedInAs(role: string): void {
  const me = { id: 'u1', name: 'Anna', email: 'anna@example.test', role: role };
  vi.stubGlobal(
    'fetch',
    vi.fn(() => Promise.resolve(new Response(JSON.stringify(me), { status: 200 }))),
  );
}

type GuardFn = (args: {
  readonly context: { readonly queryClient: ReturnType<typeof createQueryClient> };
  readonly location: { readonly href: string };
}) => Promise<void>;

async function guardsAllow(href: string): Promise<boolean> {
  const queryClient = createQueryClient();
  const router = createAppRouter(queryClient);
  const matches = router.matchRoutes(href);
  const leaf = matches.at(-1);
  expect(leaf?.pathname.replace(/\/$/, '') || '/', `no route for menu item ${href}`).toBe(href);
  for (const match of matches) {
    const beforeLoad = unsafeCast<GuardFn | undefined>(
      router.routesById[match.routeId].options.beforeLoad,
      'the test passes only context and location; a beforeLoad that reads more fails loudly here',
    );
    if (beforeLoad === undefined) continue;
    try {
      await beforeLoad({ context: { queryClient }, location: { href } });
    } catch (error) {
      if (error instanceof ForbiddenError || isRedirect(error)) return false;
      throw error;
    }
  }
  return true;
}

describe('menu item and route guard', () => {
  test.each(roles.names)('role %s: visible menu item = route that the guard lets through', async (role) => {
    const visible = visibleNavItems(navItems, actorFromMe({ role: role }), can).map((item) => item.href);
    const allowed: string[] = [];
    for (const item of navItems) {
      signedInAs(role);
      if (await guardsAllow(item.href)) allowed.push(item.href);
    }
    expect(allowed).toStrictEqual(visible);
  });
});

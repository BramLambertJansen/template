import {
  createMemoryHistory,
  createRootRouteWithContext,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
  useRouterState,
} from '@tanstack/react-router';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { createQueryClient } from '#core/web/lib/query.ts';
import { uiTexts } from '#core/web/copy/ui.ts';
import { ErrorTextsProvider } from '#core/web/ui/error-texts.tsx';
import { NotFound, RouteError } from '#core/web/ui/route-error.tsx';
import { can, type Permission } from '#shared/permissions.ts';
import { errorTexts } from '#web/copy/errors.ts';
import { navItems } from '#web/lib/nav.ts';
import { actorFromMe, guard, meQuery, type RouterContext } from '#web/lib/session.ts';
import {
  PageHeader,
  ShellSessionProvider,
  SidebarShell,
  ThemeScope,
  ToastProvider,
  TopbarShell,
  visibleNavItems,
  type NavItem,
} from '#web/ui/index.ts';

// Spec schillen, AC-12: two layout routes in a memory router, each with its own shell, navigation list and ThemeScope.
// It is the fixture of the recipe "A second shell" in docs/golden-path.md. The routes are in code, so routeTree, the
// catalogue and check:schillen do not see them. The theme names are fixture values: an app may remove its sample theme.

const THEME_ONE = 'fixture-one';
const THEME_TWO = 'fixture-two';

const portalItem: NavItem<Permission> = { label: 'Portal', href: '/portal', permission: 'accounts:read' };
// The navigation list of the second shell is in the test itself (recipe step 6: own export in nav.ts).
const portalNav: readonly NavItem<Permission>[] = [
  { label: 'Portal overview', href: '/portal', permission: 'accounts:read' },
  { label: 'Back to app', href: '/', permission: 'app.use' },
];

type Role = 'admin' | 'user';

interface Me {
  readonly name: string;
  readonly role: Role;
}

const useRouteKey = () =>
  useRouterState({ select: (state) => state.resolvedLocation?.pathname ?? state.location.pathname });

function FirstLayout({ me }: { readonly me: Me }) {
  const routeKey = useRouteKey();
  return (
    <ThemeScope theme={THEME_ONE}>
      <SidebarShell
        nav={visibleNavItems([...navItems, portalItem], actorFromMe(me), can)}
        userName={me.name}
        menuItems={[]}
        routeKey={routeKey}
      >
        <Outlet />
      </SidebarShell>
    </ThemeScope>
  );
}

function SecondLayout({ me }: { readonly me: Me }) {
  const routeKey = useRouteKey();
  return (
    <ThemeScope theme={THEME_TWO}>
      <TopbarShell
        nav={visibleNavItems(portalNav, actorFromMe(me), can)}
        userName={me.name}
        menuItems={[]}
        routeKey={routeKey}
      >
        <Outlet />
      </TopbarShell>
    </ThemeScope>
  );
}

function buildRouter(role: Role) {
  const queryClient = createQueryClient();
  const me = { id: 'x', name: 'Ada', email: 'ada@example.test', role: role, twoFactor: false };
  queryClient.setQueryData(meQuery.queryKey, me);

  const root = createRootRouteWithContext<RouterContext>()({ component: Outlet });
  const app = createRoute({
    getParentRoute: () => root,
    id: '_app',
    beforeLoad: guard('app.use'),
    component: () => <FirstLayout me={me} />,
  });
  const home = createRoute({
    getParentRoute: () => app,
    path: '/',
    component: () => <PageHeader title="First screen" />,
  });
  const portal = createRoute({
    getParentRoute: () => root,
    id: '_portal',
    beforeLoad: guard('accounts:read'),
    component: () => <SecondLayout me={me} />,
  });
  const portalScreen = createRoute({
    getParentRoute: () => portal,
    path: '/portal',
    component: () => <PageHeader title="Portal screen" />,
  });
  return createRouter({
    routeTree: root.addChildren([app.addChildren([home]), portal.addChildren([portalScreen])]),
    history: createMemoryHistory({ initialEntries: ['/'] }),
    context: { queryClient },
    defaultErrorComponent: RouteError,
    defaultNotFoundComponent: NotFound,
  });
}

async function open(role: Role) {
  const router = buildRouter(role);
  await act(async () => {
    await router.load();
  });
  const view = render(
    <ErrorTextsProvider texts={errorTexts}>
      <ToastProvider>
        <ShellSessionProvider>
          <RouterProvider router={router} />
        </ShellSessionProvider>
      </ToastProvider>
    </ErrorTextsProvider>,
  );
  await screen.findByRole('heading', { level: 1, name: 'First screen' });
  act(() => {
    window.dispatchEvent(new Event('offline'));
  });
  return { router, container: view.container };
}

// What must appear exactly once in each shell.
function expectSingletons() {
  expect(screen.getAllByRole('main')).toHaveLength(1);
  expect(screen.getAllByText(uiTexts.offline)).toHaveLength(1);
  expect(document.querySelectorAll('[data-toaster]')).toHaveLength(1);
  expect(document.querySelectorAll('[data-app-theme]')).toHaveLength(1);
}

const theme = () => document.querySelector('[data-app-theme]')?.getAttribute('data-app-theme');
const heading = (name: string) => screen.getByRole('heading', { level: 1, name });

// Without CSS the bottom menu of a phone is there too, with the same links (spec schillen, part D).
function linkIn(place: 'aside' | 'header', name: string): HTMLElement {
  const found = document.querySelector<HTMLElement>(place);
  if (found === null) throw new Error(`no ${place}`);
  return within(found).getByRole('link', { name });
}

beforeEach(() => {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('schillen/AC-12: two layout routes, each with its own shell', () => {
  test('schillen/AC-12: the first shell is the sidebar with theme one; there is one main, one notice, one toaster', async () => {
    const { container } = await open('admin');
    expect(container.querySelector('aside')).not.toBeNull();
    expect(within(screen.getByRole('banner')).queryByRole('navigation')).toBeNull();
    expect(theme()).toBe(THEME_ONE);
    expectSingletons();
  });

  test('schillen/AC-12: navigating to the second route switches shell and theme and puts the focus on the h1', async () => {
    const { container } = await open('admin');
    fireEvent.click(linkIn('aside', 'Portal'));
    await screen.findByRole('heading', { level: 1, name: 'Portal screen' });

    await waitFor(() => {
      expect(document.activeElement).toBe(heading('Portal screen'));
    });
    expect(container.querySelector('aside')).toBeNull();
    expect(screen.getByRole('navigation', { name: uiTexts.mainNavigation })).toBeDefined();
    expect(theme()).toBe(THEME_TWO);
    expectSingletons();
  });

  test('schillen/AC-12: and going back to the first route switches everything back and the focus is on the h1', async () => {
    const { container } = await open('admin');
    fireEvent.click(linkIn('aside', 'Portal'));
    await screen.findByRole('heading', { level: 1, name: 'Portal screen' });
    fireEvent.click(linkIn('header', 'Back to app'));
    await screen.findByRole('heading', { level: 1, name: 'First screen' });

    await waitFor(() => {
      expect(document.activeElement).toBe(heading('First screen'));
    });
    expect(container.querySelector('aside')).not.toBeNull();
    expect(theme()).toBe(THEME_ONE);
    expectSingletons();
  });

  test('schillen/AC-12: a role without accounts:read sees no link to the portal in the first shell', async () => {
    await open('user');
    expect(screen.queryByRole('link', { name: 'Portal' })).toBeNull();
    // The first shell is there; no fixed item name from the app zone (lesson #983).
    expect(document.querySelector('aside')).not.toBeNull();
  });

  test('schillen/AC-12: the guard of the second route refuses that role: no portal screen, but the refusal', async () => {
    const { router } = await open('user');
    await act(async () => {
      await router.navigate({ href: '/portal' });
    });

    expect(await screen.findByText(errorTexts.FORBIDDEN)).toBeDefined();
    expect(screen.queryByRole('heading', { name: 'Portal screen' })).toBeNull();
    expect(document.querySelector('[data-app-theme]')).toBeNull();
  });
});

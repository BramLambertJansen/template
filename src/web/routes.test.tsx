import { uiTexts } from '#core/web/copy/ui.ts';
import { copy } from '#web/copy/ui.ts';
import { QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { createQueryClient } from '#core/web/lib/query.ts';
import { ErrorTextsProvider } from '#core/web/ui/error-texts.tsx';
import { ToastProvider } from '#core/web/ui/toast.tsx';
import { errorTexts } from '#web/copy/errors.ts';
import { createAppRouter } from '#web/lib/router.ts';
import { accountPaths } from '#shared/account.ts';

// The app's file routes (routeTree.gen.ts) with the same router as main.tsx; the API is mocked here (the real flows are
// in e2e/accounts.spec.ts and e2e/start-screens.spec.ts). Spec accountbeheer: AC-1, AC-2, AC-3 (partly), AC-7; spec
// design-system: AC-1, AC-2, AC-4, AC-8.
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

// The main menu, whichever it is (menuPlace in src/web/lib/nav.ts).
const MAIN_MENU = new RegExp(`^(${uiTexts.mainMenu}|${uiTexts.mainNavigation})$`);
const mainMenu = () => screen.getAllByRole('navigation', { name: MAIN_MENU })[0];

type Me = { id: string; name: string; email: string; role: 'user' | 'admin' } | null;
type MeResult = Me | 'mfa-required';

function show(path: string, me: MeResult) {
  vi.stubGlobal('fetch', (input: string) => {
    const url = input;
    if (url.endsWith('/api/me')) {
      if (me === 'mfa-required') {
        return Promise.resolve(new Response(JSON.stringify({ code: 'MFA_REQUIRED', requestId: 'r' }), { status: 403 }));
      }
      return Promise.resolve(
        me === null
          ? new Response(JSON.stringify({ code: 'UNAUTHENTICATED', requestId: 'r' }), { status: 401 })
          : new Response(JSON.stringify(me)),
      );
    }
    const empty = { items: [], page: 1, pageSize: 25, total: { count: 0, more: false } };
    return Promise.resolve(new Response(JSON.stringify(empty)));
  });
  const queryClient = createQueryClient();
  const router = createAppRouter(queryClient, createMemoryHistory({ initialEntries: [path] }));
  render(
    <ErrorTextsProvider texts={errorTexts}>
      <QueryClientProvider client={queryClient}>
        <ToastProvider>
          <RouterProvider router={router} />
        </ToastProvider>
      </QueryClientProvider>
    </ErrorTextsProvider>,
  );
  return router;
}

const user = { id: 'u1', name: 'Anna Vaughan', email: 'anna@example.test', role: 'user' } as const;
const admin = { ...user, id: 'a1', name: 'Bea Beheer', role: 'admin' } as const;

describe('routes of the app', () => {
  test('anonymous on /: to /login, without sidebar or topbar (AC-1)', async () => {
    const router = show('/', null);

    expect((await screen.findByRole('heading', { level: 1 })).textContent).toBe(copy.login.title);
    expect(router.state.location.pathname).toBe(accountPaths.login);
    expect(router.state.location.search).toEqual({ redirect: '/' });
    expect(screen.queryByRole('navigation')).toBeNull();
    expect(screen.queryByRole('button', { name: new RegExp(`^${uiTexts.profileMenuLabel('').trim()}`) })).toBeNull();
  });

  // The kit e2e spec expects the text in force (copy); the literal of this app is pinned here.
  test('the sign-in page after an expired session says so in the text of this app', async () => {
    show(`${accountPaths.login}?sessie=verlopen`, null);

    expect(await screen.findByText(copy.login.sessionExpired)).toBeDefined();
  });

  test('user on /: Home, sidebar with only Home, profile menu on the right (AC-2)', async () => {
    show('/', user);

    expect((await screen.findByRole('heading', { level: 1 })).textContent).toBe(copy.home.title);
    const nav = mainMenu();
    // Spec bestandsopslag (files/AC-7): since part B every logged-in user also sees "Bestanden", last in
    // src/web/lib/nav.ts.
    expect(
      within(nav ?? document.body)
        .getAllByRole('link')
        .map((link) => link.textContent),
    ).toStrictEqual([copy.nav.home, copy.nav.files]);
    expect(screen.getByRole('button', { name: uiTexts.profileMenuLabel('AV') }).textContent).toBe('AV');
  });

  test('user on /admin: "You do not have access to this page." (AC-7)', async () => {
    show('/admin', user);

    expect((await screen.findByRole('alert')).textContent).toBe(errorTexts.FORBIDDEN);
  });

  test('admin on /admin: Dashboard with the link Accounts, sidebar with Home and Dashboard (AC-3)', async () => {
    show('/admin', admin);

    expect((await screen.findByRole('heading', { level: 1 })).textContent).toBe(copy.dashboard.title);
    expect(screen.getByRole('link', { name: copy.dashboard.accounts }).getAttribute('href')).toBe(
      accountPaths.accounts,
    );
    const nav = mainMenu();
    expect(
      within(nav ?? document.body)
        .getAllByRole('link')
        .map((link) => link.textContent),
    ).toStrictEqual([copy.nav.home, copy.nav.dashboard, copy.nav.files]);
  });

  test('files/AC-7: the menu item "Files" points to /bestanden, for user and admin, and the page has the title "Files"', async () => {
    for (const me of [user, admin]) {
      show('/bestanden', me);

      expect((await screen.findByRole('heading', { level: 1 })).textContent).toBe(copy.files.title);
      const nav = mainMenu();
      const link = within(nav ?? document.body).getByRole('link', { name: copy.nav.files });
      expect(link.getAttribute('href')).toBe('/bestanden');
      cleanup();
    }
  });

  test('files/AC-7: without files /bestanden shows the empty state "You have no files yet." and the button "Upload file"', async () => {
    show('/bestanden', user);

    expect(await screen.findByText(copy.files.empty)).toBeDefined();
    expect(screen.getByRole('button', { name: copy.files.upload })).toBeDefined();
  });

  test('files/AC-18: anonymous on /bestanden: to /login with redirect, without a menu', async () => {
    const router = show('/bestanden', null);

    expect((await screen.findByRole('heading', { level: 1 })).textContent).toBe(copy.login.title);
    expect(router.state.location.pathname).toBe(accountPaths.login);
    expect(router.state.location.search).toEqual({ redirect: '/bestanden' });
    expect(screen.queryByRole('link', { name: copy.nav.files })).toBeNull();
  });

  test('files/AC-18: an admin without an MFA session (MFA_REQUIRED) on /bestanden goes to sign-in, as with /admin', async () => {
    const router = show('/bestanden', 'mfa-required');

    await waitFor(() => {
      expect(router.state.location.pathname).toBe(accountPaths.login);
    });
    expect(screen.queryByRole('link', { name: copy.nav.files })).toBeNull();
  });

  test('already signed in on /login: on to the start of the role', async () => {
    const router = show(accountPaths.login, admin);

    expect((await screen.findByRole('heading', { level: 1 })).textContent).toBe(copy.dashboard.title);
    expect(router.state.location.pathname).toBe('/admin');
  });

  test('/uitnodiging without a token: one message, no form', async () => {
    show(accountPaths.invitation, null);

    expect((await screen.findByRole('alert')).textContent).toBe(errorTexts.INVITATION_INVALID);
    expect(screen.queryByLabelText(copy.invitation.passwordLabel)).toBeNull();
  });

  test('an unknown path shows "Page not found"', async () => {
    show('/does-not-exist', null);

    expect((await screen.findByRole('heading', { level: 1 })).textContent).toBe(uiTexts.notFoundTitle);
  });
});

describe('/design-system (spec design-system)', () => {
  test('AC-1: anonymous on /design-system: to /login with redirect to /design-system', async () => {
    const router = show('/design-system', null);

    await waitFor(() => {
      expect(router.state.location.pathname).toBe(accountPaths.login);
    });
    expect((await screen.findByRole('heading', { level: 1 })).textContent).toBe(copy.login.title);
    expect(router.state.location.search).toEqual({ redirect: '/design-system' });
  });

  test('AC-2: user on /design-system: "You do not have access to this page."', async () => {
    show('/design-system', user);

    expect((await screen.findByRole('alert')).textContent).toBe(errorTexts.FORBIDDEN);
    expect(screen.queryByRole('heading', { level: 1, name: copy.designSystem.title })).toBeNull();
  });

  test('design-system/AC-4: admin without an MFA session on /design-system: to sign-in, as with /admin', async () => {
    const router = show('/design-system', 'mfa-required');

    await waitFor(() => {
      expect(router.state.location.pathname).toBe(accountPaths.login);
    });
    expect((await screen.findByRole('heading', { level: 1 })).textContent).toBe(copy.login.title);
  });

  test('AC-3: admin with MFA on /design-system: heading "Design system" inside the AppShell, exactly one main', async () => {
    show('/design-system', admin);

    expect(
      await screen.findByRole('heading', { level: 1, name: copy.designSystem.title }, { timeout: 5000 }),
    ).toBeTruthy();
    expect(screen.getAllByRole('main')).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: new RegExp(`^${uiTexts.profileMenuLabel('').trim()}`) })).toHaveLength(
      1,
    );
  });

  test('web-kit-correctheid/AC-1: user on /design-system: the error message inside the shell, exactly one main', async () => {
    show('/design-system', user);

    expect((await screen.findByRole('alert')).textContent).toBe(errorTexts.FORBIDDEN);
    expect(screen.getAllByRole('button', { name: new RegExp(`^${uiTexts.profileMenuLabel('').trim()}`) })).toHaveLength(
      1,
    );
    expect(screen.getAllByRole('main')).toHaveLength(1);
  });

  test('web-kit-correctheid/AC-1: user on /email-bevestigen: the card inside the shell, exactly one main', async () => {
    show(`${accountPaths.emailConfirm}?token=abc`, user);

    await screen.findByRole('heading', { level: 1 });
    expect(screen.getAllByRole('button', { name: new RegExp(`^${uiTexts.profileMenuLabel('').trim()}`) })).toHaveLength(
      1,
    );
    expect(screen.getAllByRole('main')).toHaveLength(1);
  });

  test('design-system/AC-8: admin on the dashboard: link "Design system" to /design-system, no sidebar item', async () => {
    show('/admin', admin);

    expect((await screen.findByRole('heading', { level: 1 })).textContent).toBe(copy.dashboard.title);
    expect(screen.getByRole('link', { name: copy.dashboard.designSystem }).getAttribute('href')).toBe('/design-system');
    const nav = mainMenu();
    expect(within(nav ?? document.body).queryByRole('link', { name: copy.dashboard.designSystem })).toBeNull();
  });

  test('design-system/AC-8: a user sees no link or sidebar item "Design system" anywhere', async () => {
    show('/', user);

    expect((await screen.findByRole('heading', { level: 1 })).textContent).toBe(copy.home.title);
    expect(screen.queryByRole('link', { name: copy.dashboard.designSystem })).toBeNull();
  });
});

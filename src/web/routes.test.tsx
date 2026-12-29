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
    return Promise.resolve(new Response(JSON.stringify({ items: [], nextCursor: null })));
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

const user = { id: 'u1', name: 'Anna de Vries', email: 'anna@example.test', role: 'user' } as const;
const admin = { ...user, id: 'a1', name: 'Bea Beheer', role: 'admin' } as const;

describe('routes van de app', () => {
  test('anoniem op /: naar /login, zonder sidebar of topbar (AC-1)', async () => {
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

  test('user op /: Home, sidebar met alleen Home, profielmenu rechts (AC-2)', async () => {
    show('/', user);

    expect((await screen.findByRole('heading', { level: 1 })).textContent).toBe(copy.home.title);
    const nav = screen.getAllByRole('navigation', { name: uiTexts.mainMenu })[0];
    // Spec bestandsopslag (files/AC-7): since part B every logged-in user also sees "Bestanden", last in
    // src/web/lib/nav.ts.
    expect(
      within(nav ?? document.body)
        .getAllByRole('link')
        .map((link) => link.textContent),
    ).toStrictEqual([copy.nav.home, copy.nav.files]);
    expect(screen.getByRole('button', { name: uiTexts.profileMenuLabel('AV') }).textContent).toBe('AV');
  });

  test('user op /admin: "Je hebt geen toegang tot deze pagina." (AC-7)', async () => {
    show('/admin', user);

    expect((await screen.findByRole('alert')).textContent).toBe(errorTexts.FORBIDDEN);
  });

  test('admin op /admin: Dashboard met de link Accounts, sidebar met Home en Dashboard (AC-3)', async () => {
    show('/admin', admin);

    expect((await screen.findByRole('heading', { level: 1 })).textContent).toBe(copy.dashboard.title);
    expect(screen.getByRole('link', { name: copy.dashboard.accounts }).getAttribute('href')).toBe(
      accountPaths.accounts,
    );
    const nav = screen.getAllByRole('navigation', { name: uiTexts.mainMenu })[0];
    expect(
      within(nav ?? document.body)
        .getAllByRole('link')
        .map((link) => link.textContent),
    ).toStrictEqual([copy.nav.home, copy.nav.dashboard, copy.nav.files]);
  });

  test('files/AC-7: het menu-item "Bestanden" wijst naar /bestanden, voor user en admin, en de pagina heeft de titel "Bestanden"', async () => {
    for (const me of [user, admin]) {
      show('/bestanden', me);

      expect((await screen.findByRole('heading', { level: 1 })).textContent).toBe(copy.files.title);
      const nav = screen.getAllByRole('navigation', { name: uiTexts.mainMenu })[0];
      const link = within(nav ?? document.body).getByRole('link', { name: copy.nav.files });
      expect(link.getAttribute('href')).toBe('/bestanden');
      cleanup();
    }
  });

  test('files/AC-7: zonder bestanden toont /bestanden de lege staat "Je hebt nog geen bestanden." en de knop "Bestand uploaden"', async () => {
    show('/bestanden', user);

    expect(await screen.findByText(copy.files.empty)).toBeDefined();
    expect(screen.getByRole('button', { name: copy.files.upload })).toBeDefined();
  });

  test('files/AC-18: anoniem op /bestanden: naar /login met redirect, zonder menu', async () => {
    const router = show('/bestanden', null);

    expect((await screen.findByRole('heading', { level: 1 })).textContent).toBe(copy.login.title);
    expect(router.state.location.pathname).toBe(accountPaths.login);
    expect(router.state.location.search).toEqual({ redirect: '/bestanden' });
    expect(screen.queryByRole('link', { name: copy.nav.files })).toBeNull();
  });

  test('files/AC-18: een admin zonder MFA-sessie (MFA_REQUIRED) op /bestanden gaat naar inloggen, zoals bij /admin', async () => {
    const router = show('/bestanden', 'mfa-required');

    await waitFor(() => {
      expect(router.state.location.pathname).toBe(accountPaths.login);
    });
    expect(screen.queryByRole('link', { name: copy.nav.files })).toBeNull();
  });

  test('al ingelogd op /login: door naar de start van de rol', async () => {
    const router = show(accountPaths.login, admin);

    expect((await screen.findByRole('heading', { level: 1 })).textContent).toBe(copy.dashboard.title);
    expect(router.state.location.pathname).toBe('/admin');
  });

  test('/uitnodiging zonder token: één melding, geen formulier', async () => {
    show(accountPaths.invitation, null);

    expect((await screen.findByRole('alert')).textContent).toBe(errorTexts.INVITATION_INVALID);
    expect(screen.queryByLabelText(copy.invitation.passwordLabel)).toBeNull();
  });

  test('een onbekend pad toont "Pagina niet gevonden"', async () => {
    show('/bestaat-niet', null);

    expect((await screen.findByRole('heading', { level: 1 })).textContent).toBe(uiTexts.notFoundTitle);
  });
});

describe('/design-system (spec design-system)', () => {
  test('AC-1: anoniem op /design-system: naar /login met redirect naar /design-system', async () => {
    const router = show('/design-system', null);

    await waitFor(() => {
      expect(router.state.location.pathname).toBe(accountPaths.login);
    });
    expect((await screen.findByRole('heading', { level: 1 })).textContent).toBe(copy.login.title);
    expect(router.state.location.search).toEqual({ redirect: '/design-system' });
  });

  test('AC-2: user op /design-system: "Je hebt geen toegang tot deze pagina."', async () => {
    show('/design-system', user);

    expect((await screen.findByRole('alert')).textContent).toBe(errorTexts.FORBIDDEN);
    expect(screen.queryByRole('heading', { level: 1, name: copy.designSystem.title })).toBeNull();
  });

  test('design-system/AC-4: admin zonder MFA-sessie op /design-system: naar inloggen, zoals bij /admin', async () => {
    const router = show('/design-system', 'mfa-required');

    await waitFor(() => {
      expect(router.state.location.pathname).toBe(accountPaths.login);
    });
    expect((await screen.findByRole('heading', { level: 1 })).textContent).toBe(copy.login.title);
  });

  test('AC-3: admin met MFA op /design-system: kop "Design system" binnen de AppShell, precies één main', async () => {
    show('/design-system', admin);

    expect(
      await screen.findByRole('heading', { level: 1, name: copy.designSystem.title }, { timeout: 5000 }),
    ).toBeTruthy();
    expect(screen.getAllByRole('main')).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: new RegExp(`^${uiTexts.profileMenuLabel('').trim()}`) })).toHaveLength(
      1,
    );
  });

  test('web-kit-correctheid/AC-1: user op /design-system: de foutmelding binnen de schil, precies één main', async () => {
    show('/design-system', user);

    expect((await screen.findByRole('alert')).textContent).toBe(errorTexts.FORBIDDEN);
    expect(screen.getAllByRole('button', { name: new RegExp(`^${uiTexts.profileMenuLabel('').trim()}`) })).toHaveLength(
      1,
    );
    expect(screen.getAllByRole('main')).toHaveLength(1);
  });

  test('web-kit-correctheid/AC-1: user op /email-bevestigen: de kaart binnen de schil, precies één main', async () => {
    show(`${accountPaths.emailConfirm}?token=abc`, user);

    await screen.findByRole('heading', { level: 1 });
    expect(screen.getAllByRole('button', { name: new RegExp(`^${uiTexts.profileMenuLabel('').trim()}`) })).toHaveLength(
      1,
    );
    expect(screen.getAllByRole('main')).toHaveLength(1);
  });

  test('design-system/AC-8: admin op het dashboard: link "Design system" naar /design-system, geen sidebar-item', async () => {
    show('/admin', admin);

    expect((await screen.findByRole('heading', { level: 1 })).textContent).toBe(copy.dashboard.title);
    expect(screen.getByRole('link', { name: copy.dashboard.designSystem }).getAttribute('href')).toBe('/design-system');
    const nav = screen.getAllByRole('navigation', { name: uiTexts.mainMenu })[0];
    expect(within(nav ?? document.body).queryByRole('link', { name: copy.dashboard.designSystem })).toBeNull();
  });

  test('design-system/AC-8: een user ziet nergens een link of sidebar-item "Design system"', async () => {
    show('/', user);

    expect((await screen.findByRole('heading', { level: 1 })).textContent).toBe(copy.home.title);
    expect(screen.queryByRole('link', { name: copy.dashboard.designSystem })).toBeNull();
  });
});

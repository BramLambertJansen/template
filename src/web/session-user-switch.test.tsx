import { focusManager, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { createQueryClient } from '#core/web/lib/query.ts';
import { ErrorTextsProvider } from '#core/web/ui/error-texts.tsx';
import { ToastProvider } from '#core/web/ui/toast.tsx';
import { errorTexts } from '#web/copy/errors.ts';
import { createAppRouter } from '#web/lib/router.ts';

// Another tab signs in as someone else (shared cookie): nothing of the previous user may stay in this tab.
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  focusManager.setFocused(undefined);
});

const ANNA = { id: 'u1', name: 'Anna', email: 'anna@x.test', role: 'user', twoFactor: false };

async function show(path: string, first: typeof ANNA) {
  let me = first;
  let secondStepMissing = false;
  let meCalls = 0;
  vi.stubGlobal('fetch', (url: string) => {
    const json = (status: number, body: unknown) => Promise.resolve(new Response(JSON.stringify(body), { status }));
    if (url.startsWith('/api/health')) return json(200, {});
    if (url.startsWith('/api/me/sessions')) return json(200, { items: [] });
    if (url.startsWith('/api/accounts')) {
      if (me.role !== 'admin') return json(403, { code: 'FORBIDDEN' });
      return json(200, { items: [], nextCursor: null });
    }
    meCalls += 1;
    if (secondStepMissing) return json(403, { code: 'MFA_REQUIRED' });
    return json(200, me);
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
  await screen.findByRole('heading', { level: 1 });
  const refetchMe = () => act(() => queryClient.refetchQueries({ queryKey: ['me'], exact: true }));
  const loseSecondStep = () => {
    secondStepMissing = true;
  };
  return {
    loseSecondStep,
    queryClient,
    router,
    meCalls: () => meCalls,
    become: async (next: typeof ANNA) => {
      me = next;
      await refetchMe();
    },
    becomeAdminWithoutSecondStep: async () => {
      loseSecondStep();
      await refetchMe();
    },
  };
}

async function typeName() {
  const naam = await screen.findByRole<HTMLInputElement>('textbox', { name: 'Naam' });
  fireEvent.change(naam, { target: { value: 'Half getypt' } });
  return naam;
}

test('een ander id wist de gecachete gegevens en het getypte formulier', async () => {
  const tab = await show('/account', ANNA);
  await typeName();
  tab.queryClient.setQueryData(['accounts', 'list'], { private: 'Anna' });
  await act(() =>
    tab.queryClient
      .getMutationCache()
      .build(tab.queryClient, { mutationFn: () => Promise.resolve('Anna') })
      .execute(undefined),
  );

  await tab.become({ ...ANNA, id: 'u2', name: 'Bert' });

  await waitFor(() => {
    expect(screen.getByRole<HTMLInputElement>('textbox', { name: 'Naam' }).value).toBe('Bert');
  });
  expect(tab.queryClient.getQueryData(['accounts', 'list'])).toBeUndefined();
  expect(tab.queryClient.getMutationCache().getAll()).toHaveLength(0);
});

// /me then answers MFA_REQUIRED instead of another id, so there is no id to compare (#1657).
test('een beheerder zonder tweede stap: de gegevens van de vorige gebruiker zijn weg en de tab gaat naar inloggen', async () => {
  const tab = await show('/account', ANNA);
  await typeName();
  await screen.findByRole('button', { name: 'Profielmenu A' });
  tab.queryClient.setQueryData(['accounts', 'list'], { private: 'Anna' });

  await tab.becomeAdminWithoutSecondStep();

  await waitFor(() => {
    expect(tab.router.state.location.pathname).toBe('/login');
  });
  expect(await screen.findByLabelText('Wachtwoord')).toBeDefined();
  expect(screen.queryByRole('textbox', { name: 'Naam' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Profielmenu A' })).toBeNull();
  expect(tab.queryClient.getQueryData(['accounts', 'list'])).toBeUndefined();
  expect(tab.queryClient.getQueryData(['me'])).toBeUndefined();
  expect(tab.router.state.location.search).toEqual({ redirect: '/account', sessie: 'verlopen' });
});

test('een beheerder zonder tweede stap: ook een scherm met niet-opgeslagen wijzigingen gaat naar inloggen', async () => {
  const tab = await show('/account', ANNA);
  await typeName();
  // What UnsavedChangesGuard does through useBlocker: every ordinary navigation is stopped.
  const blocker = vi.fn(() => true);
  tab.router.history.block({ blockerFn: blocker, enableBeforeUnload: false });
  // Not awaited: a stopped navigation never settles.
  void tab.router.navigate({ to: '/' });
  await waitFor(() => {
    expect(blocker).toHaveBeenCalledTimes(1);
  });
  expect(tab.router.state.location.pathname).toBe('/account');

  await tab.becomeAdminWithoutSecondStep();

  await waitFor(() => {
    expect(tab.router.state.location.pathname).toBe('/login');
  });
  expect(screen.queryByRole('textbox', { name: 'Naam' })).toBeNull();
});

test('een beheerder zonder tweede stap: een klik naar een ander scherm houdt dat scherm als terugkeeradres', async () => {
  const tab = await show('/account', ANNA);
  await tab.queryClient.invalidateQueries({ queryKey: ['me'], exact: true, refetchType: 'none' });
  tab.loseSecondStep();

  await act(() => tab.router.navigate({ to: '/bestanden' }));

  await screen.findByLabelText('Wachtwoord');
  expect(tab.router.state.location.search).toEqual({ redirect: '/bestanden', sessie: 'verlopen' });
});

test('hetzelfde id (naam gewijzigd) wist niets', async () => {
  const tab = await show('/account', ANNA);
  const naam = await typeName();
  tab.queryClient.setQueryData(['accounts', 'list'], { private: 'Anna' });

  await tab.become({ ...ANNA, name: 'Anna de Vries' });

  await screen.findByRole('button', { name: 'Profielmenu AV' });
  expect(screen.getByRole('textbox', { name: 'Naam' })).toBe(naam);
  expect(naam.value).toBe('Half getypt');
  expect(tab.queryClient.getQueryData(['accounts', 'list'])).toStrictEqual({ private: 'Anna' });
});

test('een beheerder die door een gewone gebruiker wordt vervangen, krijgt op /admin/accounts geen toegang', async () => {
  const tab = await show('/admin/accounts', { ...ANNA, role: 'admin', twoFactor: true });
  await screen.findByRole('button', { name: 'Account uitnodigen' });

  await tab.become({ ...ANNA, id: 'u2', name: 'Bert' });

  // The route guard's view, not a failed list: the whole screen is gone.
  await waitFor(() => {
    expect(screen.queryByRole('button', { name: 'Account uitnodigen' })).toBeNull();
  });
  expect((await screen.findByRole('alert')).textContent).toBe(errorTexts.FORBIDDEN);
  expect(screen.queryByRole('button', { name: 'Opnieuw proberen' })).toBeNull();
});

test('terugkeren naar het tabblad haalt me meteen opnieuw op, ook binnen de staleTime', async () => {
  const tab = await show('/account', ANNA);
  const before = tab.meCalls();
  act(() => {
    focusManager.setFocused(false);
    focusManager.setFocused(true);
  });
  await waitFor(() => {
    expect(tab.meCalls()).toBeGreaterThan(before);
  });
});

import { focusManager, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { createQueryClient } from '#core/web/lib/query.ts';
import { ErrorTextsProvider } from '#core/web/ui/error-texts.tsx';
import { ToastProvider } from '#core/web/ui/toast.tsx';
import { errorTexts } from '#web/copy/errors.ts';
import { createAppRouter } from '#web/lib/router.ts';
import { expireSession } from '#web/lib/session.ts';

// Another tab signs in as someone else (shared cookie): nothing of the previous user may stay in this tab.
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  focusManager.setFocused(undefined);
});

const ANNA = { id: 'u1', name: 'Anna', email: 'anna@x.test', role: 'user', twoFactor: false };

async function show(path: string, first: typeof ANNA) {
  let me: typeof ANNA | null = first;
  let meCalls = 0;
  vi.stubGlobal('fetch', (url: string) => {
    const json = (status: number, body: unknown) => Promise.resolve(new Response(JSON.stringify(body), { status }));
    if (url.startsWith('/api/health')) return json(200, {});
    if (url.startsWith('/api/me/sessions')) return json(200, { items: [] });
    if (url.startsWith('/api/accounts')) {
      if (me?.role !== 'admin') return json(403, { code: 'FORBIDDEN' });
      return json(200, { items: [], nextCursor: null });
    }
    meCalls += 1;
    return me === null ? json(403, { code: 'MFA_REQUIRED' }) : json(200, me);
  });
  // Wired as in main.tsx.
  const queryClient = createQueryClient({
    onUnauthenticated: () => {
      if (!expireSession(queryClient)) return;
      void router.navigate({ to: '/login', search: { redirect: router.state.location.href, sessie: 'verlopen' } });
    },
  });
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
  return {
    queryClient,
    router,
    meCalls: () => meCalls,
    become: async (next: typeof ANNA | null) => {
      me = next;
      await act(() => queryClient.refetchQueries({ queryKey: ['me'], exact: true }));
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

test('een beheerder zonder tweede stap (MFA_REQUIRED) wist de gegevens van de vorige gebruiker en gaat naar inloggen', async () => {
  const tab = await show('/account', ANNA);
  await typeName();
  tab.queryClient.setQueryData(['accounts', 'list'], { private: 'Anna' });

  await tab.become(null);

  await waitFor(() => {
    expect(tab.router.state.location.pathname).toBe('/login');
  });
  expect(await screen.findByLabelText('E-mailadres')).toBeDefined();
  expect(screen.queryByDisplayValue('Half getypt')).toBeNull();
  expect(screen.queryByRole('button', { name: /Profielmenu/ })).toBeNull();
  expect(tab.queryClient.getQueryData(['me'])).toBeUndefined();
  expect(tab.queryClient.getQueryData(['accounts', 'list'])).toBeUndefined();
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

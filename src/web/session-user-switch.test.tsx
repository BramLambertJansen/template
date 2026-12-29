import { uiTexts } from '#core/web/copy/ui.ts';
import { copy } from '#web/copy/ui.ts';
import { focusManager, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { createQueryClient } from '#core/web/lib/query.ts';
import { ErrorTextsProvider } from '#core/web/ui/error-texts.tsx';
import { ToastProvider } from '#core/web/ui/toast.tsx';
import { errorTexts } from '#web/copy/errors.ts';
import { createAppRouter } from '#web/lib/router.ts';
import { accountPaths } from '#shared/account.ts';

// Another tab signs in as someone else (shared cookie): nothing of the previous user may stay in this tab.
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  focusManager.setFocused(undefined);
});

const ANNA = { id: 'u1', name: 'Anna', email: 'anna@x.test', role: 'user', twoFactor: false };

async function show(path: string, first: typeof ANNA) {
  let me = first;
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
  return {
    queryClient,
    meCalls: () => meCalls,
    become: async (next: typeof ANNA) => {
      me = next;
      await act(() => queryClient.refetchQueries({ queryKey: ['me'], exact: true }));
    },
  };
}

async function typeName() {
  const naam = await screen.findByRole<HTMLInputElement>('textbox', { name: copy.account.name.label });
  fireEvent.change(naam, { target: { value: 'Half getypt' } });
  return naam;
}

test('een ander id wist de gecachete gegevens en het getypte formulier', async () => {
  const tab = await show(accountPaths.account, ANNA);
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
    expect(screen.getByRole<HTMLInputElement>('textbox', { name: copy.account.name.label }).value).toBe('Bert');
  });
  expect(tab.queryClient.getQueryData(['accounts', 'list'])).toBeUndefined();
  expect(tab.queryClient.getMutationCache().getAll()).toHaveLength(0);
});

test('hetzelfde id (naam gewijzigd) wist niets', async () => {
  const tab = await show(accountPaths.account, ANNA);
  const naam = await typeName();
  tab.queryClient.setQueryData(['accounts', 'list'], { private: 'Anna' });

  await tab.become({ ...ANNA, name: 'Anna de Vries' });

  await screen.findByRole('button', { name: uiTexts.profileMenuLabel('AV') });
  expect(screen.getByRole('textbox', { name: copy.account.name.label })).toBe(naam);
  expect(naam.value).toBe('Half getypt');
  expect(tab.queryClient.getQueryData(['accounts', 'list'])).toStrictEqual({ private: 'Anna' });
});

test('een beheerder die door een gewone gebruiker wordt vervangen, krijgt op /admin/accounts geen toegang', async () => {
  const tab = await show(accountPaths.accounts, { ...ANNA, role: 'admin', twoFactor: true });
  await screen.findByRole('button', { name: copy.accounts.invite });

  await tab.become({ ...ANNA, id: 'u2', name: 'Bert' });

  // The route guard's view, not a failed list: the whole screen is gone.
  await waitFor(() => {
    expect(screen.queryByRole('button', { name: copy.accounts.invite })).toBeNull();
  });
  expect((await screen.findByRole('alert')).textContent).toBe(errorTexts.FORBIDDEN);
  expect(screen.queryByRole('button', { name: uiTexts.retry })).toBeNull();
});

test('terugkeren naar het tabblad haalt me meteen opnieuw op, ook binnen de staleTime', async () => {
  const tab = await show(accountPaths.account, ANNA);
  const before = tab.meCalls();
  act(() => {
    focusManager.setFocused(false);
    focusManager.setFocused(true);
  });
  await waitFor(() => {
    expect(tab.meCalls()).toBeGreaterThan(before);
  });
});

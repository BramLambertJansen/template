import { uiTexts } from '#core/web/copy/ui.ts';
import { copy } from '#web/copy/ui.ts';
import { QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, expect, test, vi } from 'vitest';
import { accountPaths } from '#shared/account.ts';
import { ApiError } from '#core/web/lib/api-client.ts';
import { createQueryClient } from '#core/web/lib/query.ts';
import { ErrorTextsProvider } from '#core/web/ui/error-texts.tsx';
import { ToastProvider } from '#core/web/ui/toast.tsx';
import { errorTexts } from '#web/copy/errors.ts';
import { createAppRouter, leaveExpiredSession } from '#web/lib/router.ts';

// jsdom lacks the native dialog methods that the warning about unsaved changes uses.
const originalShow = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'showModal');
const originalClose = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'close');
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function showModal() {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function close() {
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  };
});
afterAll(() => {
  if (originalShow === undefined) Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal');
  else Object.defineProperty(HTMLDialogElement.prototype, 'showModal', originalShow);
  if (originalClose === undefined) Reflect.deleteProperty(HTMLDialogElement.prototype, 'close');
  else Object.defineProperty(HTMLDialogElement.prototype, 'close', originalClose);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const ANNA = { id: 'u1', name: 'Anna', email: 'anna@x.test', role: 'admin', twoFactor: true };
const FORM_PAGE = '/design-system?vak=patronen';

// The example with UnsavedChangesGuard, with typed text in it, on a screen where the warning demonstrably works.
async function showTypedForm() {
  let expired = false;
  vi.stubGlobal('fetch', (url: string) => {
    const json = (status: number, body: unknown) => Promise.resolve(new Response(JSON.stringify(body), { status }));
    if (url.startsWith('/api/health')) return json(200, {});
    return expired ? json(401, { code: 'UNAUTHENTICATED', requestId: 'r1' }) : json(200, ANNA);
  });
  const queryClient = createQueryClient({
    onUnauthenticated: () => {
      leaveExpiredSession(router);
    },
  });
  const router = createAppRouter(queryClient, createMemoryHistory({ initialEntries: [FORM_PAGE] }));
  render(
    <ErrorTextsProvider texts={errorTexts}>
      <QueryClientProvider client={queryClient}>
        <ToastProvider>
          <RouterProvider router={router} />
        </ToastProvider>
      </QueryClientProvider>
    </ErrorTextsProvider>,
  );
  fireEvent.click(await screen.findByRole('button', { name: 'Edit contact details' }, { timeout: 5000 }));
  const form = screen.getByRole('button', { name: 'Save contact details' }).closest('form');
  const name = form?.querySelector<HTMLInputElement>('input[name="name"]');
  if (name === null || name === undefined) throw new Error('the example form has no field "name"');
  fireEvent.change(name, { target: { value: 'Half getypt' } });

  // Not awaited: a stopped navigation never settles.
  act(() => {
    void router.navigate({ to: '/' });
  });
  const warning = await screen.findByRole('alertdialog', { name: 'Leave page?' });
  fireEvent.click(within(warning).getByRole('button', { name: uiTexts.cancel }));
  await waitFor(() => {
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });
  expect(screen.getByDisplayValue('Half getypt')).toBeDefined();
  return {
    queryClient,
    router,
    expire: () => {
      expired = true;
    },
  };
}

async function expectSignIn(tab: Awaited<ReturnType<typeof showTypedForm>>) {
  await waitFor(() => {
    expect(tab.router.state.location.pathname).toBe(accountPaths.login);
  });
  expect(await screen.findByLabelText(copy.invitation.passwordLabel)).toBeDefined();
  expect(screen.queryByDisplayValue('Half getypt')).toBeNull();
  expect(screen.queryByRole('alertdialog')).toBeNull();
  expect(tab.router.state.location.search).toEqual({ redirect: FORM_PAGE, sessie: 'verlopen' });
}

test('an expired session seen on returning to the tab leaves a form with unsaved changes for the sign-in screen', async () => {
  const tab = await showTypedForm();

  tab.expire();
  await act(() => tab.queryClient.refetchQueries({ queryKey: ['me'], exact: true }));

  await expectSignIn(tab);
});

test('an expired session also leaves while the warning about unsaved changes is open', async () => {
  const tab = await showTypedForm();
  act(() => {
    void tab.router.navigate({ to: '/' });
  });
  await screen.findByRole('alertdialog', { name: 'Leave page?' });

  tab.expire();
  await act(() => tab.queryClient.refetchQueries({ queryKey: ['me'], exact: true }));

  await expectSignIn(tab);
});

test('an expired session seen by an action leaves a form with unsaved changes for the sign-in screen', async () => {
  const tab = await showTypedForm();

  tab.expire();
  await act(async () => {
    const action = tab.queryClient
      .getMutationCache()
      .build(tab.queryClient, { mutationFn: () => Promise.reject(new ApiError('UNAUTHENTICATED', 401)) });
    await expect(action.execute(undefined)).rejects.toThrow();
  });

  await expectSignIn(tab);
});

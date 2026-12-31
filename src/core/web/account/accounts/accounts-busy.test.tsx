import { uiTexts } from '../../copy/ui.ts';
import { accountTexts } from '../../copy/account.ts';
import { QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { createQueryClient } from '../../lib/query.ts';
import { ErrorTextsProvider } from '../../ui/error-texts.tsx';
import { accountContracts, errorTexts, TestAccountProvider } from '../testing.tsx';
import { AccountsPage } from './accounts-page.tsx';

// Busy states on the accounts screen: the invite dialog stays while it submits; a chosen page button keeps the focus.
const original = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'showModal');
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  };
});
afterAll(() => {
  Reflect.deleteProperty(HTMLDialogElement.prototype, 'close');
  if (original === undefined) Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal');
  else Object.defineProperty(HTMLDialogElement.prototype, 'showModal', original);
});
// jsdom has no scrollIntoView, which a chosen page calls.
beforeEach(() => {
  Element.prototype.scrollIntoView = () => undefined;
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
});

// The invite and the second page stay pending until release() is called.
function show() {
  const calls: string[] = [];
  let release: (response: Response) => void = () => undefined;
  const held = () =>
    new Promise<Response>((resolve) => {
      release = resolve;
    });
  vi.stubGlobal('fetch', (url: string, init: RequestInit = {}) => {
    const json = (status: number, body: unknown) => Promise.resolve(new Response(JSON.stringify(body), { status }));
    calls.push(`${init.method ?? 'GET'} ${url}`);
    if (init.method === 'POST' || url.includes('page=2')) return held();
    if (url.startsWith('/api/me'))
      return json(200, { id: 'admin-1', name: 'Admin', email: 'admin@x.test', role: 'admin', twoFactor: true });
    const bert = { id: 'b-1', name: 'Bert', email: 'bert@x.test', role: 'user', status: 'active' };
    const rest = { createdAt: '2026-10-21T08:00:00Z', lastLoginAt: null, invitation: null };
    const items = [{ ...bert, ...rest, deactivated: false, blocked: false }];
    // Three pages, so that a second click on "next" that goes too far asks page 3.
    return json(200, { items, page: 1, pageSize: 25, total: { count: 60, more: false } });
  });
  const root = createRootRoute();
  const route = createRoute({
    getParentRoute: () => root,
    path: '/admin/accounts',
    validateSearch: accountContracts.accountsSearch.web,
    component: AccountsPage,
  });
  const router = createRouter({
    routeTree: root.addChildren([route]),
    history: createMemoryHistory({ initialEntries: ['/admin/accounts'] }),
  });
  render(
    <ErrorTextsProvider texts={errorTexts}>
      <QueryClientProvider client={createQueryClient()}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </ErrorTextsProvider>,
    { wrapper: TestAccountProvider },
  );
  const answer = (status: number, body: unknown) => {
    release(new Response(JSON.stringify(body), { status }));
  };
  return { calls, release: answer };
}

test('the invite dialog cannot be closed while it submits; after an error it can', async () => {
  const api = show();
  fireEvent.click(await screen.findByRole('button', { name: accountTexts.accounts.invite }));
  const dialog = await screen.findByRole('dialog', { name: accountTexts.inviteDialog.title });
  fireEvent.change(within(dialog).getByLabelText(accountTexts.inviteDialog.name), { target: { value: 'New' } });
  fireEvent.change(within(dialog).getByLabelText(accountTexts.inviteDialog.email), {
    target: { value: 'nieuw@x.test' },
  });
  fireEvent.click(within(dialog).getByRole('button', { name: accountTexts.inviteDialog.submit }));

  const cancel = within(dialog).getByRole('button', { name: accountTexts.inviteDialog.cancel });
  await waitFor(() => {
    expect(cancel.getAttribute('aria-disabled')).toBe('true');
  });
  fireEvent.click(cancel);
  expect(within(dialog).getByRole<HTMLButtonElement>('button', { name: uiTexts.close }).disabled).toBe(true);
  expect(fireEvent.keyDown(dialog, { key: 'Escape' })).toBe(false);
  expect(screen.getByRole('dialog')).toBe(dialog);

  await act(async () => {
    api.release(500, { code: 'INTERNAL_ERROR' });
    await Promise.resolve();
  });
  expect(await within(dialog).findByText(errorTexts.INTERNAL_ERROR)).toBeDefined();
  await waitFor(() => {
    expect(cancel.getAttribute('aria-disabled')).toBeNull();
  });
  fireEvent.click(cancel);
  await waitFor(() => {
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

test('while a chosen page loads the rows are busy, not disabled, and a second click asks nothing extra', async () => {
  const api = show();
  const next = await screen.findByRole('link', { name: uiTexts.nextPage });
  const actions = await screen.findByRole('button', { name: accountTexts.accounts.rowActions('Bert') });

  const before = api.calls.length;
  fireEvent.click(next);

  await waitFor(() => {
    expect(screen.getByRole('table').getAttribute('aria-busy')).toBe('true');
  });
  expect(actions.getAttribute('aria-disabled')).toBe('true');
  expect(actions.hasAttribute('disabled')).toBe(false);
  expect(next.getAttribute('aria-disabled')).toBeNull();
  fireEvent.click(next);
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
  const asked = api.calls.slice(before).filter((call) => call.includes('/api/accounts'));
  expect(asked).toStrictEqual([expect.stringContaining('page=2')]);
});

import { uiTexts } from '../../copy/ui.ts';
import { accountTexts } from '../../copy/account.ts';
import { QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, expect, test, vi } from 'vitest';
import { createQueryClient } from '../../lib/query.ts';
import { ErrorTextsProvider } from '../../ui/error-texts.tsx';
import { errorTexts, TestAccountProvider } from '../testing.tsx';
import { AccountsPage } from './accounts-page.tsx';

// Busy states on the accounts screen: the invite dialog stays while it submits; "Meer laden" keeps the focus.
vi.mock('@tanstack/react-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tanstack/react-router')>()),
  useSearch: () => ({}),
  useNavigate: () => vi.fn(),
}));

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
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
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
    if (init.method === 'POST' || url.includes('cursor=')) return held();
    if (url.startsWith('/api/me'))
      return json(200, { id: 'admin-1', name: 'Admin', email: 'admin@x.test', role: 'admin', twoFactor: true });
    const bert = { id: 'b-1', naam: 'Bert', email: 'bert@x.test', rol: 'user', status: 'actief' };
    const rest = { aangemaakt: '2026-10-21T08:00:00Z', laatstIngelogd: null, uitnodiging: null };
    return json(200, { items: [{ ...bert, ...rest, gedeactiveerd: false, geblokkeerd: false }], nextCursor: 'c2' });
  });
  render(
    <ErrorTextsProvider texts={errorTexts}>
      <QueryClientProvider client={createQueryClient()}>
        <AccountsPage />
      </QueryClientProvider>
    </ErrorTextsProvider>,
    { wrapper: TestAccountProvider },
  );
  const answer = (status: number, body: unknown) => {
    release(new Response(JSON.stringify(body), { status }));
  };
  return { calls, release: answer };
}

test('de uitnodigdialoog is tijdens het versturen niet te sluiten; na een fout wel', async () => {
  const api = show();
  fireEvent.click(screen.getByRole('button', { name: accountTexts.accounts.invite }));
  const dialog = await screen.findByRole('dialog', { name: accountTexts.inviteDialog.title });
  fireEvent.change(within(dialog).getByLabelText(accountTexts.inviteDialog.name), { target: { value: 'Nieuw' } });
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

test('"Meer laden" is tijdens het laden busy en niet disabled, en een klik laadt niets extra', async () => {
  const api = show();
  const more = await screen.findByRole('button', { name: accountTexts.accounts.more });
  fireEvent.click(more);
  await waitFor(() => {
    expect(more.getAttribute('aria-disabled')).toBe('true');
  });
  expect(more.hasAttribute('disabled')).toBe(false);
  fireEvent.click(more);
  expect(api.calls.filter((call) => call.includes('cursor='))).toHaveLength(1);
});

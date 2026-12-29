import { accountTexts } from '../../copy/account.ts';
import { QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { createQueryClient } from '../../lib/query.ts';
import { ErrorTextsProvider } from '../../ui/error-texts.tsx';
import { errorTexts, TestAccountProvider } from '../testing.tsx';
import { AccountsPage } from './accounts-page.tsx';

// Focus on the accounts screen: an action or a next page never takes it away from where the user has it.
const search = vi.hoisted(() => ({ current: {} }));
vi.mock('@tanstack/react-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tanstack/react-router')>()),
  useSearch: () => search.current,
  useNavigate: () => vi.fn(),
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function account(id: string, naam: string, geblokkeerd: boolean) {
  const email = `${naam.toLowerCase()}@x.test`;
  const rest = { aangemaakt: '2026-10-21T08:00:00Z', laatstIngelogd: null, uitnodiging: null };
  return { id, naam, email, rol: 'user', status: 'actief', ...rest, gedeactiveerd: false, geblokkeerd };
}

// A POST (unblock) and a next page stay pending until release() is called.
function show(lists: (call: number) => object) {
  let calls = 0;
  let release: (response: Response) => void = () => undefined;
  const held = () =>
    new Promise<Response>((resolve) => {
      release = resolve;
    });
  vi.stubGlobal('fetch', (url: string, init: RequestInit = {}) => {
    const json = (status: number, body: unknown) => Promise.resolve(new Response(JSON.stringify(body), { status }));
    if (init.method === 'POST' || url.includes('cursor=')) return held();
    if (url.startsWith('/api/me'))
      return json(200, { id: 'admin-1', name: 'Admin', email: 'admin@x.test', role: 'admin', twoFactor: true });
    calls += 1;
    return json(200, lists(calls));
  });
  render(
    <ErrorTextsProvider texts={errorTexts}>
      <QueryClientProvider client={createQueryClient()}>
        <TestAccountProvider>
          <AccountsPage />
        </TestAccountProvider>
      </QueryClientProvider>
    </ErrorTextsProvider>,
  );
  return async (body: unknown) => {
    await act(async () => {
      release(new Response(JSON.stringify(body), { status: 200 }));
      // Longer than a frame: the focus moves in the next one.
      await new Promise((resolve) => setTimeout(resolve, 100));
    });
  };
}

test('someone who moved the focus before unblocking finished keeps it there, also when the row leaves the filtered list', async () => {
  search.current = { status: 'geblokkeerd' };
  const anna = account('a-1', 'Anna', true);
  const bert = account('b-1', 'Bert', true);
  for (const after of [[{ ...anna, geblokkeerd: false }, bert], [bert]]) {
    const release = show((call) => ({ items: call === 1 ? [anna, bert] : after, nextCursor: null }));
    const trigger = await screen.findByRole('button', { name: accountTexts.accounts.rowActions('Anna') });
    trigger.focus();
    fireEvent.keyDown(trigger, { key: 'Enter' });
    fireEvent.click(await screen.findByRole('menuitem', { name: accountTexts.accounts.unblock }));
    await waitFor(() => {
      expect(screen.queryByRole('menu')).toBeNull();
    });
    const elsewhere = screen.getByRole('button', { name: accountTexts.accounts.invite });
    elsewhere.focus();

    await release(null);

    expect(await screen.findByText(accountTexts.accounts.unblocked('Anna'))).toBeDefined();
    expect(screen.queryByText('anna@x.test') === null).toBe(after.length === 1);
    expect(document.activeElement).toBe(elsewhere);
    cleanup();
  }
});

test('"Meer laden" keeps the focus while it loads and after it, as long as there is a next page', async () => {
  search.current = {};
  const release = show(() => ({ items: [account('a-1', 'Anna', false)], nextCursor: 'c2' }));
  const more = await screen.findByRole('button', { name: accountTexts.accounts.more });
  more.focus();
  fireEvent.click(more);
  await waitFor(() => {
    expect(more.getAttribute('aria-disabled')).toBe('true');
  });
  expect(document.activeElement).toBe(more);

  await release({ items: [account('b-1', 'Bert', false)], nextCursor: 'c3' });

  expect(await screen.findByText('bert@x.test')).toBeDefined();
  expect(more.getAttribute('aria-disabled')).toBeNull();
  expect(document.activeElement).toBe(more);
});

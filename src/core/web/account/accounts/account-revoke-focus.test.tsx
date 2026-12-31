import { accountTexts } from '../../copy/account.ts';
import { QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from 'vitest';
import { createQueryClient } from '../../lib/query.ts';
import type { AccountItem } from '../../../shared/account/contracts.ts';
import { ErrorTextsProvider } from '../../ui/error-texts.tsx';
import { accountContracts, errorTexts, TestAccountProvider } from '../testing.tsx';
import { accountKeys } from './queries.ts';
import { AccountsPage } from './accounts-page.tsx';

const { accountsSearch } = accountContracts;

// Focus after revoking an invitation (spec accountbeheer-uitbreiding, accounts/AC-15, focus order): AccountsPage with
// the real host, queries and api client; only fetch and the router hooks are mocked.
vi.mock('@tanstack/react-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tanstack/react-router')>()),
  useSearch: () => ({}),
  useNavigate: () => vi.fn(),
}));

// A server error (500) is retried up to twice with backoff (shouldRetry): the refetch fails only after about three
// seconds.
const REFETCH_FAILS = { timeout: 8000 };

type Account = AccountItem;

function account(id: string, name: string, status: Account['status'] = 'invited'): Account {
  return {
    id,
    name,
    email: `${name.toLowerCase()}@example.test`,
    role: 'user',
    status,
    createdAt: '2026-10-21T08:00:00Z',
    lastLoginAt: null,
    deactivated: false,
    blocked: false,
    invitation: null,
  };
}

const ANNA = account('a-1', 'Anna');
const BERT = account('b-1', 'Bert');

const original = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'showModal');
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
});
afterAll(() => {
  if (original === undefined) Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal');
  else Object.defineProperty(HTMLDialogElement.prototype, 'showModal', original);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const pageOf = (items: readonly Account[]) => ({
  items,
  page: 1,
  pageSize: 25,
  total: { count: items.length, more: false },
});

// The first GET /accounts gives `before`, each later one (the refetch after revoking) `after`, or a 500 if `after` is
// null.
function stubApi(before: readonly Account[], after: readonly Account[] | null): void {
  let lists = 0;
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
    const json = (status: number, body: unknown) => Promise.resolve(new Response(JSON.stringify(body), { status }));
    if (init?.method === 'DELETE') return json(200, null);
    if (url.startsWith('/api/me')) {
      return json(200, { id: 'admin-1', name: 'Admin', email: 'admin@example.test', role: 'admin', twoFactor: true });
    }
    lists += 1;
    if (lists === 1) return json(200, pageOf(before));
    return after === null ? json(500, { code: 'INTERNAL_ERROR', requestId: 'r2' }) : json(200, pageOf(after));
  });
}

async function revokeAnna() {
  const client = createQueryClient();
  render(
    <ErrorTextsProvider texts={errorTexts}>
      <QueryClientProvider client={client}>
        <AccountsPage />
      </QueryClientProvider>
    </ErrorTextsProvider>,
    { wrapper: TestAccountProvider },
  );
  const trigger = await screen.findByRole('button', { name: accountTexts.accounts.rowActions('Anna') });
  fireEvent.keyDown(trigger, { key: 'Enter' });
  fireEvent.click(await screen.findByRole('menuitem', { name: accountTexts.accounts.revoke }));
  const dialog = await screen.findByRole('alertdialog', { name: accountTexts.accounts.revokeDialog.title });
  fireEvent.click(within(dialog).getByRole('button', { name: accountTexts.accounts.revokeDialog.confirm }));
  return client;
}

describe('accounts/AC-15: focus after revoking on AccountsPage', () => {
  test('accounts/AC-15: the row is gone and rows remain: the focus goes to the region "Accounts"', async () => {
    stubApi([ANNA, BERT], [BERT]);
    await revokeAnna();

    await waitFor(() => {
      expect(screen.queryByText('anna@example.test')).toBeNull();
    });
    await waitFor(() => {
      expect(document.activeElement).toBe(screen.getByRole('region', { name: accountTexts.accounts.title }));
    });
  });

  test('accounts/AC-15: the list is empty after revoking: the focus goes to the button "Invite account"', async () => {
    stubApi([ANNA], []);
    await revokeAnna();

    await waitFor(() => {
      expect(document.activeElement).toBe(screen.getByRole('button', { name: accountTexts.accounts.invite }));
    });
    expect(screen.queryByRole('region', { name: accountTexts.accounts.title })).toBeNull();
  });

  test('accounts/AC-15: the refetch fails and the row stays: the focus does not move to the region', async () => {
    stubApi([ANNA, BERT], null);
    const client = await revokeAnna();

    await waitFor(() => {
      expect((client.getQueryState(accountKeys.list(accountsSearch.web.parse({})))?.errorUpdatedAt ?? 0) > 0).toBe(
        true,
      );
    }, REFETCH_FAILS);
    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).toBeNull();
    });
    // AsyncView shows the error above the table; the row is still in the cached data, so the focus stays.
    expect((await screen.findAllByRole('alert')).length).toBeGreaterThan(0);
    expect(document.activeElement).not.toBe(screen.getByRole('region', { name: accountTexts.accounts.title }));
    expect(document.activeElement).not.toBe(screen.getByRole('button', { name: accountTexts.accounts.invite }));
  }, 15_000);

  test('accounts/AC-15: the refetch succeeds but the row is still there: the focus does not go to the region', async () => {
    stubApi([ANNA, BERT], [ANNA, BERT]);
    const client = await revokeAnna();
    const key = accountKeys.list(accountsSearch.web.parse({}));

    // The dialog closes after the successful revoke; onSettled has already marked the list by then. Then wait until the
    // refetch is done.
    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).toBeNull();
    });
    await waitFor(() => {
      const state = client.getQueryState(key);
      expect(state?.isInvalidated === false && state.fetchStatus === 'idle').toBe(true);
    });
    expect(screen.getByText('anna@example.test')).toBeDefined();
    const region = screen.getByRole('region', { name: accountTexts.accounts.title });
    expect(document.activeElement).not.toBe(region);
    expect(document.activeElement).not.toBe(screen.getByRole('button', { name: accountTexts.accounts.invite }));
  });
});

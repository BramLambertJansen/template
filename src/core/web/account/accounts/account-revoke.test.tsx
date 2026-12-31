import { accountTexts } from '../../copy/account.ts';
import { uiTexts } from '../../copy/ui.ts';
import { QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { createQueryClient } from '../../lib/query.ts';
import type { AccountItem } from '../../../shared/account/contracts.ts';
import { ErrorTextsProvider } from '../../ui/error-texts.tsx';
import { Table, TableBody } from '../../ui/table.tsx';
import { accountContracts, errorTexts, TestAccountProvider } from '../testing.tsx';
import { AccountRow } from './account-row.tsx';
import { accountKeys, useAccounts } from './queries.ts';
import { RevokeInvitationHost } from './revoke-invitation-dialog.tsx';

const { accountsSearch } = accountContracts;

// Revoking an invitation in the account list (spec accountbeheer-uitbreiding, accounts/AC-15 and the revoke part of
// accounts/AC-19): the items in the menu "Acties voor {naam}", the ConfirmDialog with its own error line and the
// invalidation of the list in onSettled. The screen runs through AccountRow with the real api client; fetch is mocked.
// A server error (500) is retried up to twice with backoff (shouldRetry): the refetch fails only after about three
// seconds.
const REFETCH_FAILS = { timeout: 8000 };

type Account = AccountItem;

const INVITED: Account = {
  id: 'uitgenodigd-1',
  name: 'Anna',
  email: 'anna@example.test',
  role: 'user',
  status: 'invited',
  createdAt: '2026-10-21T08:00:00Z',
  lastLoginAt: null,
  deactivated: false,
  blocked: false,
  invitation: null,
};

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

interface Call {
  readonly url: string;
  readonly method: string;
}

const pageOf = (items: readonly Account[]) => ({
  items,
  page: 1,
  pageSize: 25,
  total: { count: items.length, more: false },
});

function stubApi(status: number, body: unknown): Call[] {
  const calls: Call[] = [];
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
    calls.push({ url, method: init?.method ?? 'GET' });
    return Promise.resolve(new Response(JSON.stringify(body), { status }));
  });
  return calls;
}

function show(account: Account = INVITED) {
  const client = createQueryClient();
  const key = [...accountKeys.all, 'list', {}];
  client.setQueryData(key, pageOf([account]));
  const onMessage = vi.fn();
  const onRevoked = vi.fn();
  render(
    <ErrorTextsProvider texts={errorTexts}>
      <QueryClientProvider client={client}>
        <RevokeInvitationHost onRevoked={onRevoked}>
          <Table label="Accounts">
            <TableBody>
              <AccountRow account={account} myId="admin-1" busy={false} onMessage={onMessage} />
            </TableBody>
          </Table>
        </RevokeInvitationHost>
      </QueryClientProvider>
    </ErrorTextsProvider>,
    { wrapper: TestAccountProvider },
  );
  return { client, key, onMessage, onRevoked };
}

async function openMenu(name = 'Anna'): Promise<void> {
  const trigger = screen.queryByRole('button', { name: accountTexts.accounts.rowActions(name) });
  expect(trigger).not.toBeNull();
  if (trigger === null) return;
  fireEvent.keyDown(trigger, { key: 'Enter' });
  await screen.findByRole('menu');
}

async function openRevokeDialog() {
  await openMenu();
  const item = screen.queryByRole('menuitem', { name: accountTexts.accounts.revoke });
  expect(item).not.toBeNull();
  if (item !== null) fireEvent.click(item);
  const dialog = screen.queryByRole('alertdialog', { name: accountTexts.accounts.revokeDialog.title });
  expect(dialog).not.toBeNull();
  return dialog;
}

describe('accounts/AC-15: the menu for an invited account', () => {
  test('accounts/AC-15: menu button "Actions for {naam}" with exactly "Invite again" and "Revoke invitation"', async () => {
    show();
    await openMenu();

    expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toStrictEqual([
      accountTexts.accounts.reinvite,
      accountTexts.accounts.revoke,
    ]);
    // The standalone "Opnieuw uitnodigen" button has become a menu item.
    expect(screen.queryByRole('button', { name: accountTexts.accounts.reinvite })).toBeNull();
  });

  test('accounts/AC-15: "Invite again" in the menu still calls reinvite', async () => {
    const calls = stubApi(200, null);
    show();
    await openMenu();
    const item = screen.queryByRole('menuitem', { name: accountTexts.accounts.reinvite });
    expect(item).not.toBeNull();
    if (item !== null) fireEvent.click(item);

    await waitFor(() => {
      expect(calls).toStrictEqual([{ url: '/api/accounts/uitgenodigd-1/reinvite', method: 'POST' }]);
    });
  });
});

describe('accounts/AC-15: the confirmation dialog', () => {
  test('accounts/AC-15: literal texts, focus on "Cancel", nothing sent until confirming', async () => {
    const calls = stubApi(200, null);
    show();
    const dialog = await openRevokeDialog();

    expect(dialog?.textContent).toContain(accountTexts.accounts.revokeDialog.description('anna@example.test'));
    expect(
      within(dialog ?? document.body).queryByRole('button', { name: accountTexts.accounts.revokeDialog.confirm }),
    ).not.toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: uiTexts.cancel }));
    expect(calls).toStrictEqual([]);
  });

  test('accounts/AC-15: confirming sends DELETE /api/accounts/:id/invitation, closes the dialog and reports the revocation', async () => {
    const calls = stubApi(200, null);
    const { onRevoked } = show();
    const dialog = await openRevokeDialog();
    const confirm = within(dialog ?? document.body).queryByRole('button', {
      name: accountTexts.accounts.revokeDialog.confirm,
    });
    expect(confirm).not.toBeNull();
    if (confirm !== null) fireEvent.click(confirm);

    await waitFor(() => {
      expect(calls).toStrictEqual([{ url: '/api/accounts/uitgenodigd-1/invitation', method: 'DELETE' }]);
    });
    await waitFor(() => {
      expect(onRevoked).toHaveBeenLastCalledWith(INVITED, accountTexts.accounts.revoked('anna@example.test'));
    });
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  test('accounts/AC-15: ALREADY_ACTIVE shows its own text in the dialog (not the general one), the dialog stays open', async () => {
    stubApi(409, { code: 'ALREADY_ACTIVE', requestId: 'r1' });
    const { onMessage, onRevoked } = show();
    const dialog = await openRevokeDialog();
    const confirm = within(dialog ?? document.body).queryByRole('button', {
      name: accountTexts.accounts.revokeDialog.confirm,
    });
    expect(confirm).not.toBeNull();
    if (confirm !== null) fireEvent.click(confirm);

    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')?.textContent).toContain(
        accountTexts.accounts.revokeDialog.alreadyActive,
      );
    });
    expect(screen.queryByRole('alertdialog')?.textContent).not.toContain(errorTexts.ALREADY_ACTIVE);
    expect(onRevoked).not.toHaveBeenCalled();
    expect(onMessage).not.toHaveBeenCalledWith(expect.objectContaining({ tone: 'info' }));
  });
});

async function revokeAndExpectInvalidated(status: number, body: unknown): Promise<void> {
  const calls = stubApi(status, body);
  const { client, key } = show();
  const dialog = await openRevokeDialog();
  const confirm = within(dialog ?? document.body).queryByRole('button', {
    name: accountTexts.accounts.revokeDialog.confirm,
  });
  expect(confirm).not.toBeNull();
  await act(async () => {
    if (confirm !== null) fireEvent.click(confirm);
    await Promise.resolve();
  });

  await waitFor(() => {
    expect(calls.map((call) => call.method)).toStrictEqual(['DELETE']);
    expect(client.getQueryState(key)?.isInvalidated).toBe(true);
  });
}

describe('accounts/AC-15 and accounts/AC-19: the list is refreshed (onSettled)', () => {
  test('accounts/AC-15: after a successful revoke the account list is invalidated', async () => {
    await revokeAndExpectInvalidated(200, null);
  });

  test('accounts/AC-15: also after an error (possibly after commit) the account list is invalidated', async () => {
    await revokeAndExpectInvalidated(500, { code: 'INTERNAL_ERROR' });
  });

  test('accounts/AC-15: also after ALREADY_ACTIVE the account list is invalidated', async () => {
    await revokeAndExpectInvalidated(409, { code: 'ALREADY_ACTIVE' });
  });
});

// A real observer on the list (like AccountsPage): after the mutation onSettled refetches the list and it now gives a
// different status. The dialog should then keep its own error line.
function ObservedRows({ search }: { search: ReturnType<typeof accountsSearch.web.parse> }) {
  const accounts = useAccounts(search);
  // Parsed, not read from the type: the data is the answer of one page (spec page-buttons).
  const answer = z.object({ items: z.array(accountContracts.accountItem) });
  const items = accounts.data === undefined ? [] : answer.parse(accounts.data).items;
  return (
    <RevokeInvitationHost onRevoked={vi.fn()}>
      <Table label="Accounts">
        <TableBody>
          {items.map((account) => (
            <AccountRow key={account.id} account={account} myId="admin-1" busy={false} onMessage={vi.fn()} />
          ))}
        </TableBody>
      </Table>
    </RevokeInvitationHost>
  );
}

function renderObserved(
  client: ReturnType<typeof createQueryClient>,
  search: ReturnType<typeof accountsSearch.web.parse>,
) {
  render(
    <ErrorTextsProvider texts={errorTexts}>
      <QueryClientProvider client={client}>
        <ObservedRows search={search} />
      </QueryClientProvider>
    </ErrorTextsProvider>,
    { wrapper: TestAccountProvider },
  );
}

describe('accounts/AC-15: refetch race with a real list observer', () => {
  test('accounts/AC-15: after the mutation the list reports "active" (409 ALREADY_ACTIVE): the dialog stays open with its own text', async () => {
    const active: Account = { ...INVITED, status: 'active' };
    vi.stubGlobal('fetch', (_url: string, init?: RequestInit) => {
      if (init?.method === 'DELETE') {
        return Promise.resolve(
          new Response(JSON.stringify({ code: 'ALREADY_ACTIVE', requestId: 'r1' }), { status: 409 }),
        );
      }
      return Promise.resolve(new Response(JSON.stringify(pageOf([active])), { status: 200 }));
    });
    const client = createQueryClient();
    client.setQueryData(accountKeys.list(accountsSearch.web.parse({})), pageOf([INVITED]));
    renderObserved(client, accountsSearch.web.parse({}));
    const dialog = await openRevokeDialog();
    const confirm = within(dialog ?? document.body).queryByRole('button', {
      name: accountTexts.accounts.revokeDialog.confirm,
    });
    expect(confirm).not.toBeNull();
    if (confirm !== null) fireEvent.click(confirm);

    // First wait until the refetch shows the row 'Actief', only then check that the dialog keeps its own error.
    await waitFor(() => {
      expect(screen.queryByRole('row')?.textContent).toContain(accountTexts.accounts.statuses.active);
    });
    expect(screen.queryByRole('alertdialog')?.textContent).toContain(accountTexts.accounts.revokeDialog.alreadyActive);
    expect(screen.queryByRole('alertdialog')?.textContent).not.toContain(errorTexts.ALREADY_ACTIVE);
  });

  test('accounts/AC-15: observer with status filter invited: the row disappears after the refetch, the dialog stays open with the error', async () => {
    const search = accountsSearch.web.parse({ status: 'invited' });
    vi.stubGlobal('fetch', (_url: string, init?: RequestInit) => {
      if (init?.method === 'DELETE') {
        return Promise.resolve(
          new Response(JSON.stringify({ code: 'ALREADY_ACTIVE', requestId: 'r1' }), { status: 409 }),
        );
      }
      return Promise.resolve(new Response(JSON.stringify(pageOf([])), { status: 200 }));
    });
    const client = createQueryClient();
    client.setQueryData(accountKeys.list(search), pageOf([INVITED]));
    renderObserved(client, search);
    const dialog = await openRevokeDialog();
    const confirm = within(dialog ?? document.body).queryByRole('button', {
      name: accountTexts.accounts.revokeDialog.confirm,
    });
    expect(confirm).not.toBeNull();
    if (confirm !== null) fireEvent.click(confirm);

    await waitFor(() => {
      expect(screen.queryByRole('row')).toBeNull();
    });
    expect(screen.queryByRole('alertdialog')?.textContent).toContain(accountTexts.accounts.revokeDialog.alreadyActive);
  });

  test('accounts/AC-15: revoking succeeds but the refetch fails (the row stays): "Revoke invitation" opens a dialog again', async () => {
    const search = accountsSearch.web.parse({});
    vi.stubGlobal('fetch', (_url: string, init?: RequestInit) => {
      if (init?.method === 'DELETE') return Promise.resolve(new Response(JSON.stringify(null), { status: 200 }));
      return Promise.resolve(
        new Response(JSON.stringify({ code: 'INTERNAL_ERROR', requestId: 'r2' }), { status: 500 }),
      );
    });
    const client = createQueryClient();
    client.setQueryData(accountKeys.list(search), pageOf([INVITED]));
    renderObserved(client, search);
    const dialog = await openRevokeDialog();
    const confirm = within(dialog ?? document.body).queryByRole('button', {
      name: accountTexts.accounts.revokeDialog.confirm,
    });
    expect(confirm).not.toBeNull();
    if (confirm !== null) fireEvent.click(confirm);

    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).toBeNull();
    });
    await waitFor(() => {
      const state = client.getQueryState(accountKeys.list(search));
      expect(state?.status === 'error' || (state?.errorUpdatedAt ?? 0) > 0).toBe(true);
    }, REFETCH_FAILS);
    expect(screen.queryByRole('row')?.textContent).toContain('anna@example.test');

    await openMenu();
    const item = screen.queryByRole('menuitem', { name: accountTexts.accounts.revoke });
    expect(item).not.toBeNull();
    if (item !== null) fireEvent.click(item);
    expect(screen.queryByRole('alertdialog', { name: accountTexts.accounts.revokeDialog.title })).not.toBeNull();
  }, 15_000);
});

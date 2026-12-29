import { accountTexts } from '../../copy/account.ts';
import { uiTexts } from '../../copy/ui.ts';
import { QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from 'vitest';
import { createQueryClient } from '../../lib/query.ts';
import type { AccountItem } from '../../../shared/account/contracts.ts';
import { ErrorTextsProvider } from '../../ui/error-texts.tsx';
import { Table, TableBody } from '../../ui/table.tsx';
import { errorTexts, TestAccountProvider } from '../testing.tsx';
import { AccountRow } from './account-row.tsx';
import { DeleteAccountHost } from './delete-account-dialog.tsx';
import { accountKeys } from './queries.ts';
import { RevokeInvitationHost } from './revoke-invitation-dialog.tsx';
import { itemsFor } from './row-actions.tsx';

// Deleting an account in the account list (spec privacy, part C, privacy/AC-18; the e2e is in e2e/account-delete.spec.ts):
// "Verwijderen" as the last item except for the own account, the ConfirmDialog with its own error line, and the host
// that gives the status line text after a successful deletion. Fetch is mocked.
type Account = AccountItem;

const ACTIVE: Account = {
  id: 'actief-1',
  naam: 'Anna',
  email: 'anna@example.test',
  rol: 'user',
  status: 'actief',
  aangemaakt: '2026-10-21T08:00:00Z',
  laatstIngelogd: null,
  gedeactiveerd: false,
  geblokkeerd: false,
  uitnodiging: null,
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

function stubApi(status: number, body: unknown): Call[] {
  const calls: Call[] = [];
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
    calls.push({ url, method: init?.method ?? 'GET' });
    return Promise.resolve(new Response(JSON.stringify(body), { status }));
  });
  return calls;
}

function show(account: Account = ACTIVE, myId = 'admin-1') {
  const client = createQueryClient();
  const key = [...accountKeys.all, 'list', {}];
  client.setQueryData(key, { items: [account], nextCursor: null });
  const onDeleted = vi.fn();
  render(
    <ErrorTextsProvider texts={errorTexts}>
      <QueryClientProvider client={client}>
        <RevokeInvitationHost onRevoked={vi.fn()}>
          <DeleteAccountHost onDeleted={onDeleted}>
            <Table label="Accounts">
              <TableBody>
                <AccountRow account={account} myId={myId} busy={false} onMessage={vi.fn()} />
              </TableBody>
            </Table>
          </DeleteAccountHost>
        </RevokeInvitationHost>
      </QueryClientProvider>
    </ErrorTextsProvider>,
    { wrapper: TestAccountProvider },
  );
  return { client, key, onDeleted };
}

async function openMenu(): Promise<void> {
  fireEvent.keyDown(screen.getByRole('button', { name: accountTexts.accounts.rowActions('Anna') }), { key: 'Enter' });
  await screen.findByRole('menu');
}

async function openDeleteDialog(): Promise<HTMLElement> {
  await openMenu();
  fireEvent.click(screen.getByRole('menuitem', { name: accountTexts.accounts.delete }));
  return screen.getByRole('alertdialog', { name: accountTexts.accounts.deleteDialog.title('Anna') });
}

const handlers = (askDelete?: () => void) => ({
  askBlock: vi.fn(),
  unblock: vi.fn(),
  askDeactivate: vi.fn(),
  activate: vi.fn(),
  reinvite: vi.fn(),
  askRevoke: vi.fn(),
  askDelete,
});

describe('privacy/AC-18: "Verwijderen" in het menu', () => {
  test('privacy/AC-18: laatste item bij een actief, geblokkeerd en uitgenodigd ander account; niet bij het eigen account', () => {
    const labels = (account: Account, isOwn: boolean) =>
      itemsFor(account, isOwn, handlers(vi.fn())).map((item) => item.label);

    expect(labels(ACTIVE, false).at(-1)).toBe(accountTexts.accounts.delete);
    expect(labels({ ...ACTIVE, status: 'geblokkeerd', geblokkeerd: true }, false).at(-1)).toBe(
      accountTexts.accounts.delete,
    );
    expect(labels({ ...ACTIVE, status: 'uitgenodigd' }, false)).toStrictEqual([
      accountTexts.accounts.reinvite,
      accountTexts.accounts.revoke,
      accountTexts.accounts.delete,
    ]);
    expect(labels(ACTIVE, true)).toStrictEqual([]);
  });

  test('privacy/AC-18: in de rij met een DeleteAccountHost staat "Verwijderen" als laatste menu-item', async () => {
    show();
    await openMenu();

    expect(
      screen
        .getAllByRole('menuitem')
        .map((item) => item.textContent)
        .at(-1),
    ).toBe(accountTexts.accounts.delete);
  });
});

describe('privacy/AC-18: de bevestigingsdialoog', () => {
  test('privacy/AC-18: letterlijke teksten, focus op "Annuleren", niets verstuurd tot bevestigen', async () => {
    const calls = stubApi(200, null);
    show();
    const dialog = await openDeleteDialog();

    expect(dialog.textContent).toContain(accountTexts.accounts.deleteDialog.description);
    expect(within(dialog).queryByRole('button', { name: accountTexts.accounts.deleteDialog.confirm })).not.toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: uiTexts.cancel }));
    expect(calls).toStrictEqual([]);
  });

  test('privacy/AC-18: bevestigen stuurt DELETE /api/accounts/:id, sluit de dialoog en geeft de tekst voor de statusregel', async () => {
    const calls = stubApi(200, null);
    const { onDeleted } = show();
    const dialog = await openDeleteDialog();
    fireEvent.click(within(dialog).getByRole('button', { name: accountTexts.accounts.deleteDialog.confirm }));

    await waitFor(() => {
      expect(onDeleted).toHaveBeenLastCalledWith(ACTIVE, accountTexts.accounts.deleted('Anna'));
    });
    expect(calls[0]).toStrictEqual({ url: '/api/accounts/actief-1', method: 'DELETE' });
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  test('privacy/AC-18: een fout (LAST_ADMIN) staat als Notice in de dialoog, die open blijft', async () => {
    stubApi(409, { code: 'LAST_ADMIN', requestId: 'r1' });
    const { onDeleted } = show();
    const dialog = await openDeleteDialog();
    fireEvent.click(within(dialog).getByRole('button', { name: accountTexts.accounts.deleteDialog.confirm }));

    await waitFor(() => {
      expect(within(dialog).getByRole('alert').textContent).toBe(errorTexts.LAST_ADMIN);
    });
    expect(screen.queryByRole('alertdialog')).not.toBeNull();
    expect(onDeleted).not.toHaveBeenCalled();
  });
});

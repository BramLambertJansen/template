import { accountTexts } from '../../copy/account.ts';
import { uiTexts } from '../../copy/ui.ts';
import { QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, expect, test, vi } from 'vitest';
import { createQueryClient } from '../../lib/query.ts';
import type { AccountItem } from '../../../shared/account/contracts.ts';
import { ErrorTextsProvider } from '../../ui/error-texts.tsx';
import { errorTexts, TestAccountProvider } from '../testing.tsx';
import { AccountsPage } from './accounts-page.tsx';

// Block and deactivate under a status filter: the row goes away after the refetch, the dialog and the focus must not.
vi.mock('@tanstack/react-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tanstack/react-router')>()),
  useSearch: () => ({ status: 'active' }),
  useNavigate: () => vi.fn(),
}));

type Account = AccountItem;

function account(id: string, name: string, blocked = false): Account {
  return {
    id,
    name,
    email: `${name.toLowerCase()}@example.test`,
    role: 'user',
    status: 'active',
    createdAt: '2026-10-21T08:00:00Z',
    lastLoginAt: null,
    deactivated: false,
    blocked,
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

async function show(before: readonly Account[], after: readonly Account[], actionStatus = 200) {
  let lists = 0;
  vi.stubGlobal('fetch', (url: string, init: RequestInit = {}) => {
    const json = (status: number, body: unknown) => Promise.resolve(new Response(JSON.stringify(body), { status }));
    if (init.method === 'POST') return json(actionStatus, actionStatus === 200 ? null : { code: 'INTERNAL_ERROR' });
    if (url.startsWith('/api/me'))
      return json(200, { id: 'admin-1', name: 'Admin', email: 'admin@x.test', role: 'admin', twoFactor: true });
    lists += 1;
    const items = lists === 1 ? before : after;
    return json(200, { items, page: 1, pageSize: 25, total: { count: items.length, more: false } });
  });
  render(
    <ErrorTextsProvider texts={errorTexts}>
      <QueryClientProvider client={createQueryClient()}>
        <AccountsPage />
      </QueryClientProvider>
    </ErrorTextsProvider>,
    { wrapper: TestAccountProvider },
  );
  await screen.findByRole('button', { name: accountTexts.accounts.rowActions('Anna') });
}

async function choose(item: string) {
  const trigger = screen.getByRole('button', { name: accountTexts.accounts.rowActions('Anna') });
  trigger.focus();
  fireEvent.keyDown(trigger, { key: 'Enter' });
  fireEvent.click(await screen.findByRole('menuitem', { name: item }));
}

async function confirm(item: string) {
  await choose(item);
  const dialog = await screen.findByRole('alertdialog');
  fireEvent.click(within(dialog).getByRole('button', { name: item }));
}

const rowGone = () =>
  waitFor(() => {
    expect(screen.queryByText('anna@example.test')).toBeNull();
  });
const focused = (role: string, name: string) =>
  waitFor(() => {
    expect(document.activeElement).toBe(screen.getByRole(role, { name }));
  });

// Only blocking refetches after an error (useBlock, onSettled): that is where the row goes away under the error.
test('Block: the error stays visible when the row disappears through the filter; closing puts the focus on the region', async () => {
  await show([ANNA, BERT], [BERT], 500);
  await confirm(accountTexts.accounts.block);
  await rowGone();

  const dialog = screen.getByRole('alertdialog');
  expect(await within(dialog).findByText(errorTexts.INTERNAL_ERROR)).toBeDefined();
  fireEvent.click(within(dialog).getByRole('button', { name: uiTexts.cancel }));
  await focused('region', accountTexts.accounts.title);
});

for (const item of [accountTexts.accounts.block, accountTexts.accounts.deactivate]) {
  test(`${item}: after success without a row the focus goes to the region "Accounts"`, async () => {
    await show([ANNA, BERT], [BERT]);
    await confirm(item);
    await rowGone();
    await focused('region', accountTexts.accounts.title);
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });
}

test('after success with the row still in the list the focus goes to its menu button', async () => {
  await show([ANNA, BERT], [account('a-1', 'Anna', true), BERT]);
  await confirm(accountTexts.accounts.block);
  expect(await screen.findByText(accountTexts.accounts.blocked('Anna'))).toBeDefined();
  await focused('button', accountTexts.accounts.rowActions('Anna'));
});

test('after success with an empty list the focus goes to "Invite account"', async () => {
  await show([ANNA], []);
  await confirm(accountTexts.accounts.block);
  await rowGone();
  await focused('button', accountTexts.accounts.invite);
});

test('unblocking that makes the row disappear puts the focus on the region "Accounts"', async () => {
  await show([account('a-1', 'Anna', true), BERT], [BERT]);
  await choose(accountTexts.accounts.unblock);
  await rowGone();
  await focused('region', accountTexts.accounts.title);
});

test('activating that makes the last row disappear puts the focus on "Invite account"', async () => {
  await show([{ ...ANNA, deactivated: true }], []);
  await choose(accountTexts.accounts.activate);
  await rowGone();
  await focused('button', accountTexts.accounts.invite);
});

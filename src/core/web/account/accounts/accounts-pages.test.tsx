import { QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { Profiler } from 'react';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { z } from 'zod';
import type { AccountItem } from '../../../shared/account/contracts.ts';
import { accountTexts } from '../../copy/account.ts';
import { uiTexts } from '../../copy/ui.ts';
import { createQueryClient } from '../../lib/query.ts';
import { ErrorTextsProvider } from '../../ui/error-texts.tsx';
import { accountContracts, errorTexts, TestAccountProvider } from '../testing.tsx';
import { AccountsPage } from './accounts-page.tsx';

// Spec page-buttons, AC-28 to AC-31 and AC-46 to AC-48: the account list with page numbers, the query client of the app
// (its own staleTime of 30 s), a real router and the whole screen. Only the API is a stub, which can hold an answer
// back. It keeps the accounts in the order of the array and gives 25 per page, clamped to the pages that exist.

// The retries of the client take 3 seconds.
const RETRIES = { timeout: 10_000 };

const nameOf = (number: number) => `Row ${String(number).padStart(2, '0')}`;
const emailOf = (name: string) => `${name.toLowerCase().replace(' ', '-')}@x.test`;

function account(number: number): AccountItem {
  const name = nameOf(number);
  return {
    id: `a-${String(number)}`,
    name,
    email: emailOf(name),
    role: 'user',
    status: 'active',
    createdAt: '2026-10-21T08:00:00Z',
    lastLoginAt: null,
    deactivated: false,
    blocked: false,
    invitation: null,
  };
}

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
const ADMIN = { id: 'admin-1', name: 'Admin', email: 'admin@x.test', role: 'admin', twoFactor: true };

function createServer(count: number) {
  const state = {
    accounts: Array.from({ length: count }, (_, index) => account(index + 1)),
    // A request for this page is not answered.
    holdPage: 0,
    failPage: 0,
  };
  const list = (params: URLSearchParams): Response => {
    const page = Number(params.get('page') ?? '1');
    if (page === state.failPage) return json(500, { code: 'INTERNAL_ERROR', requestId: 'r1' });
    const status = params.get('status');
    const found = state.accounts.filter((item) => status !== 'active' || !item.blocked);
    const shown = Math.min(page, Math.max(1, Math.ceil(found.length / 25)));
    return json(200, {
      items: found.slice((shown - 1) * 25, shown * 25),
      page: shown,
      pageSize: 25,
      total: { count: found.length, more: false },
    });
  };
  const block = (id: string) => {
    state.accounts = state.accounts.map((item) =>
      item.id === id ? { ...item, status: 'blocked', blocked: true } : item,
    );
    return json(200, null);
  };
  const invite = (body: unknown) => {
    const next = state.accounts.length + 1;
    const { name } = accountContracts.inviteInput.parse(body);
    state.accounts = [...state.accounts, { ...account(next), id: `new-${String(next)}`, name }];
    return json(200, { id: `new-${String(next)}` });
  };
  const respond = (input: string, init: RequestInit = {}): Promise<Response> => {
    const url = new URL(input, 'http://app.test');
    const method = init.method ?? 'GET';
    const id = url.pathname.split('/')[3] ?? '';
    if (url.pathname === '/api/me') return Promise.resolve(json(200, ADMIN));
    if (method === 'GET' && url.pathname === '/api/accounts') {
      if (Number(url.searchParams.get('page') ?? '1') === state.holdPage) return new Promise(() => undefined);
      return Promise.resolve(list(url.searchParams));
    }
    if (method === 'POST' && url.pathname === '/api/accounts/invite') {
      return Promise.resolve(invite(JSON.parse(z.string().parse(init.body))));
    }
    if (method === 'POST' && url.pathname.endsWith('/block')) return Promise.resolve(block(id));
    if (method === 'DELETE') {
      state.accounts = state.accounts.filter((item) => item.id !== id);
      return Promise.resolve(json(200, null));
    }
    return Promise.resolve(json(404, { code: 'NOT_FOUND' }));
  };
  vi.stubGlobal('fetch', respond);
  return { state };
}

// jsdom lacks the native dialog; like a browser, close() gives the focus back to where it was.
const original = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'showModal');
beforeAll(() => {
  const openers = new WeakMap<HTMLDialogElement, Element | null>();
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    openers.set(this, document.activeElement);
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    this.removeAttribute('open');
    const opener = openers.get(this);
    if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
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

interface Commit {
  readonly text: string;
  readonly hasNav: boolean;
  readonly focus: Element | null;
}

async function show(search: string) {
  const commits: Commit[] = [];
  const committed = () => {
    commits.push({
      text: document.body.textContent,
      hasNav: document.querySelector('nav') !== null,
      focus: document.activeElement,
    });
  };
  const root = createRootRoute();
  const route = createRoute({
    getParentRoute: () => root,
    path: '/admin/accounts',
    validateSearch: accountContracts.accountsSearch.web,
    component: AccountsPage,
  });
  const history = createMemoryHistory({ initialEntries: [`/admin/accounts${search}`] });
  const router = createRouter({ routeTree: root.addChildren([route]), history });
  render(
    <ErrorTextsProvider texts={errorTexts}>
      <QueryClientProvider client={createQueryClient()}>
        <TestAccountProvider>
          <Profiler id="screen" onRender={committed}>
            <RouterProvider router={router} />
          </Profiler>
        </TestAccountProvider>
      </QueryClientProvider>
    </ErrorTextsProvider>,
  );
  await screen.findByRole('table');
  return { router, history, commits };
}

const address = (router: Awaited<ReturnType<typeof show>>['router']) => router.state.location.searchStr;

// The names in the first column, in order.
const rows = () =>
  screen
    .getAllByRole('row')
    .slice(1)
    .map((row) => row.querySelector('td')?.textContent);

const names = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, index) => nameOf(from + index));

const range = (from: number, to: number, total: number) => uiTexts.pageRange(String(from), String(to), String(total));

const shows = async (text: string) => {
  expect(await screen.findByText(text)).toBeDefined();
};

async function choosePage(number: number): Promise<void> {
  fireEvent.click(await screen.findByRole('link', { name: uiTexts.page(String(number)) }));
}

const menuButton = (name: string) => screen.findByRole('button', { name: accountTexts.accounts.rowActions(name) });

async function choose(name: string, item: string): Promise<void> {
  const trigger = await menuButton(name);
  // The menu button is busy until the own id and the rows are there.
  await waitFor(() => {
    expect(trigger.getAttribute('aria-disabled')).not.toBe('true');
  });
  trigger.focus();
  fireEvent.keyDown(trigger, { key: 'Enter' });
  fireEvent.click(await screen.findByRole('menuitem', { name: item }));
}

async function confirm(confirmLabel: string): Promise<void> {
  const dialog = await screen.findByRole('alertdialog');
  fireEvent.click(within(dialog).getByRole('button', { name: confirmLabel }));
}

async function blockRow(name: string): Promise<void> {
  await choose(name, accountTexts.accounts.block);
  await confirm(accountTexts.accounts.block);
}

async function invite(): Promise<HTMLElement> {
  const opener = screen.getByRole('button', { name: accountTexts.accounts.invite });
  opener.focus();
  fireEvent.click(opener);
  const dialog = await screen.findByRole('dialog', { name: accountTexts.inviteDialog.title });
  fireEvent.change(within(dialog).getByLabelText(accountTexts.inviteDialog.name), { target: { value: 'Newcomer' } });
  fireEvent.change(within(dialog).getByLabelText(accountTexts.inviteDialog.email), {
    target: { value: 'newcomer@x.test' },
  });
  fireEvent.click(within(dialog).getByRole('button', { name: accountTexts.inviteDialog.submit }));
  await shows(accountTexts.inviteDialog.sent('newcomer@x.test'));
  return opener;
}

const focusOn = (element: () => Element) =>
  waitFor(() => {
    expect(document.activeElement).toBe(element());
  });

// Longer than a frame and than the notification of TanStack Query: what still wants to move has moved.
async function settle(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 60));
  });
}

describe('AccountsPage: an action on page 2', () => {
  test('page-buttons/AC-28: the row leaves the filter and page 2 with it: page 1 without the old total, focus on the region', async () => {
    const server = createServer(26);
    const { router, commits } = await show('?status=active');
    await shows(range(1, 25, 26));
    await choosePage(2);
    await shows(range(26, 26, 26));
    server.state.holdPage = 1;
    const before = commits.length;

    await blockRow(nameOf(26));

    await shows(range(1, 25, 25));
    await focusOn(() => screen.getByRole('region', { name: accountTexts.accounts.title }));
    await settle();
    expect(screen.getByText(range(1, 25, 25))).toBeDefined();
    expect(rows()).toStrictEqual(names(1, 25));
    expect(address(router)).toBe('?status=active');
    const after = commits.slice(before);
    const first = after.findIndex((commit) => commit.text.includes(range(1, 25, 25)));
    expect(first).toBeGreaterThanOrEqual(0);
    expect(after.slice(first).filter((commit) => commit.text.includes('of 26'))).toStrictEqual([]);
  });

  test('page-buttons/AC-29: an account that is blocked and stays keeps page, address and the focus on its menu button', async () => {
    createServer(27);
    const { router } = await show('');
    await choosePage(2);
    await shows(range(26, 27, 27));

    await blockRow(nameOf(26));

    await shows(accountTexts.accounts.blocked(nameOf(26)));
    const trigger = await menuButton(nameOf(26));
    await focusOn(() => trigger);
    await waitFor(() => {
      expect(screen.getByRole('row', { name: new RegExp(nameOf(26)) }).textContent).toContain(
        accountTexts.accounts.statuses.blocked,
      );
    });
    await settle();
    expect(rows()).toStrictEqual(names(26, 27));
    expect(address(router)).toBe('?page=2');
    expect(document.activeElement).toBe(trigger);
  });

  test('page-buttons/AC-30: inviting keeps page and address, the total is one higher, focus on "Invite account"', async () => {
    createServer(27);
    const { router } = await show('');
    await choosePage(2);
    await shows(range(26, 27, 27));

    const opener = await invite();

    await shows(range(26, 28, 28));
    await focusOn(() => opener);
    await settle();
    expect(rows()).toStrictEqual([...names(26, 27), 'Newcomer']);
    expect(address(router)).toBe('?page=2');
    expect(document.activeElement).toBe(opener);
  });
});

describe('AccountsPage: page 2 cannot be loaded', () => {
  test('page-buttons/AC-31: the error with "Try again" shows, page=2 stays, and trying again shows page 2', async () => {
    const server = createServer(27);
    const { router } = await show('');
    await shows(range(1, 25, 27));
    server.state.failPage = 2;

    await choosePage(2);

    const retry = await screen.findByRole('button', { name: uiTexts.retry }, RETRIES);
    expect(retry.closest('[role="alert"]')?.textContent).toContain(errorTexts.INTERNAL_ERROR);
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.queryByRole('navigation')).toBeNull();
    expect(address(router)).toBe('?page=2');

    server.state.failPage = 0;
    fireEvent.click(retry);

    await shows(range(26, 27, 27));
    expect(rows()).toStrictEqual(names(26, 27));
    expect(address(router)).toBe('?page=2');
  }, 20_000);
});

// Page 1 was opened, then the only account of page 2 is deleted; a request for page 1 is not answered from then on.
async function deleteOnlyAccountOfPageTwo() {
  const server = createServer(26);
  const app = await show('?sort=oldest');
  await shows(range(1, 25, 26));
  await choosePage(2);
  await shows(range(26, 26, 26));
  server.state.holdPage = 1;
  const before = app.commits.length;

  await choose(nameOf(26), accountTexts.accounts.delete);
  await confirm(accountTexts.accounts.deleteDialog.confirm);

  await shows(range(1, 25, 25));
  await focusOn(() => screen.getByText(accountTexts.accounts.deleted(nameOf(26))));
  await settle();
  return { server, before, ...app };
}

describe('AccountsPage: the last account of the last page is deleted', () => {
  test('page-buttons/AC-46: "1 to 25 of 25" shows, never "of 26" or page buttons after that, focus on the message', async () => {
    const { router, commits, before } = await deleteOnlyAccountOfPageTwo();

    expect(screen.getByText(range(1, 25, 25))).toBeDefined();
    expect(rows()).toStrictEqual(names(1, 25));
    expect(address(router)).toBe('?sort=oldest');
    expect(screen.queryByRole('navigation')).toBeNull();
    const after = commits.slice(before);
    const first = after.findIndex((commit) => commit.text.includes(range(1, 25, 25)));
    expect(first).toBeGreaterThanOrEqual(0);
    expect(after.slice(first).filter((commit) => commit.text.includes('of 26') || commit.hasNav)).toStrictEqual([]);
    expect(document.activeElement).toBe(screen.getByText(accountTexts.accounts.deleted(nameOf(26))));
  });

  test('page-buttons/AC-47: after an invitation, page 2 shows the 26th account and page=2 stays', async () => {
    const { server, router } = await deleteOnlyAccountOfPageTwo();
    server.state.holdPage = 0;
    await invite();
    await shows(range(1, 25, 26));

    await choosePage(2);

    await shows(range(26, 26, 26));
    await settle();
    expect(rows()).toStrictEqual(['Newcomer']);
    expect(address(router)).toBe('?sort=oldest&page=2');
  });
});

describe('AccountsPage: the answer of an action is a page that is in the cache', () => {
  test('page-buttons/AC-48: the address gets page=2, the blocked account stays in view with the focus on its menu button', async () => {
    const server = createServer(51);
    const { router, commits } = await show('');
    await choosePage(2);
    await shows(range(26, 50, 51));
    await choosePage(3);
    await shows(range(51, 51, 51));
    // Someone else removes an account: the screen does not know it yet.
    server.state.accounts = server.state.accounts.filter((item) => item.id !== 'a-1');
    const before = commits.length;

    await blockRow(nameOf(51));

    await shows(range(26, 50, 50));
    const trigger = await menuButton(nameOf(51));
    await focusOn(() => trigger);
    await settle();
    expect(address(router)).toBe('?page=2');
    expect(rows()).toStrictEqual(names(27, 51));
    expect(document.activeElement).toBe(trigger);
    // Never a moment with the older page 2, which does not hold the account.
    expect(commits.slice(before).filter((commit) => !commit.text.includes(emailOf(nameOf(51))))).toStrictEqual([]);
  });
});

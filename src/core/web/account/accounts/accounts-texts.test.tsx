import { QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from 'vitest';
import { createAccountContracts } from '../../../shared/account/contracts.ts';
import { defineAccountPaths } from '../../../shared/account/paths.ts';
import { definePermissions } from '../../../shared/can.ts';
import { defineRoles, type Roles } from '../../../shared/roles.ts';
import { accountTexts } from '../../copy/account.ts';
import { overrideTexts, type TextOverrides } from '../../copy/override.ts';
import { uiTexts } from '../../copy/ui.ts';
import { createQueryClient } from '../../lib/query.ts';
import { ToastProvider } from '../../ui/toast.tsx';
import { createAccountWeb } from '../create-account-web.ts';
import { AccountProvider } from '../provider.tsx';
import { AccountsPage } from './accounts-page.tsx';

// jsdom has no showModal.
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

const ADMIN = { id: 'a1', name: 'Bea', email: 'bea@example.test', role: 'admin', twoFactor: true };
const ANNA = {
  id: 'u1',
  name: 'Anna',
  email: 'anna@example.test',
  role: 'user',
  status: 'active',
  createdAt: '2026-10-21T08:00:00Z',
  lastLoginAt: null,
  deactivated: false,
  blocked: false,
  invitation: null,
};

// The real list screen with the kit texts plus `own`; only the server is stubbed.
async function show(own: TextOverrides<typeof accountTexts>, roles: Roles = defineRoles({})) {
  vi.stubGlobal('fetch', (url: string) => {
    const page = { items: [ANNA], page: 1, pageSize: 25, total: { count: 1, more: false } };
    const body = url.endsWith('/api/me') ? ADMIN : page;
    return Promise.resolve(new Response(JSON.stringify(body)));
  });
  const account = createAccountWeb({
    permissions: definePermissions(roles, {}),
    contracts: createAccountContracts(roles),
    paths: defineAccountPaths({}),
    texts: overrideTexts(accountTexts, own),
    roleLabels: { user: 'Regular', admin: 'Management', planner: 'Planning' },
  });
  const root = createRootRoute();
  const route = createRoute({
    getParentRoute: () => root,
    path: '/admin/accounts',
    validateSearch: account.routes.accounts.validateSearch,
    component: AccountsPage,
  });
  const router = createRouter({
    routeTree: root.addChildren([route]),
    history: createMemoryHistory({ initialEntries: ['/admin/accounts'] }),
  });
  const view = render(
    <AccountProvider account={account}>
      <QueryClientProvider client={createQueryClient()}>
        <ToastProvider>
          <RouterProvider router={router} />
        </ToastProvider>
      </QueryClientProvider>
    </AccountProvider>,
  );
  await screen.findByText('Anna', {}, { timeout: 5000 });
  // The row menu appears once the own id is known.
  await screen.findByRole('button', { name: accountTexts.accounts.rowActions('Anna') }, { timeout: 5000 });
  const labels = [...view.container.querySelectorAll('[aria-label]')].map((node) => node.getAttribute('aria-label'));
  return { text: view.container.textContent, labels };
}

describe('account list texts', () => {
  test('account-module/AC-17: an overridden title shows, with the kit text everywhere else', async () => {
    const kit = await show({});
    cleanup();

    const own = await show({ accounts: { title: 'Team members' } });

    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Team members');
    expect(screen.getByRole('table')).toBeDefined();
    expect(screen.getAllByRole('columnheader').map((header) => header.textContent)).toStrictEqual([
      accountTexts.accounts.name,
      accountTexts.accounts.email,
      accountTexts.accounts.role,
      accountTexts.accounts.status,
      accountTexts.accounts.lastLogin,
      accountTexts.accounts.actions,
    ]);
    expect(screen.getByRole('button', { name: accountTexts.accounts.invite })).toBeDefined();
    for (const part of [
      accountTexts.accounts.search,
      accountTexts.accounts.allRoles,
      accountTexts.accounts.allStatuses,
      accountTexts.accounts.sort,
      'Regular',
      uiTexts.pageRange('1', '1', '1'),
    ]) {
      expect(own.text).toContain(part);
    }
    // Nothing else differs from the screen with the kit texts.
    const { title } = accountTexts.accounts;
    expect(kit.text).toContain(title);
    expect(own.text).toBe(kit.text.replaceAll(title, 'Team members'));
    expect(own.labels).toStrictEqual(kit.labels.map((label) => label?.replaceAll(title, 'Team members') ?? null));
  });

  test('account-module/AC-14: the role filter and the invite form offer an own role under its name', async () => {
    await show({}, defineRoles({ planner: { beheer: false } }));
    const options = (label: string, root: HTMLElement) =>
      within(within(root).getByLabelText(label))
        .getAllByRole('option')
        .map((option) => option.textContent);

    expect(options(accountTexts.accounts.role, document.body)).toStrictEqual([
      accountTexts.accounts.allRoles,
      'Regular',
      'Management',
      'Planning',
    ]);
    fireEvent.click(screen.getByRole('button', { name: accountTexts.accounts.invite }));
    expect(options(accountTexts.inviteDialog.role, await screen.findByRole('dialog'))).toStrictEqual([
      'Regular',
      'Management',
      'Planning',
    ]);
  });
});

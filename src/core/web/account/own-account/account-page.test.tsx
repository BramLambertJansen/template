import { QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { createAccountContracts } from '../../../shared/account/contracts.ts';
import { defineAccountPaths } from '../../../shared/account/paths.ts';
import { definePermissions } from '../../../shared/can.ts';
import { defineRoles } from '../../../shared/roles.ts';
import { accountTexts } from '../../copy/account.ts';
import { coreErrorTexts } from '../../copy/errors.ts';
import { overrideTexts, type TextOverrides } from '../../copy/override.ts';
// Loaded up front, so the first load of the client does not run inside a `waitFor`.
import '../../lib/auth.ts';
import { createQueryClient } from '../../lib/query.ts';
import { ErrorTextsProvider } from '../../ui/error-texts.tsx';
import { ToastProvider } from '../../ui/toast.tsx';
import { createAccountWeb } from '../create-account-web.ts';
import { AccountProvider } from '../provider.tsx';
import { AccountPage } from './account-page.tsx';

// Spec account-module, "Own account (PR 5)": the real page in a memory router; only fetch is stubbed.
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

// With two-step verification, so the recovery codes section is there too.
const ME = { id: 'a1', name: 'Bea', email: 'bea@example.test', role: 'user', twoFactor: true };
const SESSION = {
  id: 's1',
  device: 'Chrome on Windows',
  createdAt: '2026-10-11T08:00:00Z',
  lastActiveAt: '2026-10-11T09:00:00Z',
  current: true,
};
const ITEMS = [SESSION, { ...SESSION, id: 's2', device: 'Safari on iOS', current: false }];

function server(input: unknown): Promise<Response> {
  const body = String(input).includes('/api/me/sessions') ? { items: ITEMS } : ME;
  return Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));
}

function show(texts: TextOverrides<typeof accountTexts> = {}) {
  vi.stubGlobal('fetch', server);
  const roles = defineRoles({});
  const paths = defineAccountPaths({});
  const account = createAccountWeb({
    permissions: definePermissions(roles, {}),
    contracts: createAccountContracts(roles),
    paths,
    texts: overrideTexts(accountTexts, texts),
    roleLabels: { user: 'User', admin: 'Administrator' },
  });
  const root = createRootRoute();
  const page = createRoute({ getParentRoute: () => root, path: paths.account, component: AccountPage });
  const router = createRouter({
    routeTree: root.addChildren([page]),
    history: createMemoryHistory({ initialEntries: [paths.account] }),
    defaultErrorComponent: () => <p>error screen</p>,
  });
  render(
    <ErrorTextsProvider texts={coreErrorTexts}>
      <AccountProvider account={account}>
        <QueryClientProvider client={createQueryClient()}>
          <ToastProvider>
            <RouterProvider router={router} />
          </ToastProvider>
        </QueryClientProvider>
      </AccountProvider>
    </ErrorTextsProvider>,
  );
}

async function read(title: string) {
  await waitFor(() => {
    expect(screen.queryByRole('heading', { level: 1 })?.textContent).toBe(title);
  });
  await screen.findByText('Safari on iOS');
  const buttons = screen.getAllByRole('button');
  return {
    text: document.body.textContent,
    buttons: buttons.map((button) => button.textContent),
    titles: buttons.map((button) => button.getAttribute('title')),
  };
}

describe('own account page', () => {
  test('account-module/AC-68: an overridden title and an own password button label show, with the kit text everywhere else', async () => {
    show();
    const kit = await read(accountTexts.account.title);
    cleanup();
    const label = 'Show what you type';
    const title = 'Your profile';

    show({ account: { title }, login: { visibilityLabel: label } });
    const own = await read(title);

    // Every section of the kit is there, and the four password fields have the kit label.
    for (const text of [
      accountTexts.account.name.submit,
      accountTexts.account.password.submit,
      accountTexts.account.backupCodes.submit,
      accountTexts.account.sessions.revokeOthers,
      accountTexts.account.email.current('bea@example.test'),
      accountTexts.account.export.download,
    ]) {
      expect(kit.text).toContain(text);
    }
    const kitLabel = (value: string | null) => value === accountTexts.login.visibilityLabel;
    expect(kit.buttons.filter(kitLabel)).toHaveLength(4);
    const swapped = (value: string | null) => (kitLabel(value) ? label : value);
    expect(own.buttons).toStrictEqual(kit.buttons.map(swapped));
    expect(own.titles).toStrictEqual(kit.titles.map(swapped));
    // Nothing else differs from the page with the kit texts: the first match of the title is the heading.
    expect(own.text).toBe(
      kit.text.replace(accountTexts.account.title, title).replaceAll(accountTexts.login.visibilityLabel, label),
    );
  });
});

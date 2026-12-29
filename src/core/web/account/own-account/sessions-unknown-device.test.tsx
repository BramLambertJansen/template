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
import { defineRoles } from '../../../shared/roles.ts';
import { accountTextSets } from '../../copy/account.ts';
import { coreErrorTextSets } from '../../copy/errors.ts';
// Loaded up front, so the first load of the client does not run inside a `waitFor`.
import '../../lib/auth.ts';
import { createQueryClient } from '../../lib/query.ts';
import { ErrorTextsProvider } from '../../ui/error-texts.tsx';
import { ToastProvider } from '../../ui/toast.tsx';
import { createAccountWeb } from '../create-account-web.ts';
import { AccountProvider } from '../provider.tsx';
import { AccountPage } from './account-page.tsx';

// Spec eigen-account: a session with `device` null shows the web's own text. The real page in a memory router; only
// fetch is stubbed. jsdom does not know showModal and close; the stubs only open and close.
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
  Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal');
  Reflect.deleteProperty(HTMLDialogElement.prototype, 'close');
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const ME = { id: 'a1', name: 'Bea', email: 'bea@example.test', role: 'user', twoFactor: false };
const CURRENT = {
  id: 's1',
  device: 'Chrome op Windows',
  createdAt: '2026-10-11T08:00:00Z',
  lastActiveAt: '2026-10-11T09:00:00Z',
  current: true,
};
const ITEMS = [CURRENT, { ...CURRENT, id: 's2', device: null, current: false }];

function server(input: unknown): Promise<Response> {
  const body = String(input).includes('/api/me/sessions') ? { items: ITEMS } : ME;
  return Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));
}

function show(language: 'en' | 'nl') {
  vi.stubGlobal('fetch', server);
  const roles = defineRoles({});
  const paths = defineAccountPaths({});
  const account = createAccountWeb({
    permissions: definePermissions(roles, {}),
    contracts: createAccountContracts(roles),
    paths,
    texts: accountTextSets[language],
    roleLabels: { user: 'User', admin: 'Admin' },
  });
  const root = createRootRoute();
  const page = createRoute({ getParentRoute: () => root, path: paths.account, component: AccountPage });
  const router = createRouter({
    routeTree: root.addChildren([page]),
    history: createMemoryHistory({ initialEntries: [paths.account] }),
    defaultErrorComponent: () => <p>error</p>,
  });
  render(
    <ErrorTextsProvider texts={coreErrorTextSets[language]}>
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

// The rows of the list: the header, the current session and the one with an unknown device.
async function sessionRows(language: 'en' | 'nl') {
  const texts = accountTextSets[language].account.sessions;
  show(language);
  const list = await screen.findByRole('region', { name: texts.title });
  const [, current, unknown] = within(list).getAllByRole('row');
  if (current === undefined || unknown === undefined) throw new Error('two sessions expected');
  return { texts, current, unknown };
}

describe.each(['en', 'nl'] as const)('a session with an unknown device (%s)', (language) => {
  test('eigen-account/AC-46: the cell of its row holds the text for an unknown device', async () => {
    const { texts, current, unknown } = await sessionRows(language);

    expect(within(unknown).getAllByRole('cell')[0]?.textContent).toBe(texts.unknownDevice);
    // A known device stays as the API sends it.
    expect(within(current).getAllByRole('cell')[0]?.textContent).toBe(`${CURRENT.device}${texts.current}`);
  });

  test('eigen-account/AC-47: the name of its button is the action and the text for an unknown device', async () => {
    const { texts, unknown } = await sessionRows(language);

    const button = within(unknown).getByRole('button');

    expect(button.getAttribute('aria-label')).toBe(`${texts.revoke} ${texts.unknownDevice}`);
  });

  test('eigen-account/AC-48: the dialog of its button names the unknown device', async () => {
    const { texts, unknown } = await sessionRows(language);

    fireEvent.click(within(unknown).getByRole('button'));

    const dialog = await screen.findByRole('alertdialog', { name: texts.revokeDialog.title });
    expect(within(dialog).queryByText(texts.revokeDialog.description(texts.unknownDevice))).not.toBeNull();
  });
});

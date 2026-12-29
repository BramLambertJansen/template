import { QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { createAccountContracts } from '../../../shared/account/contracts.ts';
import { defineAccountPaths, type AccountPaths } from '../../../shared/account/paths.ts';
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
import { InvitationPage } from './invitation-page.tsx';

// Spec account-module, "Invitation and mail (PR 4)": the real page in a memory router with a login route; only fetch is
// stubbed.
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

// Texts in force that differ from the kit, so a screen that ignores the provider fails.
const ERRORS: Readonly<Record<string, string>> = {
  ...coreErrorTexts,
  INVITATION_INVALID: 'Deze uitnodiging doet het hier niet meer.',
  RESET_LINK_INVALID: 'Deze resetlink doet het hier niet meer.',
};
const PASSWORD = 'ab-'.repeat(5);

interface Options {
  readonly paths?: Partial<AccountPaths>;
  readonly texts?: TextOverrides<typeof accountTexts>;
  // What the server answers; success without it.
  readonly reply?: () => Promise<Response>;
}

const answer = (status: number, body: object) => () =>
  Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }));

// `search` is the query string of the invitation address, as in the link of the mail.
function show(search: string, { paths: own = {}, texts = {}, reply = answer(200, { status: true }) }: Options = {}) {
  const server = vi.fn<(input: unknown, init?: RequestInit) => Promise<Response>>(reply);
  vi.stubGlobal('fetch', server);
  const roles = defineRoles({});
  const paths = defineAccountPaths(own);
  const account = createAccountWeb({
    permissions: definePermissions(roles, {}),
    contracts: createAccountContracts(roles),
    paths,
    texts: overrideTexts(accountTexts, texts),
    roleLabels: { user: 'Gebruiker', admin: 'Beheerder' },
  });
  const root = createRootRoute();
  const invitation = createRoute({
    getParentRoute: () => root,
    path: paths.invitation,
    validateSearch: account.routes.invitation.validateSearch,
    component: InvitationPage,
  });
  const login = createRoute({ getParentRoute: () => root, path: paths.login, component: () => <p>aanmeldscherm</p> });
  const router = createRouter({
    routeTree: root.addChildren([invitation, login]),
    history: createMemoryHistory({ initialEntries: [`${paths.invitation}${search}`] }),
    defaultErrorComponent: () => <p>foutscherm</p>,
  });
  const view = render(
    <ErrorTextsProvider texts={ERRORS}>
      <AccountProvider account={account}>
        <QueryClientProvider client={createQueryClient()}>
          <ToastProvider>
            <RouterProvider router={router} />
          </ToastProvider>
        </QueryClientProvider>
      </AccountProvider>
    </ErrorTextsProvider>,
  );
  return { router, server, view };
}

const heading = () => screen.queryByRole('heading', { level: 1 })?.textContent;
const titled = (title: string) =>
  waitFor(() => {
    expect(heading()).toBe(title);
  });
const passwordFields = () => [...document.querySelectorAll<HTMLInputElement>('input[type="password"]')];

async function setPassword(): Promise<void> {
  await waitFor(() => {
    expect(passwordFields()).toHaveLength(2);
  });
  for (const field of passwordFields()) fireEvent.change(field, { target: { value: PASSWORD } });
  const submit = document.querySelector('button[type="submit"]');
  expect(submit).not.toBeNull();
  if (submit !== null) fireEvent.click(submit);
}

// jsdom reports a navigation to another document (a reload) on the virtual console of the environment.
function documentNavigations(): { readonly seen: string[]; readonly stop: () => void } {
  const dom: unknown = Reflect.get(globalThis, 'jsdom');
  const virtual: unknown = typeof dom === 'object' && dom !== null ? Reflect.get(dom, 'virtualConsole') : null;
  const seen: string[] = [];
  const listen = (error: Error) => {
    if (error.message.includes('navigation')) seen.push(error.message);
  };
  const call = (method: string) => {
    const fn: unknown = typeof virtual === 'object' && virtual !== null ? Reflect.get(virtual, method) : null;
    expect(typeof fn).toBe('function');
    if (typeof fn === 'function') Reflect.apply(fn, virtual, ['jsdomError', listen]);
  };
  call('on');
  return {
    seen,
    stop: () => {
      call('off');
    },
  };
}

async function acceptAndLand(soort: string, expected: string): Promise<void> {
  const { router, server } = show(`?token=abc${soort}`, { paths: { login: '/aanmelden' } });
  await titled(soort === '' ? accountTexts.invitation.title : accountTexts.invitation.resetTitle);
  const history = router.history;
  const before = history.length;
  const navigations = documentNavigations();

  await setPassword();

  await waitFor(() => {
    expect(router.state.location.pathname).toBe('/aanmelden');
  });
  expect(router.state.location.searchStr).toBe(expected);
  expect(await screen.findByText('aanmeldscherm')).toBeDefined();
  // Inside the same router: a step added to its history, no document navigation.
  expect(router.history).toBe(history);
  expect(history.length).toBe(before + 1);
  expect(navigations.seen).toStrictEqual([]);
  // The observer does see a document navigation.
  window.location.assign('/elders');
  await waitFor(() => {
    expect(navigations.seen).toHaveLength(1);
  });
  navigations.stop();

  const [input, init] = server.mock.calls[0] ?? [];
  expect(String(input)).toContain('/api/auth/reset-password');
  expect(typeof init?.body === 'string' ? JSON.parse(init.body) : null).toStrictEqual({
    token: 'abc',
    newPassword: PASSWORD,
  });
}

describe('invitation screen', () => {
  test('account-module/AC-48: a token and an unknown soort show the form under the title of the invitation', async () => {
    show('?token=abc&soort=onzin');

    await titled(accountTexts.invitation.title);
    expect(passwordFields()).toHaveLength(2);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  test('account-module/AC-49: a token that is no text shows the text of INVITATION_INVALID in force and no form', async () => {
    show('?token=1');

    await waitFor(() => {
      expect(screen.queryByRole('alert')?.textContent).toBe('Deze uitnodiging doet het hier niet meer.');
    });
    expect(heading()).toBe(accountTexts.invitation.title);
    expect(document.querySelector('form')).toBeNull();
    expect(document.querySelector('input')).toBeNull();
  });

  test('account-module/AC-50: soort=reset without a token shows the reset title and RESET_LINK_INVALID in force, no form', async () => {
    show('?soort=reset');

    await titled(accountTexts.invitation.resetTitle);
    expect(screen.getByRole('alert').textContent).toBe('Deze resetlink doet het hier niet meer.');
    expect(document.querySelector('form')).toBeNull();
    expect(document.querySelector('input')).toBeNull();
  });

  test('account-module/AC-51: a password set through an invitation leads to the login path with ingesteld=true', async () => {
    await acceptAndLand('', '?ingesteld=true');
  });

  test('account-module/AC-52: with soort=reset the search is gewijzigd=true', async () => {
    await acceptAndLand('&soort=reset', '?gewijzigd=true');
  });

  test('account-module/AC-53: an overridden title and an own password button label show, with the kit text everywhere else', async () => {
    const read = () => ({
      text: document.body.textContent,
      buttons: screen.getAllByRole('button').map((button) => button.textContent),
      titles: screen.getAllByRole('button').map((button) => button.getAttribute('title')),
    });
    show('?token=abc');
    await titled(accountTexts.invitation.title);
    const kit = read();
    cleanup();

    const label = 'Toon wat je typt';
    show('?token=abc', {
      texts: { invitation: { title: 'Welkom bij het team' }, login: { visibilityLabel: label } },
    });

    await titled('Welkom bij het team');
    const own = read();
    expect(screen.getByLabelText(accountTexts.invitation.passwordLabel)).toBeDefined();
    expect(screen.getByLabelText(accountTexts.invitation.repeat)).toBeDefined();
    expect(screen.getByText(accountTexts.invitation.help)).toBeDefined();
    expect(own.buttons).toStrictEqual([label, label, accountTexts.invitation.submit]);
    expect(own.titles).toStrictEqual([label, label, null]);
    expect(kit.buttons).toStrictEqual([
      accountTexts.login.visibilityLabel,
      accountTexts.login.visibilityLabel,
      accountTexts.invitation.submit,
    ]);
    // Nothing else differs from the screen with the kit texts: the first match of the title is the heading.
    expect(own.text).toBe(
      kit.text
        .replace(accountTexts.invitation.title, 'Welkom bij het team')
        .replaceAll(accountTexts.login.visibilityLabel, label),
    );
  });

  test('account-module/AC-55: a refused token of a reset link shows RESET_LINK_INVALID in force, not the invitation text', async () => {
    const { server } = show('?token=abc&soort=reset', { reply: answer(400, { code: 'INVALID_TOKEN' }) });
    await titled(accountTexts.invitation.resetTitle);

    await setPassword();

    await waitFor(() => {
      expect(screen.queryByRole('alert')?.textContent).toBe('Deze resetlink doet het hier niet meer.');
    });
    expect(screen.queryByText('Deze uitnodiging doet het hier niet meer.')).toBeNull();
    expect(server).toHaveBeenCalledTimes(1);
  });
});

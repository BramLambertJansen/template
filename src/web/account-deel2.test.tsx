import { QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from 'vitest';
import { uiTexts } from '#core/web/copy/ui.ts';
import { createQueryClient } from '#core/web/lib/query.ts';
import { ErrorTextsProvider } from '#core/web/ui/error-texts.tsx';
import { textLinkClasses } from '#core/web/ui/text-link.tsx';
import { ToastProvider } from '#core/web/ui/toast.tsx';
import { errorTexts } from '#web/copy/errors.ts';
import { copy } from '#web/copy/ui.ts';
import { createAppRouter } from '#web/lib/router.ts';
import { accountPaths } from '#shared/account.ts';

const { sessions: sessionTexts, email: emailTexts, confirmEmail } = copy.account;
// The accessible name of the button that ends a session holds the device of its row.
const revokeName = (session: { readonly device: string }) => `${sessionTexts.revoke} ${session.device}`;

// Spec eigen-account, part 2: the Sessies and E-mailadres sections on /account and the /email-bevestigen page, with
// verbatim texts from the spec. The API is mocked here (the real flows are in e2e/eigen-account-deel2.spec.ts). jsdom
// does not know showModal; the stub only opens.
const original = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'showModal');
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  // jsdom does not know close either; Dialog calls it once `open` becomes false again (confirm or cancel).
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

interface Call {
  readonly method: string;
  readonly url: string;
  readonly body: unknown;
}

interface Session {
  readonly id: string;
  readonly device: string;
  readonly createdAt: string;
  readonly lastActiveAt: string;
  readonly current: boolean;
}

const HERE: Session = {
  id: 's1',
  device: 'Chrome on Windows',
  createdAt: '2026-10-11T08:00:00Z',
  lastActiveAt: '2026-10-11T09:00:00Z',
  current: true,
};
const PHONE: Session = { ...HERE, id: 's2', device: 'Safari on iOS', current: false };
const LAPTOP: Session = { ...HERE, id: 's3', device: 'Firefox on Linux', current: false };

interface Options {
  readonly path?: string;
  readonly me?: { name: string; email: string } | null;
  readonly sessions?: readonly Session[];
  // Response to POST /api/auth/change-email and /api/me/email/bevestigen; succeeds by default.
  readonly changeEmail?: { status: number; body: unknown };
  readonly confirm?: { status: number; body: unknown };
  // Response to DELETE /api/me/sessions/:id; succeeds by default.
  readonly revoke?: { status: number; body: unknown };
}

function reply(status: number, body: unknown): Promise<Response> {
  return Promise.resolve(new Response(JSON.stringify(body), { status }));
}

function show({
  path = accountPaths.account,
  me = { name: 'Anna de Vries', email: 'anna@example.test' },
  changeEmail = { status: 200, body: { status: true } },
  confirm = { status: 200, body: { stap: 'oud' } },
  ...options
}: Options = {}) {
  const calls: Call[] = [];
  let sessions = options.sessions ?? [HERE, PHONE];
  vi.stubGlobal('fetch', (input: string | URL | Request, init: RequestInit = {}) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.pathname : input.url;
    const method = init.method ?? 'GET';
    const body: unknown = typeof init.body === 'string' ? JSON.parse(init.body) : undefined;
    calls.push({ method, url, body });
    if (me === null) return reply(401, { code: 'UNAUTHENTICATED' });
    if (url.endsWith('/api/auth/change-email')) return reply(changeEmail.status, changeEmail.body);
    if (url === '/api/me/email/bevestigen') return reply(confirm.status, confirm.body);
    if (url === '/api/me/sessions/revoke-others') {
      sessions = sessions.filter((session) => session.current);
      return reply(200, null);
    }
    if (method === 'DELETE' && url.startsWith('/api/me/sessions/')) {
      if (options.revoke !== undefined) return reply(options.revoke.status, options.revoke.body);
      sessions = sessions.filter((session) => session.id !== url.slice('/api/me/sessions/'.length));
      return reply(200, null);
    }
    if (url.startsWith('/api/me/sessions')) return reply(200, { items: sessions });
    return reply(200, { id: 'u1', name: me.name, email: me.email, role: 'user' });
  });
  const queryClient = createQueryClient();
  const router = createAppRouter(queryClient, createMemoryHistory({ initialEntries: [path] }));
  render(
    <ErrorTextsProvider texts={errorTexts}>
      <QueryClientProvider client={queryClient}>
        <ToastProvider>
          <RouterProvider router={router} />
        </ToastProvider>
      </QueryClientProvider>
    </ErrorTextsProvider>,
  );
  return { router, calls };
}

async function sessionsTable() {
  return screen.findByRole('region', { name: sessionTexts.title });
}

describe('/account: section Sessions', () => {
  // CHANGED (spec privacy, part B): the Mijn gegevens card comes at the bottom of /account.
  test('the five sections are in the order of the spec', async () => {
    show();

    await screen.findByRole('heading', { level: 1, name: copy.account.title });
    await sessionsTable();
    const headings = within(screen.getByRole('main')).getAllByRole('heading', { level: 2 });
    expect(headings.map((heading) => heading.textContent)).toStrictEqual([
      copy.account.name.title,
      copy.account.password.title,
      sessionTexts.title,
      emailTexts.title,
      copy.account.export.title,
    ]);
  });

  test('columns, hidden column "Actions", devices and the label "This device"', async () => {
    show();

    const table = within(await sessionsTable());
    expect(table.getAllByRole('columnheader').map((header) => header.textContent)).toStrictEqual([
      sessionTexts.device,
      sessionTexts.createdAt,
      sessionTexts.lastActive,
      sessionTexts.actions,
    ]);
    const [, hereRow, phoneRow] = table.getAllByRole('row');
    expect(within(hereRow ?? document.body).getByText('Chrome on Windows')).toBeTruthy();
    expect(within(hereRow ?? document.body).getByText(sessionTexts.current)).toBeTruthy();
    expect(within(phoneRow ?? document.body).getByText('Safari on iOS')).toBeTruthy();
  });

  test('AC-6: the own session has no button "End"; another one does', async () => {
    show();

    const table = within(await sessionsTable());
    const [, hereRow, phoneRow] = table.getAllByRole('row');
    // No button at all: a way to end the own session under another name would be just as wrong.
    expect(within(hereRow ?? document.body).queryByRole('button')).toBeNull();
    expect(within(phoneRow ?? document.body).getByRole('button', { name: revokeName(PHONE) })).toBeTruthy();
  });

  test('AC-6: End opens the dialog with the device; the focus is on Cancel; Cancel sends nothing', async () => {
    const { calls } = show();
    const table = within(await sessionsTable());
    fireEvent.click(table.getByRole('button', { name: revokeName(PHONE) }));

    const dialog = await screen.findByRole('alertdialog', { name: sessionTexts.revokeDialog.title });
    expect(within(dialog).getByText(sessionTexts.revokeDialog.description(PHONE.device))).toBeTruthy();
    expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: uiTexts.cancel }));
    fireEvent.click(within(dialog).getByRole('button', { name: uiTexts.cancel }));

    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).toBeNull();
    });
    expect(calls.some((call) => call.method === 'DELETE')).toBe(false);
  });

  test('AC-6: confirming sends DELETE /api/me/sessions/s2, shows the message and removes the row from the list', async () => {
    const { calls } = show();
    fireEvent.click(within(await sessionsTable()).getByRole('button', { name: revokeName(PHONE) }));
    const dialog = await screen.findByRole('alertdialog', { name: sessionTexts.revokeDialog.title });

    fireEvent.click(within(dialog).getByRole('button', { name: sessionTexts.revokeDialog.confirm }));

    expect(await screen.findByText(sessionTexts.revokeDialog.done)).toBeTruthy();
    expect(calls).toContainEqual({ method: 'DELETE', url: '/api/me/sessions/s2', body: undefined });
    await waitFor(() => {
      expect(screen.queryByText('Safari on iOS')).toBeNull();
    });
    expect(screen.getByText(sessionTexts.current)).toBeTruthy();
  });

  test('web-kit-correctheid/AC-7: a failure to end a session is shown in the dialog, which stays open', async () => {
    show({ revoke: { status: 500, body: { code: 'INTERNAL_ERROR', requestId: 'req-session' } } });
    fireEvent.click(within(await sessionsTable()).getByRole('button', { name: revokeName(PHONE) }));
    const dialog = await screen.findByRole('alertdialog', { name: sessionTexts.revokeDialog.title });

    fireEvent.click(within(dialog).getByRole('button', { name: sessionTexts.revokeDialog.confirm }));

    expect(await within(dialog).findByText('req-session')).toBeTruthy();
    expect(within(dialog).getByText(errorTexts.INTERNAL_ERROR).getAttribute('role')).toBe('alert');
    // Not also (or only) on the page behind the modal, which is inert under showModal().
    expect(screen.getAllByText(errorTexts.INTERNAL_ERROR)).toHaveLength(1);

    fireEvent.click(within(dialog).getByRole('button', { name: uiTexts.cancel }));
    fireEvent.click(within(await sessionsTable()).getByRole('button', { name: revokeName(PHONE) }));
    const again = await screen.findByRole('alertdialog', { name: sessionTexts.revokeDialog.title });
    expect(within(again).queryByText(errorTexts.INTERNAL_ERROR)).toBeNull();
  });

  test('AC-7: "End all other sessions": dialog, POST revoke-others, only "This device" remains', async () => {
    const { calls } = show({ sessions: [HERE, PHONE, LAPTOP] });
    await sessionsTable();
    fireEvent.click(screen.getByRole('button', { name: sessionTexts.revokeOthers }));

    const texts = sessionTexts.revokeOthersDialog;
    const dialog = await screen.findByRole('alertdialog', { name: texts.title });
    expect(within(dialog).getByText(texts.description)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: texts.confirm }));

    expect(await screen.findByText(texts.done)).toBeTruthy();
    expect(calls).toContainEqual({ method: 'POST', url: '/api/me/sessions/revoke-others', body: {} });
    await waitFor(() => {
      expect(within(screen.getByRole('region', { name: sessionTexts.title })).getAllByRole('row')).toHaveLength(2);
    });
    expect(screen.queryByText('Safari on iOS')).toBeNull();
    expect(screen.queryByText('Firefox on Linux')).toBeNull();
  });
});

describe('/account: section Email address', () => {
  test('shows the current address, the field and the button', async () => {
    show();

    expect(await screen.findByText(emailTexts.current('anna@example.test'))).toBeTruthy();
    expect(screen.getByRole('textbox', { name: emailTexts.label })).toBeTruthy();
    expect(screen.getByRole('button', { name: emailTexts.submit })).toBeTruthy();
  });

  test('same address, also with different capitals: "This is already your email address." and no request', async () => {
    const { calls } = show();

    fireEvent.change(await screen.findByRole('textbox', { name: emailTexts.label }), {
      target: { value: 'ANNA@Example.test' },
    });
    fireEvent.click(screen.getByRole('button', { name: emailTexts.submit }));

    expect(await screen.findByText(emailTexts.same)).toBeTruthy();
    expect(calls.some((call) => call.url.includes('change-email'))).toBe(false);
  });

  test('not a valid address: field error and no request', async () => {
    const { calls } = show();

    fireEvent.change(await screen.findByRole('textbox', { name: emailTexts.label }), {
      target: { value: 'no-address' },
    });
    fireEvent.click(screen.getByRole('button', { name: emailTexts.submit }));

    await waitFor(() => {
      expect(screen.getByRole('textbox', { name: emailTexts.label }).getAttribute('aria-invalid')).toBe('true');
    });
    expect(calls.some((call) => call.url.includes('change-email'))).toBe(false);
  });

  test('AC-8: requesting: POST /api/auth/change-email with newEmail and the spec text with the current address', async () => {
    const { calls } = show();

    fireEvent.change(await screen.findByRole('textbox', { name: emailTexts.label }), {
      target: { value: 'nieuw@example.test' },
    });
    fireEvent.click(screen.getByRole('button', { name: emailTexts.submit }));

    expect((await screen.findByRole('status')).textContent).toBe(emailTexts.requested('anna@example.test'));
    const request = calls.find((call) => call.url.endsWith('/api/auth/change-email'));
    expect(request?.method).toBe('POST');
    expect(request?.body).toMatchObject({ newEmail: 'nieuw@example.test' });
  });

  test('AC-10: SESSION_NOT_FRESH shows "Sign in again to change this." as a message', async () => {
    show({ changeEmail: { status: 403, body: { code: 'SESSION_NOT_FRESH', message: 'Session is not fresh' } } });

    fireEvent.change(await screen.findByRole('textbox', { name: emailTexts.label }), {
      target: { value: 'nieuw@example.test' },
    });
    fireEvent.click(screen.getByRole('button', { name: emailTexts.submit }));

    expect((await screen.findByRole('alert')).textContent).toBe(errorTexts.SESSION_NOT_FRESH);
    expect(screen.queryByText(emailTexts.requested('anna@example.test'))).toBeNull();
  });
});

describe('/email-bevestigen', () => {
  test('anonymous: to /login with the return path (including the token)', async () => {
    const { router } = show({ path: `${accountPaths.emailConfirm}?token=abc`, me: null });

    await waitFor(() => {
      expect(router.state.location.pathname).toBe(accountPaths.login);
    });
    expect(router.state.location.search).toEqual({ redirect: `${accountPaths.emailConfirm}?token=abc` });
  });

  test('shows the title and the button "Confirm"; nothing is sent until you click (no GET confirmation)', async () => {
    const { calls } = show({ path: `${accountPaths.emailConfirm}?token=abc` });

    expect(await screen.findByRole('heading', { level: 1, name: confirmEmail.title })).toBeTruthy();
    expect(screen.getByRole('button', { name: confirmEmail.submit })).toBeTruthy();
    expect(calls.some((call) => call.url.includes('bevestigen'))).toBe(false);
  });

  test('step 1: POST /api/me/email/bevestigen with the token and the text about the new link', async () => {
    const { calls } = show({
      path: `${accountPaths.emailConfirm}?token=abc`,
      confirm: { status: 200, body: { stap: 'oud' } },
    });

    fireEvent.click(await screen.findByRole('button', { name: confirmEmail.submit }));

    expect(await screen.findByText(confirmEmail.oldDone)).toBeTruthy();
    expect(calls).toContainEqual({ method: 'POST', url: '/api/me/email/bevestigen', body: { token: 'abc' } });
    expect(screen.queryByRole('link', { name: confirmEmail.toAccount })).toBeNull();
  });

  test('AC-8: step 2: "Your email address has been changed." with the link "Go to My account"', async () => {
    show({ path: `${accountPaths.emailConfirm}?token=abc`, confirm: { status: 200, body: { stap: 'nieuw' } } });

    fireEvent.click(await screen.findByRole('button', { name: confirmEmail.submit }));

    expect(await screen.findByText(confirmEmail.newDone)).toBeTruthy();
    expect(screen.getByRole('link', { name: confirmEmail.toAccount }).getAttribute('href')).toBe(accountPaths.account);
  });

  test('text-link/AC-7: "Go to My account" is a TextLink: underlined, href /account', async () => {
    show({ path: `${accountPaths.emailConfirm}?token=abc`, confirm: { status: 200, body: { stap: 'nieuw' } } });

    fireEvent.click(await screen.findByRole('button', { name: confirmEmail.submit }));

    const link = await screen.findByRole('link', { name: confirmEmail.toAccount });
    expect(link.getAttribute('href')).toBe(accountPaths.account);
    expect(link.className.split(' ')).toEqual(expect.arrayContaining(textLinkClasses.split(' ')));
  });

  test('AC-11: EMAIL_LINK_INVALID: the spec text as a message and the button stays usable', async () => {
    show({
      path: `${accountPaths.emailConfirm}?token=abc`,
      confirm: { status: 409, body: { code: 'EMAIL_LINK_INVALID' } },
    });

    fireEvent.click(await screen.findByRole('button', { name: confirmEmail.submit }));

    expect((await screen.findByRole('alert')).textContent).toBe(errorTexts.EMAIL_LINK_INVALID);
  });

  test('without a token in the link: the same error message and no request', async () => {
    const { calls } = show({ path: accountPaths.emailConfirm });

    expect((await screen.findByRole('alert')).textContent).toBe(errorTexts.EMAIL_LINK_INVALID);
    expect(calls.some((call) => call.url.includes('bevestigen'))).toBe(false);
  });
});

import { uiTexts } from '#core/web/copy/ui.ts';
import { QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { createQueryClient } from '#core/web/lib/query.ts';
import { ErrorTextsProvider } from '#core/web/ui/error-texts.tsx';
import { ToastProvider } from '#core/web/ui/toast.tsx';
import { errorTexts } from '#web/copy/errors.ts';
import { copy } from '#web/copy/ui.ts';
import { createAppRouter } from '#web/lib/router.ts';
import { accountPaths } from '#shared/account.ts';

// A failed background refresh keeps the screen, the typed input, new recovery codes and the list rows. The files list is
// in src/web/files-refresh-failure.test.tsx.
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const failures = [
  [500, 'INTERNAL_ERROR'],
  [429, 'RATE_LIMITED'],
] as const;

async function show(path: string) {
  let failure: { status: number; code: string } | null = null;
  vi.stubGlobal('fetch', (input: string | URL | Request) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.pathname : input.url;
    const json = (status: number, body: unknown) => Promise.resolve(new Response(JSON.stringify(body), { status }));
    if (url.endsWith('/api/auth/two-factor/generate-backup-codes'))
      return json(200, { status: true, backupCodes: ['code-one', 'code-two'] });
    if (url.startsWith('/api/health')) return json(200, {});
    if (url.startsWith('/api/me/sessions')) return json(200, { items: [] });
    if (failure !== null) return json(failure.status, { code: failure.code });
    if (url.startsWith('/api/accounts')) {
      const account = { id: 'a1', name: 'Bert', email: 'bert@x.test', role: 'user', status: 'active' };
      const rest = { createdAt: '2026-10-21T08:00:00Z', lastLoginAt: null, invitation: null };
      return json(200, {
        items: [{ ...account, ...rest, deactivated: false, blocked: false }],
        page: 1,
        pageSize: 25,
        total: { count: 26, more: false },
      });
    }
    return json(200, { id: 'u1', name: 'Anna', email: 'a@x.test', role: 'admin', twoFactor: true });
  });
  const queryClient = createQueryClient();
  const defaults = queryClient.getDefaultOptions();
  queryClient.setDefaultOptions({ ...defaults, queries: { ...defaults.queries, retryDelay: 0 } });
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
  await screen.findByRole('heading', { level: 1 });
  return async (status: number, code: string, queryKey: readonly string[]) => {
    failure = { status, code };
    await act(() => queryClient.refetchQueries({ queryKey, exact: queryKey[0] === 'me' }));
  };
}

for (const [status, code] of failures) {
  test(`/account keeps typed input and new recovery codes when a refetch of me fails (${String(status)})`, async () => {
    const fail = await show(accountPaths.account);
    const name = await screen.findByRole('textbox', { name: copy.account.name.label });
    fireEvent.change(name, { target: { value: 'Half typed' } });
    const section = screen.getByRole('button', { name: copy.account.backupCodes.submit }).closest('form');
    if (section === null) throw new Error('no recovery code form');
    fireEvent.change(within(section).getByLabelText(copy.account.backupCodes.current), {
      target: { value: 'password-value' },
    });
    fireEvent.click(within(section).getByRole('button', { name: copy.account.backupCodes.submit }));
    await screen.findByText('code-one');

    await fail(status, code, ['me']);

    expect(await screen.findByText(new RegExp(uiTexts.refreshFailed.replaceAll('.', String.raw`\.`)))).toBeDefined();
    expect(screen.getByRole('textbox', { name: copy.account.name.label })).toBe(name);
    expect(screen.getByDisplayValue('Half typed')).toBe(name);
    expect(screen.getByText('code-two')).toBeDefined();
  });

  test(`page-buttons/AC-32: the account list keeps its rows, range and buttons when a refresh fails (${String(status)})`, async () => {
    const fail = await show(accountPaths.accounts);
    await screen.findByText('bert@x.test');
    const range = await screen.findByText(uiTexts.pageRange('1', '25', '26'));
    const next = screen.getByRole('link', { name: uiTexts.nextPage });
    await fail(status, code, ['accounts']);
    expect(await screen.findByText(new RegExp(uiTexts.refreshFailed.replaceAll('.', String.raw`\.`)))).toBeDefined();
    expect(screen.getByText('bert@x.test')).toBeDefined();
    expect(range.isConnected).toBe(true);
    expect(range.textContent).toBe(uiTexts.pageRange('1', '25', '26'));
    expect(screen.getByRole('link', { name: uiTexts.nextPage })).toBe(next);
    expect(screen.getByRole('link', { name: uiTexts.page('2') })).toBeDefined();
  });
}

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

// A failed background refresh keeps the screen, the typed input, new recovery codes and the list rows.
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
      return json(200, { status: true, backupCodes: ['code-een', 'code-twee'] });
    if (url.startsWith('/api/health')) return json(200, {});
    if (url.startsWith('/api/me/sessions')) return json(200, { items: [] });
    if (failure !== null) return json(failure.status, { code: failure.code });
    if (url.startsWith('/api/files')) {
      const file = { id: 'f1', filename: 'offerte.pdf', contentType: 'application/pdf', sizeBytes: 1 };
      return json(200, { items: [{ ...file, createdAt: '2026-11-30T10:00:00Z' }], nextCursor: null });
    }
    if (url.startsWith('/api/accounts')) {
      const account = { id: 'a1', naam: 'Bert', email: 'bert@x.test', rol: 'user', status: 'actief' };
      const rest = { aangemaakt: '2026-10-21T08:00:00Z', laatstIngelogd: null, uitnodiging: null };
      return json(200, {
        items: [{ ...account, ...rest, gedeactiveerd: false, geblokkeerd: false }],
        nextCursor: null,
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
  test(`/account houdt getypte invoer en nieuwe herstelcodes bij een mislukte refetch van me (${String(status)})`, async () => {
    const fail = await show(accountPaths.account);
    const naam = await screen.findByRole('textbox', { name: 'Naam' });
    fireEvent.change(naam, { target: { value: 'Half getypt' } });
    const section = screen.getByRole('button', { name: copy.account.backupCodes.submit }).closest('form');
    if (section === null) throw new Error('geen herstelcodeformulier');
    fireEvent.change(within(section).getByLabelText(copy.account.backupCodes.current), {
      target: { value: 'wachtwoord' },
    });
    fireEvent.click(within(section).getByRole('button', { name: copy.account.backupCodes.submit }));
    await screen.findByText('code-een');

    await fail(status, code, ['me']);

    expect(await screen.findByText(/Verversen is niet gelukt\./)).toBeDefined();
    expect(screen.getByRole('textbox', { name: 'Naam' })).toBe(naam);
    expect(screen.getByDisplayValue('Half getypt')).toBe(naam);
    expect(screen.getByText('code-twee')).toBeDefined();
  });

  test(`de bestandenlijst houdt haar rijen bij een mislukte verversing (${String(status)})`, async () => {
    const fail = await show('/bestanden');
    await screen.findByText('offerte.pdf');
    await fail(status, code, ['files']);
    expect(await screen.findByText(/Verversen is niet gelukt\./)).toBeDefined();
    expect(screen.getByText('offerte.pdf')).toBeDefined();
  });

  test(`de accountlijst houdt haar rijen bij een mislukte verversing (${String(status)})`, async () => {
    const fail = await show(accountPaths.accounts);
    await screen.findByText('bert@x.test');
    await fail(status, code, ['accounts']);
    expect(await screen.findByText(/Verversen is niet gelukt\./)).toBeDefined();
    expect(screen.getByText('bert@x.test')).toBeDefined();
  });
}

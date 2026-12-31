import { uiTexts } from '#core/web/copy/ui.ts';
import { QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { createQueryClient } from '#core/web/lib/query.ts';
import { ErrorTextsProvider } from '#core/web/ui/error-texts.tsx';
import { ToastProvider } from '#core/web/ui/toast.tsx';
import { errorTexts } from '#web/copy/errors.ts';
import { createAppRouter } from '#web/lib/router.ts';

// A failed background refresh keeps the rows of the files list (the files feature of the app).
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
    if (url.startsWith('/api/health')) return json(200, {});
    if (url.startsWith('/api/me/sessions')) return json(200, { items: [] });
    if (failure !== null) return json(failure.status, { code: failure.code });
    if (url.startsWith('/api/files')) {
      const file = { id: 'f1', filename: 'quote.pdf', contentType: 'application/pdf', sizeBytes: 1 };
      const items = [{ ...file, createdAt: '2026-11-30T10:00:00Z' }];
      return json(200, { items, page: 1, pageSize: 25, total: { count: 1, more: false } });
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
    await act(() => queryClient.refetchQueries({ queryKey }));
  };
}

for (const [status, code] of failures) {
  test(`the file list keeps its rows when a refresh fails (${String(status)})`, async () => {
    const fail = await show('/bestanden');
    await screen.findByText('quote.pdf');
    await fail(status, code, ['files']);
    expect(await screen.findByText(new RegExp(uiTexts.refreshFailed.replaceAll('.', String.raw`\.`)))).toBeDefined();
    expect(screen.getByText('quote.pdf')).toBeDefined();
  });
}

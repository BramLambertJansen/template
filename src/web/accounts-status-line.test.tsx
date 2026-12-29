import { QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { createQueryClient } from '#core/web/lib/query.ts';
import { ErrorTextsProvider } from '#core/web/ui/error-texts.tsx';
import { ToastProvider } from '#core/web/ui/toast.tsx';
import { errorTexts } from '#web/copy/errors.ts';
import { copy } from '#web/copy/ui.ts';
import { createAppRouter } from '#web/lib/router.ts';
import { accountPaths } from '#shared/account.ts';

// typografie-en-layout/AC-9: the status line of the account list via Text; the API is mocked as in routes.test.tsx.
// The source requirement (no more text-sm/text-muted-foreground in accounts-page.tsx) is in
// test/ui/typografie-en-layout.test.ts.
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const admin = { id: 'a1', name: 'Bea Beheer', email: 'bea@example.test', role: 'admin' };

function account(id: string, naam: string) {
  return {
    id,
    naam,
    email: `${id}@example.test`,
    rol: 'user',
    status: 'actief',
    aangemaakt: '2026-10-21T08:00:00Z',
    laatstIngelogd: null,
    gedeactiveerd: false,
    geblokkeerd: false,
    uitnodiging: null,
  };
}

function show(nextCursor: string | null) {
  vi.stubGlobal('fetch', (input: string) => {
    if (input.endsWith('/api/me')) return Promise.resolve(new Response(JSON.stringify(admin)));
    const items = [account('u1', 'Anna'), account('u2', 'Bram')];
    return Promise.resolve(new Response(JSON.stringify({ items, nextCursor })));
  });
  const queryClient = createQueryClient();
  const router = createAppRouter(queryClient, createMemoryHistory({ initialEntries: [accountPaths.accounts] }));
  render(
    <ErrorTextsProvider texts={errorTexts}>
      <QueryClientProvider client={queryClient}>
        <ToastProvider>
          <RouterProvider router={router} />
        </ToastProvider>
      </QueryClientProvider>
    </ErrorTextsProvider>,
  );
}

// typografie-en-layout/AC-9
test.each([
  [null, copy.accounts.shown(2, false)],
  ['next', copy.accounts.shown(2, true)],
])(
  'typografie-en-layout/AC-9: status line with aria-live="polite" and text through Text (cursor %s)',
  async (cursor, text) => {
    show(cursor);
    const line = await screen.findByText(text, {}, { timeout: 5000 });
    expect(line.tagName).toBe('P');
    expect(line.getAttribute('aria-live')).toBe('polite');
    // Text size="sm" tone="muted" yields font-normal from the recipe besides these two; the old utility classes not.
    expect([...line.classList]).toEqual(expect.arrayContaining(['text-sm', 'text-muted-foreground', 'font-normal']));
  },
);

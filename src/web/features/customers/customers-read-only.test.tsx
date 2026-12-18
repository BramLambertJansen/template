import { QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { createQueryClient } from '#core/web/lib/query.ts';
import { ErrorTextsProvider } from '#core/web/ui/error-texts.tsx';
import { ToastProvider } from '#core/web/ui/toast.tsx';
import { errorTexts } from '#web/copy/errors.ts';
import { createAppRouter } from '#web/lib/router.ts';

// Spec customers (customers/AC-17): create, edit and delete only with customers:write. No registered role has read
// without write, so the page's can() refuses customers:write here; the route guard (permissions.can) stays real.
vi.mock('#shared/permissions.ts', async (importOriginal) => {
  const original = await importOriginal<typeof import('#shared/permissions.ts')>();
  return {
    ...original,
    can: (...args: Parameters<typeof original.can>) => args[1] !== 'customers:write' && original.can(...args),
  };
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const ADA = {
  id: '00000000-0000-4000-8000-00000000000a',
  name: 'Ada Lovelace',
  email: 'ada@example.com',
  note: null,
  createdAt: '2026-11-30T10:00:00Z',
  updatedAt: '2026-11-30T10:00:00Z',
};

function reply(body: unknown): Promise<Response> {
  return Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));
}

function show() {
  vi.stubGlobal('fetch', (input: string) =>
    input.endsWith('/api/me')
      ? reply({ id: 'u1', name: 'Anna de Vries', email: 'a@x.test', role: 'user' })
      : reply({ items: [ADA], nextCursor: null }),
  );
  const queryClient = createQueryClient();
  const router = createAppRouter(queryClient, createMemoryHistory({ initialEntries: ['/klanten'] }));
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

describe('customers/AC-17: without customers:write the page only lists', () => {
  test('customers/AC-17: the list shows, but no add, edit or delete button and no actions column', async () => {
    show();
    expect(await screen.findByRole('cell', { name: 'Ada Lovelace' })).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Klant toevoegen' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Bewerken' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Verwijderen' })).toBeNull();
    expect(screen.queryByRole('columnheader', { name: 'Acties' })).toBeNull();
  });
});

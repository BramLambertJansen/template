import { cleanup, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createRootRoute, createRouter, createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { afterEach, expect, test, vi } from 'vitest';
import { designSystemTexts } from '#core/web/copy/design-system.ts';
import { overrideTexts } from '#core/web/copy/override.ts';
import { ToastProvider } from '#core/web/ui/toast.tsx';
import { copy } from '#web/copy/ui.ts';
import type * as ui from '#web/copy/ui.ts';
import { DesignSystemPage } from './design-system-page.tsx';

// The copy of the app as its own object, so that this file can put overridden kit groups in it.
vi.mock('#web/copy/ui.ts', async (importOriginal) => {
  const original = await importOriginal<typeof ui>();
  return { ...original, copy: { ...original.copy } };
});

afterEach(cleanup);

test('kit-app-parts/AC-13: /design-system shows the own texts, and the kit text where there is no override', async () => {
  Object.assign(
    copy,
    overrideTexts(designSystemTexts, {
      designSystem: { title: 'Onze gereedschapskist' },
      schillen: { schilLabel: 'Onze indeling' },
    }),
  );
  const route = createRootRoute({ component: DesignSystemPage });
  const router = createRouter({
    routeTree: route,
    history: createMemoryHistory({ initialEntries: ['/?vak=schillen'] }),
  });
  render(
    <ToastProvider>
      <QueryClientProvider client={new QueryClient()}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </ToastProvider>,
  );

  expect(await screen.findByRole('heading', { level: 1, name: 'Onze gereedschapskist' })).toBeTruthy();
  expect(screen.getByRole('group', { name: 'Onze indeling' })).toBeTruthy();
  expect(screen.getByRole('group', { name: 'Number of navigation items' })).toBeTruthy();
});

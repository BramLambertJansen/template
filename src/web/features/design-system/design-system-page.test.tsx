import { uiTexts } from '#core/web/copy/ui.ts';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createRootRoute, createRouter, createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { afterEach, expect, test } from 'vitest';
import { ToastProvider } from '#core/web/ui/toast.tsx';
import { DesignSystemPage } from './design-system-page.tsx';

// Catalogue: the Toast section shows the kit toasts with two buttons. ToastProvider renders the notices itself (spec
// schillen).
afterEach(cleanup);

// Spec designsystem-toolbox: the Toast section is in the Meldingen en status tab.
function setup() {
  const route = createRootRoute({ component: DesignSystemPage });
  const router = createRouter({
    routeTree: route,
    history: createMemoryHistory({ initialEntries: ['/?vak=meldingen'] }),
  });
  return render(
    <ToastProvider>
      <QueryClientProvider client={new QueryClient()}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </ToastProvider>,
  );
}

test('de sectie Toast heeft de knoppen "Show success toast" en "Show error toast"', async () => {
  setup();
  expect(await screen.findByRole('heading', { name: 'Toast' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Show success toast' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Show error toast' })).toBeTruthy();
});

test('"Show success toast" voegt een toast met sluitknop toe aan de status-meldingen', async () => {
  setup();
  await screen.findByRole('heading', { name: 'Toast' });
  // The Notice example section already has a role=status itself; the toast comes on top.
  const before = screen.getAllByRole('status').length;
  expect(screen.queryByRole('button', { name: uiTexts.close })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Show success toast' }));
  expect(screen.getAllByRole('status')).toHaveLength(before + 1);
  expect(screen.getByText('Change saved.')).toBeTruthy();
  expect(screen.getByRole('button', { name: uiTexts.close })).toBeTruthy();
});

test('"Show error toast" voegt een toast in role=alert toe', async () => {
  setup();
  await screen.findByRole('heading', { name: 'Toast' });
  // The Notice example section already has a role=alert itself; the toast comes on top.
  const before = screen.getAllByRole('alert').length;
  fireEvent.click(screen.getByRole('button', { name: 'Show error toast' }));
  expect(screen.getAllByRole('alert')).toHaveLength(before + 1);
  expect(screen.getByText('Could not save. Try again later.')).toBeTruthy();
  expect(screen.getByRole('button', { name: uiTexts.close })).toBeTruthy();
});

import { uiTexts } from '#core/web/copy/ui.ts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from '@tanstack/react-router';
import { afterEach, expect, test } from 'vitest';
import { AsyncAndErrorSections } from './additional-examples.tsx';

afterEach(cleanup);

function renderSections() {
  const route = createRootRoute({ component: AsyncAndErrorSections });
  const router = createRouter({ routeTree: route, history: createMemoryHistory({ initialEntries: ['/'] }) });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

// e2e/design-system.spec.ts looks for exactly one status after "Opnieuw proberen" in the region "RouteError en
// NotFound"; a CopyButton always renders an (empty) status, so the reference example is in its own section (spec
// foutreferentie).
test('the region RouteError and NotFound has exactly one status after trying again and no reference', async () => {
  renderSections();
  const errors = within(await screen.findByRole('region', { name: 'RouteError and NotFound' }));
  fireEvent.click(errors.getByRole('button', { name: uiTexts.retry }));
  expect(errors.getAllByRole('status').map((status) => status.textContent)).toStrictEqual(['Tried again (example).']);
  expect(errors.queryByRole('button', { name: uiTexts.copyErrorReference })).toBeNull();
});

test('foutreferentie/AC-17: the section ErrorReference shows a fictional server error with a reference and a copy button', async () => {
  renderSections();
  const reference = within(await screen.findByRole('region', { name: 'ErrorReference' }));
  expect(reference.getAllByText('3f6c2a9e-1b4d-4c8e-9a7f-2d5e8b1c0a64').length).toBeGreaterThan(0);
  expect(reference.getAllByRole('button', { name: uiTexts.copyErrorReference }).length).toBeGreaterThan(0);
});

import { uiTexts } from '#core/web/copy/ui.ts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import { RefreshErrorExample } from './refresh-example.tsx';

afterEach(cleanup);

test('de mislukte verversing houdt de inhoud staan met een melding; opnieuw proberen en afronden haalt die weg', async () => {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RefreshErrorExample />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
  fireEvent.click(screen.getByRole('button', { name: 'Let refreshing fail' }));
  expect((await screen.findByRole('alert')).textContent).toContain(uiTexts.refreshFailed);
  expect(screen.getByText('Existing data')).toBeDefined();
  fireEvent.click(screen.getByRole('button', { name: uiTexts.retry }));
  fireEvent.click(screen.getByRole('button', { name: 'Finish refreshing' }));
  expect(await screen.findByText('Refreshed data')).toBeDefined();
  expect(screen.queryByRole('alert')).toBeNull();
});

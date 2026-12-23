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
  fireEvent.click(screen.getByRole('button', { name: 'Verversen' }));
  fireEvent.click(screen.getByRole('button', { name: 'Verversen laten mislukken' }));
  expect((await screen.findByRole('alert')).textContent).toContain('Verversen is niet gelukt.');
  expect(screen.getByText('Bestaande gegevens')).toBeDefined();
  fireEvent.click(screen.getByRole('button', { name: 'Opnieuw proberen' }));
  fireEvent.click(screen.getByRole('button', { name: 'Verversen afronden' }));
  expect(await screen.findByText('Vernieuwde gegevens')).toBeDefined();
  expect(screen.queryByRole('alert')).toBeNull();
});

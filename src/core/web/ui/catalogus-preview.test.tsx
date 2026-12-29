import { uiTexts } from '../copy/ui.ts';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from '@tanstack/react-router';
import { afterEach, expect, test } from 'vitest';
import { CenteredCard } from './centered-card.tsx';
import { PageTitle } from './page-title.tsx';
import { NotFound, RouteError } from './route-error.tsx';

afterEach(cleanup);

test('screen examples keep one main and h1 and keep the real document title', () => {
  document.title = 'Overzichtspagina';
  render(
    <main>
      <h1>Overzichtspagina</h1>
      <CenteredCard preview title="Preview title">
        <p>Voorbeeld</p>
      </CenteredCard>
      <NotFound preview />
      <PageTitle preview title="Voorbeeldtitel" />
    </main>,
  );
  expect(screen.getAllByRole('main')).toHaveLength(1);
  expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
  expect(screen.getByRole('heading', { name: 'Preview title', level: 3 })).toBeTruthy();
  expect(screen.getByRole('heading', { name: uiTexts.notFoundTitle, level: 3 })).toBeTruthy();
  expect(document.title).toBe('Overzichtspagina');
});

test('the error preview uses reset and does not change the real document title', async () => {
  document.title = 'Overzichtspagina';
  let resets = 0;
  function Preview() {
    return (
      <RouteError
        preview
        error={new Error('Voorbeeld')}
        reset={() => {
          resets += 1;
        }}
      />
    );
  }
  const root = createRootRoute({ component: Preview });
  const router = createRouter({ routeTree: root, history: createMemoryHistory({ initialEntries: ['/'] }) });
  render(<RouterProvider router={router} />);
  fireEvent.click(await screen.findByRole('button', { name: uiTexts.retry }));
  expect(resets).toBe(1);
  expect(screen.queryByRole('main')).toBeNull();
  expect(document.title).toBe('Overzichtspagina');
});

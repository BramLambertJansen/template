import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from '@tanstack/react-router';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { devTextsEn } from './texts.en.ts';
import { devTextsNl } from './texts.nl.ts';

afterEach(cleanup);

// Spec ui-language: the dev role switcher takes its texts from the set of APP_LANGUAGE.
describe('DevRoleSwitcher follows APP_LANGUAGE', () => {
  test.each([
    ['en', devTextsEn],
    ['nl', devTextsNl],
  ] as const)('%s', async (language, texts) => {
    vi.resetModules();
    vi.doMock('#shared/app.ts', () => ({ APP_NAME: 'App-template', APP_LANGUAGE: language }));
    const { DevRoleSwitcher } = await import('./role-switcher.tsx');
    const root = createRootRoute({ component: DevRoleSwitcher });
    const router = createRouter({ routeTree: root, history: createMemoryHistory({ initialEntries: ['/'] }) });
    render(
      <QueryClientProvider client={new QueryClient()}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    );

    expect(await screen.findByRole('button', { name: texts.open })).toBeDefined();
    const panel = screen.getByRole('complementary', { hidden: true });
    expect(panel.getAttribute('aria-label')).toBe(texts.panel);
    expect(panel.querySelector('h2')?.textContent).toBe(texts.title);
    expect(panel.querySelector(`button[aria-label="${texts.close}"]`)).not.toBeNull();
  });
});

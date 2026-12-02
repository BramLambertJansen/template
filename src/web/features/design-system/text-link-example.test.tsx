import { createMemoryHistory, createRootRoute, createRouter, RouterContextProvider } from '@tanstack/react-router';
import { cleanup, render, within } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import * as ui from '#web/ui/index.ts';
import { exampleTarget } from './example-targets.ts';
import { TextLinkSection } from './text-link-example.tsx';

afterEach(cleanup);

test('text-link/AC-5: TextLink komt uit de barrel src/web/ui/index.ts', () => {
  expect(typeof ui.TextLink).toBe('function');
});

test('text-link/AC-5: het voorbeeld staat in #example-text-link in het vak Acties, met links naar pagina’s', () => {
  expect(exampleTarget('TextLink')?.id).toBe('example-text-link');
  expect(exampleTarget('TextLink')?.vak).toBe('acties');
  const router = createRouter({
    routeTree: createRootRoute(),
    history: createMemoryHistory({ initialEntries: ['/'] }),
  });
  const { container } = render(
    <RouterContextProvider router={router}>
      <TextLinkSection />
    </RouterContextProvider>,
  );
  const section = container.querySelector('#example-text-link');
  if (!(section instanceof HTMLElement)) throw new Error('#example-text-link ontbreekt');
  const links = within(section).getAllByRole('link');
  expect(links.length).toBeGreaterThan(0);
  for (const link of links) expect(link.getAttribute('href')).toMatch(/^\//);
});

import { createMemoryHistory, createRootRoute, createRouter, RouterContextProvider } from '@tanstack/react-router';
import { cleanup, render, within } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import * as ui from '#web/ui/kit.ts';
import { exampleTarget } from './example-targets.ts';
import { TextLinkSection } from './text-link-example.tsx';

afterEach(cleanup);

test('text-link/AC-5: TextLink comes from the barrel src/web/ui/kit.ts', () => {
  expect(typeof ui.TextLink).toBe('function');
});

test('text-link/AC-5: the example is in #example-text-link in the tab Actions, with links to pages', () => {
  expect(exampleTarget('TextLink')?.id).toBe('example-text-link');
  expect(exampleTarget('TextLink')?.section).toBe('acties');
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
  if (!(section instanceof HTMLElement)) throw new Error('#example-text-link is missing');
  const links = within(section).getAllByRole('link');
  expect(links.length).toBeGreaterThan(0);
  for (const link of links) expect(link.getAttribute('href')).toMatch(/^\//);
});

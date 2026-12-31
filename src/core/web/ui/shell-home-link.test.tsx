import { createMemoryHistory, createRootRoute, createRouter, RouterContextProvider } from '@tanstack/react-router';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test } from 'vitest';
import { uiTexts } from '../copy/ui.ts';
import { SidebarShell } from './sidebar-shell.tsx';
import type { NavItem } from './sidebar.tsx';
import { TopbarShell } from './topbar-shell.tsx';

afterEach(cleanup);

const NAV: readonly NavItem<string>[] = [{ label: 'Stock', href: '/stock', permission: 'app.use' }];

function show(Shell: typeof SidebarShell, nav: readonly NavItem<string>[], homeHref?: string) {
  const router = createRouter({
    routeTree: createRootRoute(),
    history: createMemoryHistory({ initialEntries: ['/stock'] }),
  });
  const view = render(
    <RouterContextProvider router={router}>
      <Shell
        nav={nav}
        userName="Ada Admin"
        menuItems={[]}
        appName="Bakery"
        {...(homeHref === undefined ? {} : { homeHref })}
      >
        <h1>Content</h1>
      </Shell>
    </RouterContextProvider>,
  );
  return { ...view, router };
}

// The name by the place it stands in: the column (aside), the bar (header) or the sheet (dialog).
const namesIn = (container: HTMLElement, place: 'aside' | 'header' | 'dialog') => [
  ...container.querySelectorAll<HTMLAnchorElement>(`${place} [data-app-name]`),
];

const PLACES = [
  ['SidebarShell', SidebarShell, ['aside', 'header', 'dialog']],
  ['TopbarShell', TopbarShell, ['header', 'dialog']],
] as const;

describe('the name of the app is a link to "/" in every menu: the column, the narrow bar, the top bar and both sheets; homeHref gives another address', () => {
  test.each(PLACES)(
    '%s: the name of the app is a link to "/" in every menu: the column, the narrow bar, the top bar and both sheets; homeHref gives another address',
    async (_name, Shell, places) => {
      for (const [homeHref, expected] of [
        [undefined, '/'],
        ['/start', '/start'],
      ] as const) {
        const { container, router } = show(Shell, NAV, homeHref);
        // hidden: the closed sheet is in the document, out of reach until it opens.
        const named = screen.getAllByRole('link', { name: uiTexts.homeLink('Bakery'), hidden: true });
        expect(named).toHaveLength(places.length);
        for (const place of places) {
          const [link, ...more] = namesIn(container, place);
          expect(more, place).toHaveLength(0);
          expect(link?.tagName, place).toBe('A');
          expect(link?.getAttribute('href'), place).toBe(expected);
          expect(named, place).toContain(link);
          expect(link?.getAttribute('aria-current'), place).toBeNull();
          expect(link?.closest('nav'), place).toBeNull();
        }
        const [first] = namesIn(container, places[0]);
        if (first === undefined) throw new Error('no name');
        // The router takes the click over: its history moves, which a plain link would not do.
        fireEvent.click(first);
        await expect.poll(() => router.history.location.pathname).toBe(expected);
        cleanup();
      }
    },
  );
});

describe('without menu items the narrow bar still shows the name as a link', () => {
  test.each([
    ['SidebarShell', SidebarShell],
    ['TopbarShell', TopbarShell],
  ])('%s: without menu items the narrow bar still shows the name as a link', (_name, Shell) => {
    const { container } = show(Shell, []);
    const [link, ...more] = namesIn(container, 'header');
    expect(more).toHaveLength(0);
    expect(link?.getAttribute('href')).toBe('/');
    expect(container.querySelector('dialog')).toBeNull();
  });
});

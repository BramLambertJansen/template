import { uiTexts } from '../copy/ui.ts';
import { createMemoryHistory, createRootRoute, createRouter, RouterContextProvider } from '@tanstack/react-router';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, test } from 'vitest';
import { SidebarShell } from './sidebar-shell.tsx';
import type { NavItem } from './sidebar.tsx';
import { TOPBAR_INLINE_ITEMS, TopbarShell } from './topbar-shell.tsx';

afterEach(cleanup);

const LONG = 'Reports and analyses across all departments of the organization';

const item = (label: string, href: string): NavItem<string> => ({ label, href, permission: 'app.use' });
const NINE = ['One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'].map((label) =>
  item(label, `/${label.toLowerCase()}`),
);

function show(nav: readonly NavItem<string>[], at = '/') {
  const router = createRouter({ routeTree: createRootRoute(), history: createMemoryHistory({ initialEntries: [at] }) });
  return render(
    <RouterContextProvider router={router}>
      <TopbarShell nav={nav} userName="Ada Admin" menuItems={[]} routeKey={at}>
        <h1>Content</h1>
      </TopbarShell>
    </RouterContextProvider>,
  );
}

const bar = () => screen.getByRole('navigation', { name: uiTexts.mainNavigation });

describe('schillen/AC-2: TopbarShell with three items', () => {
  test('schillen/AC-2: all three in the nav "Main navigation" in the bar, no sidebar and no "More"', () => {
    const { container } = show([item('Home', '/'), item('Accounts', '/accounts'), item(LONG, '/reports')]);
    const header = container.querySelector('header');
    expect(header?.contains(bar())).toBe(true);
    expect(
      within(bar())
        .getAllByRole('link')
        .map((link) => link.textContent),
    ).toStrictEqual(['Home', 'Accounts', LONG]);
    expect(container.querySelector('aside')).toBeNull();
    expect(screen.queryByRole('button', { name: uiTexts.more })).toBeNull();
  });

  test('schillen/AC-2: a long name is shortened with an ellipsis and stays the full accessible name', () => {
    show([item(LONG, '/reports')]);
    const link = within(bar()).getByRole('link', { name: LONG });
    expect(link.querySelector('.truncate')?.textContent).toBe(LONG);
  });
});

describe('schillen/AC-3: TopbarShell with more than TOPBAR_INLINE_ITEMS items', () => {
  test('schillen/AC-3: the first five in the bar, the rest in "More" in the same order', async () => {
    show(NINE);
    expect(TOPBAR_INLINE_ITEMS).toBe(5);
    expect(
      within(bar())
        .getAllByRole('link')
        .map((link) => link.textContent),
    ).toStrictEqual(['One', 'Two', 'Three', 'Four', 'Five']);
    fireEvent.keyDown(within(bar()).getByRole('button', { name: uiTexts.more }), { key: 'Enter' });
    const menu = await screen.findByRole('menu');
    expect(
      within(menu)
        .getAllByRole('menuitem')
        .map((entry) => entry.textContent),
    ).toStrictEqual(['Six', 'Seven', 'Eight', 'Nine']);
  });

  test('schillen/AC-3: if the active item is one from "More", that item has aria-current="page"', async () => {
    show(NINE, '/seven');
    const more = within(bar()).getByRole('button', { name: uiTexts.more });
    expect(more.getAttribute('data-active')).toBe('true');
    expect(within(bar()).queryAllByRole('link', { current: 'page' })).toHaveLength(0);
    fireEvent.keyDown(more, { key: 'Enter' });
    const menu = await screen.findByRole('menu');
    expect(within(menu).getByRole('menuitem', { name: 'Seven' }).getAttribute('aria-current')).toBe('page');
    expect(
      within(menu)
        .getAllByRole('menuitem')
        .filter((entry) => entry.getAttribute('aria-current') === 'page'),
    ).toHaveLength(1);
  });

  test('schillen/AC-3: an active item in the bar gives "More" no active style', () => {
    show(NINE, '/two');
    expect(within(bar()).getByRole('link', { name: 'Two' }).getAttribute('aria-current')).toBe('page');
    expect(within(bar()).getByRole('button', { name: uiTexts.more }).hasAttribute('data-active')).toBe(false);
  });
});

describe('schillen/AC-7: shell without nav items', () => {
  test('schillen/AC-7: SidebarShell without items: no nav, no menu button and no sheet', () => {
    const router = createRouter({
      routeTree: createRootRoute(),
      history: createMemoryHistory({ initialEntries: ['/'] }),
    });
    const { container } = render(
      <RouterContextProvider router={router}>
        <SidebarShell nav={[]} userName="Ada Admin" menuItems={[]} routeKey="/">
          <h1>Content</h1>
        </SidebarShell>
      </RouterContextProvider>,
    );
    expect(container.querySelector('nav')).toBeNull();
    expect(screen.queryByRole('button', { name: uiTexts.openMenu })).toBeNull();
    expect(container.querySelector('dialog')).toBeNull();
    expect(screen.getAllByRole('main')).toHaveLength(1);
  });

  test('schillen/AC-7: no nav, no menu button and no sheet', () => {
    const { container } = show([]);
    expect(container.querySelector('nav')).toBeNull();
    expect(screen.queryByRole('button', { name: uiTexts.openMenu })).toBeNull();
    expect(container.querySelector('dialog')).toBeNull();
    expect(screen.getAllByRole('main')).toHaveLength(1);
  });

  test('schillen/AC-7: with items the menu button and sheet are there (CSS hides the button from 48rem bar width)', () => {
    const { container } = show(NINE);
    expect(screen.getByRole('button', { name: uiTexts.openMenu }).className).toContain('@3xl:hidden');
    expect(container.querySelector('dialog')).not.toBeNull();
  });
});

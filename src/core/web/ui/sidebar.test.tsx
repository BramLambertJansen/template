import { createMemoryHistory, createRootRoute, createRouter, RouterContextProvider } from '@tanstack/react-router';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, test } from 'vitest';
import { uiTexts } from '../copy/ui.ts';
import { Sidebar, type NavItem } from './sidebar.tsx';
import { TopbarShell } from './topbar-shell.tsx';

// Spec schillen, part C: groups and counters of the one list of items that both menus get.
afterEach(cleanup);

type Extra = Partial<Pick<NavItem<string>, 'group' | 'counter'>>;
const item = (label: string, extra: Extra = {}): NavItem<string> => ({
  label,
  href: `/${label.toLowerCase()}`,
  permission: 'app.use',
  ...extra,
});

function routed(node: ReactNode) {
  const router = createRouter({
    routeTree: createRootRoute(),
    history: createMemoryHistory({ initialEntries: ['/'] }),
  });
  return render(<RouterContextProvider router={router}>{node}</RouterContextProvider>);
}

const topbar = (nav: readonly NavItem<string>[]) =>
  routed(
    <TopbarShell nav={nav} userName="Ada Admin" menuItems={[]}>
      <h1>Content</h1>
    </TopbarShell>,
  );

const side = () => screen.getByRole('navigation', { name: uiTexts.mainMenu });
const bar = () => screen.getByRole('navigation', { name: uiTexts.mainNavigation });
const texts = (elements: readonly HTMLElement[]) => elements.map((element) => element.textContent);

const GROUPED = [
  item('Stock', { group: 'Kitchen' }),
  item('Home'),
  item('Sales', { group: 'Office' }),
  item('Orders', { group: 'Kitchen' }),
  item('Help'),
];

describe('schillen/AC-21: groups in the side menu, list order in the top menu', () => {
  test('schillen/AC-21: groups in the side menu, list order in the top menu', () => {
    routed(<Sidebar items={GROUPED} />);
    // Without a group first, then each group once in the order in which it first appears.
    expect(texts(within(side()).getAllByRole('link'))).toStrictEqual(['Home', 'Help', 'Stock', 'Orders', 'Sales']);
    const groups = within(side()).getAllByRole('group');
    expect(groups).toHaveLength(2);
    expect(texts(within(within(side()).getByRole('group', { name: 'Kitchen' })).getAllByRole('link'))).toStrictEqual([
      'Stock',
      'Orders',
    ]);
    expect(texts(within(within(side()).getByRole('group', { name: 'Office' })).getAllByRole('link'))).toStrictEqual([
      'Sales',
    ]);
    cleanup();

    topbar(GROUPED);
    expect(texts(within(bar()).getAllByRole('link'))).toStrictEqual(['Stock', 'Home', 'Sales', 'Orders', 'Help']);
    expect(within(bar()).queryByRole('group')).toBeNull();
    expect(within(bar()).queryByText('Kitchen')).toBeNull();
  });
});

const counted = (value: number, label: string) => ({ counter: { value, label } });

describe('schillen/AC-22: a counter is part of the name of the link', () => {
  test('schillen/AC-22: a counter is part of the name of the link: in the side menu', () => {
    routed(<Sidebar items={[item('Stock', counted(2, '2 almost empty'))]} />);
    const link = within(side()).getByRole('link', { name: 'Stock 2 almost empty' });
    expect(within(link).getByText('2').getAttribute('aria-hidden')).toBe('true');
  });

  test('schillen/AC-22: a counter is part of the name of the link: in the bar', () => {
    topbar([item('Stock', counted(2, '2 almost empty'))]);
    expect(within(bar()).getByRole('link', { name: 'Stock 2 almost empty' })).toBeDefined();
  });

  test('schillen/AC-22: a counter is part of the name of the link: under "More"', async () => {
    const five = ['One', 'Two', 'Three', 'Four', 'Five'].map((label) => item(label));
    topbar([...five, item('Stock', counted(2, '2 almost empty'))]);
    fireEvent.keyDown(within(bar()).getByRole('button', { name: uiTexts.more }), { key: 'Enter' });
    const menu = await screen.findByRole('menu');
    expect(within(menu).getByRole('menuitem', { name: 'Stock 2 almost empty' })).toBeDefined();
  });

  test('schillen/AC-22: a counter is part of the name of the link: 0 shows nothing, 120 shows "99+"', () => {
    routed(
      <Sidebar
        items={[item('Stock', counted(0, '0 almost empty')), item('Orders', counted(120, '120 open orders'))]}
      />,
    );
    const empty = within(side()).getByRole('link', { name: 'Stock' });
    expect(empty.textContent).toBe('Stock');
    const full = within(side()).getByRole('link', { name: 'Orders 120 open orders' });
    expect(within(full).getByText('99+')).toBeDefined();
  });
});

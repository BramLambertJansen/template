import { createMemoryHistory, createRootRoute, createRouter, RouterContextProvider } from '@tanstack/react-router';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { House } from 'lucide-react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { uiTexts } from '../copy/ui.ts';
import { SidebarShell } from './sidebar-shell.tsx';
import type { NavItem } from './sidebar.tsx';
import { TopbarShell } from './topbar-shell.tsx';

// Spec schillen, part C: the collapse button of the side menu and what a shell shows without the optional parts.
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
  delete document.documentElement.dataset['menuCollapsed'];
});

const NAV: readonly NavItem<string>[] = [
  { label: 'Home', href: '/', permission: 'app.use', icon: House },
  { label: 'Stock', href: '/stock', permission: 'app.use' },
];

function show(Shell: typeof SidebarShell, nav: readonly NavItem<string>[], appName?: string) {
  const router = createRouter({
    routeTree: createRootRoute(),
    history: createMemoryHistory({ initialEntries: ['/'] }),
  });
  return render(
    <RouterContextProvider router={router}>
      <Shell
        nav={nav}
        userName="Ada Admin"
        menuItems={[]}
        topbarActions={<button type="button">Wide action</button>}
        {...(appName === undefined ? {} : { appName })}
      >
        <h1>Content</h1>
      </Shell>
    </RouterContextProvider>,
  );
}

const menu = () => screen.getByRole('navigation', { name: uiTexts.mainMenu });
const collapse = () => screen.getByRole('button', { name: uiTexts.collapseMenu });
const expand = () => screen.getByRole('button', { name: uiTexts.expandMenu });
const names = () => {
  for (const name of ['Home', 'Stock']) expect(within(menu()).getByRole('link', { name })).toBeDefined();
};

describe('schillen/AC-23: the collapse button keeps names, focus and choice', () => {
  test('schillen/AC-23: the collapse button keeps names, focus and choice', () => {
    show(SidebarShell, NAV);
    const button = collapse();
    expect(button.getAttribute('aria-expanded')).toBe('true');
    button.focus();
    fireEvent.click(button);
    expect(expand()).toBe(button);
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(button);
    names();
    fireEvent.click(button);
    expect(collapse().getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(button);
    cleanup();

    // A new mount starts collapsed, also when only the storage of the browser remembers it (a reload).
    delete document.documentElement.dataset['menuCollapsed'];
    show(SidebarShell, NAV);
    expect(expand().getAttribute('aria-expanded')).toBe('false');
    names();
  });

  test('schillen/AC-23: the collapse button keeps names, focus and choice: when storage refuses', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('refused');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('refused');
    });
    show(SidebarShell, NAV);
    fireEvent.click(collapse());
    expect(expand().getAttribute('aria-expanded')).toBe('false');
    cleanup();
    show(SidebarShell, NAV);
    expect(expand()).toBeDefined();
  });

  test('schillen/AC-23: the collapse button keeps names, focus and choice: the actions step aside from md, the profile stays', () => {
    show(SidebarShell, NAV);
    const action = screen.getByRole('button', { name: 'Wide action' });
    expect(action.closest('.md\\:hidden')).toBeNull();
    fireEvent.click(collapse());
    expect(screen.getByRole('button', { name: 'Wide action' }).closest('.md\\:hidden')).not.toBeNull();
    expect(screen.getByRole('button', { name: uiTexts.profileMenuLabel('AA') }).closest('.md\\:hidden')).toBeNull();
  });
});

describe('schillen/AC-25: the name of a collapsed item shows on hover and focus', () => {
  test('schillen/AC-25: the name of a collapsed item shows on hover and focus: also that of the button that expands', () => {
    show(SidebarShell, NAV);
    fireEvent.pointerEnter(collapse());
    expect(document.querySelector('[data-nav-tip]')).toBeNull();
    fireEvent.click(collapse());

    fireEvent.pointerEnter(expand());
    const tip = expand().querySelector('[data-nav-tip]');
    expect(tip?.textContent).toBe(uiTexts.expandMenu);
    expect(tip?.getAttribute('aria-hidden')).toBe('true');
    fireEvent.pointerLeave(expand());
    expect(document.querySelector('[data-nav-tip]')).toBeNull();

    // One tip for the whole column: the item takes it over, and expanding drops it.
    fireEvent.pointerEnter(expand());
    fireEvent.pointerEnter(within(menu()).getByRole('link', { name: 'Home' }));
    expect(document.querySelectorAll('[data-nav-tip]')).toHaveLength(1);
    fireEvent.pointerEnter(expand());
    fireEvent.click(expand());
    fireEvent.click(collapse());
    expect(document.querySelector('[data-nav-tip]')).toBeNull();
  });
});

describe('schillen/AC-29: without name, group and counter nothing empty shows', () => {
  // The name stands in every menu of the shell: the column (SidebarShell), the bar and the sheet.
  test.each([
    ['SidebarShell', SidebarShell, 3],
    ['TopbarShell', TopbarShell, 2],
  ])('schillen/AC-29: without name, group and counter nothing empty shows (%s)', (_name, Shell, places) => {
    const { container } = show(Shell, NAV);
    expect(screen.queryByRole('group')).toBeNull();
    expect(container.querySelector('[data-app-name]')).toBeNull();
    expect(container.querySelector('[data-nav-counter]')).toBeNull();
    cleanup();

    const named = show(Shell, NAV, 'Bakery');
    expect(named.container.querySelectorAll('[data-app-name]')).toHaveLength(places);
    expect(screen.getAllByText('Bakery')).toHaveLength(places);
    expect(screen.queryByRole('heading', { name: 'Bakery' })).toBeNull();
  });

  test('schillen/AC-29: without name, group and counter nothing empty shows: no collapse button without items', () => {
    show(SidebarShell, NAV);
    fireEvent.click(collapse());
    cleanup();

    // The stored choice does not count without items: the column is never collapsed then.
    const { container } = show(SidebarShell, []);
    expect(screen.queryByRole('button', { name: uiTexts.collapseMenu })).toBeNull();
    expect(screen.queryByRole('button', { name: uiTexts.expandMenu })).toBeNull();
    expect(container.querySelector('.md\\:grid-cols-shell-sidebar')).not.toBeNull();
    expect(screen.getByRole('button', { name: 'Wide action' }).closest('.md\\:hidden')).toBeNull();
  });
});

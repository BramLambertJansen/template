import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterContextProvider,
  useRouterState,
} from '@tanstack/react-router';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { Archive, Box, Home, Settings, Users } from 'lucide-react';
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'vitest';
import { uiTexts } from '../copy/ui.ts';
import { SidebarShell } from './sidebar-shell.tsx';
import type { NavItem } from './sidebar.tsx';
import { TopbarShell } from './topbar-shell.tsx';

// Spec schillen, part D: the bar at the bottom of a phone. jsdom loads no CSS, so the shells render it at every size;
// the browser tests say when it shows.

// jsdom does not know showModal and close. As a browser does, close puts the focus back on what had it at showModal.
const original = {
  showModal: Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'showModal'),
  close: Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'close'),
};
const openers = new WeakMap<HTMLDialogElement, Element | null>();

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    openers.set(this, document.activeElement);
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    this.open = false;
    const opener = openers.get(this);
    if (opener instanceof HTMLElement) opener.focus();
    this.dispatchEvent(new Event('close'));
  };
});

afterAll(() => {
  for (const [name, descriptor] of Object.entries(original)) {
    if (descriptor === undefined) Reflect.deleteProperty(HTMLDialogElement.prototype, name);
    else Object.defineProperty(HTMLDialogElement.prototype, name, descriptor);
  }
});

afterEach(cleanup);

const item = (label: string, extra: Partial<NavItem<string>> = {}): NavItem<string> => ({
  label,
  href: `/${label.toLowerCase()}`,
  permission: 'app.use',
  icon: Home,
  ...extra,
});
const FIVE = [
  item('Home'),
  item('Stock', { icon: Box }),
  item('Users', { icon: Users }),
  item('Archive', { icon: Archive }),
  item('Settings', { icon: Settings }),
];

const SHELLS = [
  ['SidebarShell', SidebarShell, uiTexts.mainNavigation],
  ['TopbarShell', TopbarShell, uiTexts.mainMenu],
] as const;

const testRouter = (at: string) =>
  createRouter({ routeTree: createRootRoute(), history: createMemoryHistory({ initialEntries: [at] }) });

function show(nav: readonly NavItem<string>[], at = '/', Shell: typeof SidebarShell = SidebarShell) {
  return render(
    <RouterContextProvider router={testRouter(at)}>
      <Shell nav={nav} userName="Ada Admin" menuItems={[]}>
        <h1>Content</h1>
      </Shell>
    </RouterContextProvider>,
  );
}

function box(): HTMLElement {
  const found = document.querySelector<HTMLElement>('[data-bottom-menu]');
  if (found === null) throw new Error('no bottom menu');
  return found;
}
const places = () =>
  [...box().querySelectorAll<HTMLElement>('a, button')].map((place) => place.querySelector('.truncate')?.textContent);
const moreButton = () => within(box()).getByRole('button', { name: uiTexts.more });
const openMore = (): HTMLElement => {
  act(() => {
    moreButton().focus();
    fireEvent.click(moreButton());
  });
  return screen.getByRole('dialog', { name: uiTexts.more });
};
const linkNames = (within_: HTMLElement) =>
  within(within_)
    .getAllByRole('link')
    .map((link) => link.querySelector('.truncate')?.textContent ?? link.textContent);

describe('schillen/AC-33: the places of the bar', () => {
  test.each([3, 4])('schillen/AC-33: %i items are all in the bar, without "More"', (count) => {
    show(FIVE.slice(0, count));
    expect(places()).toStrictEqual(['Home', 'Stock', 'Users', 'Archive'].slice(0, count));
    expect(within(box()).queryByRole('button')).toBeNull();
  });

  test('schillen/AC-33: of five items the first three and "More", whose list holds the other two', () => {
    show(FIVE);
    expect(places()).toStrictEqual(['Home', 'Stock', 'Users', uiTexts.more]);
    expect(moreButton().getAttribute('aria-haspopup')).toBe('dialog');
    expect(linkNames(openMore())).toStrictEqual(['Archive', 'Settings']);
  });
});

describe('schillen/AC-34: the current page', () => {
  test('schillen/AC-34: in the bar only its place has aria-current="page"', () => {
    show(FIVE, '/stock');
    const current = [...box().querySelectorAll('[aria-current="page"]')];
    expect(current.map((link) => link.textContent)).toStrictEqual(['Stock']);
    expect(moreButton().hasAttribute('data-active')).toBe(false);
  });

  test('schillen/AC-34: in the list "More" has data-active and the item in the list aria-current="page"', () => {
    show(FIVE, '/settings');
    expect(box().querySelectorAll('[aria-current="page"]')).toHaveLength(0);
    expect(moreButton().getAttribute('data-active')).toBe('true');
    const current = within(openMore()).getByRole('link', { current: 'page' });
    expect(current.textContent).toBe('Settings');
  });
});

describe('schillen/AC-35: counter and item without an icon', () => {
  test('schillen/AC-35: the name with the label of the counter; without an icon the first letter', () => {
    const bare: NavItem<string> = { label: 'Orders', href: '/orders', permission: 'app.use' };
    show([item('Stock', { counter: { value: 2, label: '2 almost empty' } }), bare]);
    expect(within(box()).getByRole('link', { name: 'Stock 2 almost empty' })).toBeDefined();
    const orders = within(box()).getByRole('link', { name: 'Orders' });
    expect(orders.querySelector('[aria-hidden="true"]')?.textContent).toBe('O');
    expect(orders.querySelector('svg')).toBeNull();
  });
});

describe('schillen/AC-36: groups in the list "More"', () => {
  test('schillen/AC-36: under their headings with their counters, none that is in the bar', () => {
    show([
      item('Home'),
      item('Stock', { group: 'Goods' }),
      item('Users'),
      item('Archive', { group: 'Goods', counter: { value: 7, label: '7 old' } }),
      item('Settings', { group: 'Admin' }),
    ]);
    const list = openMore();
    const goods = within(list).getByRole('group', { name: 'Goods' });
    expect(within(goods).getByRole('link', { name: 'Archive 7 old' })).toBeDefined();
    expect(linkNames(goods)).toHaveLength(1);
    expect(linkNames(within(list).getByRole('group', { name: 'Admin' }))).toStrictEqual(['Settings']);
    expect(within(list).getAllByRole('link')).toHaveLength(2);
  });
});

describe('schillen/AC-47: choosing in the list', () => {
  function Routed() {
    const pathname = useRouterState({ select: (state) => state.location.pathname });
    return (
      <SidebarShell nav={FIVE} userName="Ada Admin" menuItems={[]} routeKey={pathname}>
        <h1 tabIndex={-1} key={pathname}>
          {pathname}
        </h1>
      </SidebarShell>
    );
  }

  test('schillen/AC-47: the list closes and the focus ends on the h1 of the new screen', async () => {
    const router = testRouter('/home');
    await router.load();
    render(
      <RouterContextProvider router={router}>
        <Routed />
      </RouterContextProvider>,
    );
    const list = openMore();
    await act(async () => {
      fireEvent.click(within(list).getByRole('link', { name: 'Settings' }));
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    expect(list.hasAttribute('open')).toBe(false);
    expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1, name: '/settings' }));
  });
});

describe.each(SHELLS)('schillen/AC-56: the place of the bar in %s', (_name, Shell, label) => {
  test('schillen/AC-56: last thing with a Tab stop and named like the other menu of the shell is not', () => {
    show(FIVE, '/', Shell);
    const stops = [...document.querySelectorAll<HTMLElement>('a[href], button, input, select, textarea, [tabindex]')]
      .filter((element) => element.closest('dialog:not([open])') === null)
      .filter((element) => element.getAttribute('tabindex') !== '-1');
    const bar = within(box()).getByRole('navigation', { name: label });
    const own = [...bar.querySelectorAll<HTMLElement>('a, button')];
    expect(own).toHaveLength(4);
    expect(stops.slice(-own.length)).toStrictEqual(own);
  });
});

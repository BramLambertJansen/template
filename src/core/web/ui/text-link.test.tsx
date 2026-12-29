import { accountTexts } from '../copy/account.ts';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterContextProvider,
  RouterProvider,
} from '@tanstack/react-router';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { afterEach, describe, expect, test } from 'vitest';
import { TextLink, textLinkClasses } from './text-link.tsx';

afterEach(cleanup);

async function show(props: Omit<ComponentProps<typeof TextLink>, 'href' | 'children'> = {}) {
  const root = createRootRoute({
    component: () => (
      <>
        <TextLink href="/account" {...props}>
          {accountTexts.account.confirmEmail.toAccount}
        </TextLink>
        <Outlet />
      </>
    ),
  });
  const index = createRoute({ getParentRoute: () => root, path: '/', component: () => <p>Start</p> });
  const account = createRoute({ getParentRoute: () => root, path: '/account', component: () => <p>Account</p> });
  const router = createRouter({
    routeTree: root.addChildren([index, account]),
    history: createMemoryHistory({ initialEntries: ['/'] }),
  });
  await act(async () => {
    await router.load();
  });
  render(<RouterProvider router={router} />);
  return { router, link: await screen.findByRole('link', { name: accountTexts.account.confirmEmail.toAccount }) };
}

interface NativeCase {
  readonly target: string;
  readonly download: boolean;
  readonly click: MouseEventInit;
}

// Synchronous: renders the link in a router context and reports whether the router took over the click (default
// action prevented).
function routerTakesClick({ target, download, click }: NativeCase): boolean {
  const router = createRouter({
    routeTree: createRootRoute(),
    history: createMemoryHistory({ initialEntries: ['/'] }),
  });
  render(
    <RouterContextProvider router={router}>
      <TextLink href="/account" target={target === '' ? undefined : target} download={download ? true : undefined}>
        {accountTexts.account.confirmEmail.toAccount}
      </TextLink>
    </RouterContextProvider>,
  );
  try {
    return intercepted(screen.getByRole('link', { name: accountTexts.account.confirmEmail.toAccount }), click) === true;
  } finally {
    cleanup();
  }
}

// Observe after React and then block the browser action: jsdom does not need to open a tab or download.
function intercepted(link: HTMLElement, options: MouseEventInit = {}): boolean | undefined {
  let prevented: boolean | undefined;
  const observe = (event: MouseEvent) => {
    prevented = event.defaultPrevented;
    event.preventDefault();
  };
  document.addEventListener('click', observe);
  try {
    fireEvent.click(link, options);
  } finally {
    document.removeEventListener('click', observe);
  }
  return prevented;
}

describe('TextLink', () => {
  test('text-link/AC-1: exactly one link with the accessible name and href', async () => {
    const { link } = await show();
    expect(screen.getAllByRole('link')).toHaveLength(1);
    expect(link.getAttribute('href')).toBe('/account');
  });

  test.each([{}, { target: '_self' }])(
    'text-link/AC-2: a normal click navigates through the router: %j',
    async (props) => {
      const { router, link } = await show(props);
      expect(intercepted(link)).toBe(true);
      await waitFor(() => {
        expect(router.state.location.pathname).toBe('/account');
      });
    },
  );

  // Negative table in the shape of expectNegativeTable (lesson #401): first prove that the base holds, then change
  // exactly one condition per row. test/support/negative-table.ts uses node:util and does not fit in the web tsconfig.
  test('text-link/AC-2: a modified click, own target or download stays native', () => {
    const base: NativeCase = { target: '', download: false, click: {} };
    expect(routerTakesClick(base)).toBe(true);
    const cases: readonly (readonly [string, NativeCase])[] = [
      ['target _blank', { ...base, target: '_blank' }],
      ['named target', { ...base, target: 'report' }],
      ['download', { ...base, download: true }],
      ['Ctrl', { ...base, click: { ctrlKey: true } }],
      ['Cmd', { ...base, click: { metaKey: true } }],
      ['Shift', { ...base, click: { shiftKey: true } }],
      ['Alt', { ...base, click: { altKey: true } }],
      ['middle mouse button', { ...base, click: { button: 1 } }],
    ];
    const takenByRouter = cases.filter(([, input]) => routerTakesClick(input)).map(([name]) => name);
    expect(takenByRouter).toStrictEqual([]);
  });

  test('text-link/AC-2: the own onClick runs first and can cancel navigation', async () => {
    const calls: string[] = [];
    const { router, link } = await show({
      onClick: (event) => {
        calls.push('onClick');
        event.preventDefault();
      },
    });
    expect(intercepted(link)).toBe(true);
    expect(calls).toStrictEqual(['onClick']);
    expect(router.state.location.pathname).toBe('/');
  });

  test('text-link/AC-3: underlined, focus ring, 44 px touch target and no stretching', async () => {
    const { link } = await show({ className: 'mt-2' });
    const classes = textLinkClasses.split(' ');
    for (const name of [
      'underline',
      'focus-visible:ring-2',
      'focus-visible:ring-ring',
      'inline-flex',
      'items-center',
    ]) {
      expect(classes).toContain(name);
    }
    expect(classes).toContain('min-h-control');
    expect(classes).toContain('self-start');
    expect(link.className.split(' ')).toEqual(expect.arrayContaining([...classes, 'mt-2']));
  });
});

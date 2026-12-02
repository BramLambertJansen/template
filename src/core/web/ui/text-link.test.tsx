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
          Naar Mijn account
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
  return { router, link: await screen.findByRole('link', { name: 'Naar Mijn account' }) };
}

interface NativeCase {
  readonly target: string;
  readonly download: boolean;
  readonly click: MouseEventInit;
}

// Synchroon: rendert de link in een routercontext en meldt of de router de klik overnam (standaardactie voorkomen).
function routerTakesClick({ target, download, click }: NativeCase): boolean {
  const router = createRouter({
    routeTree: createRootRoute(),
    history: createMemoryHistory({ initialEntries: ['/'] }),
  });
  render(
    <RouterContextProvider router={router}>
      <TextLink href="/account" target={target === '' ? undefined : target} download={download ? true : undefined}>
        Naar Mijn account
      </TextLink>
    </RouterContextProvider>,
  );
  try {
    return intercepted(screen.getByRole('link', { name: 'Naar Mijn account' }), click) === true;
  } finally {
    cleanup();
  }
}

// Na React observeren en daarna de browseractie tegenhouden: jsdom hoeft geen tabblad of download te openen.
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
  test('text-link/AC-1: precies één link met de toegankelijke naam en href', async () => {
    const { link } = await show();
    expect(screen.getAllByRole('link')).toHaveLength(1);
    expect(link.getAttribute('href')).toBe('/account');
  });

  test.each([{}, { target: '_self' }])('text-link/AC-2: een gewone klik navigeert via de router: %j', async (props) => {
    const { router, link } = await show(props);
    expect(intercepted(link)).toBe(true);
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/account');
    });
  });

  // Negatieve tabel in de vorm van expectNegativeTable (leerpunt #401): eerst bewijzen dat de basis waar is, dan per rij
  // precies één voorwaarde wijzigen. test/support/negative-table.ts gebruikt node:util en past niet in de web-tsconfig.
  test('text-link/AC-2: een gewijzigde klik, eigen target of download blijft native', () => {
    const base: NativeCase = { target: '', download: false, click: {} };
    expect(routerTakesClick(base)).toBe(true);
    const cases: readonly (readonly [string, NativeCase])[] = [
      ['target _blank', { ...base, target: '_blank' }],
      ['benoemd target', { ...base, target: 'rapport' }],
      ['download', { ...base, download: true }],
      ['Ctrl', { ...base, click: { ctrlKey: true } }],
      ['Cmd', { ...base, click: { metaKey: true } }],
      ['Shift', { ...base, click: { shiftKey: true } }],
      ['Alt', { ...base, click: { altKey: true } }],
      ['middelste muisknop', { ...base, click: { button: 1 } }],
    ];
    const takenByRouter = cases.filter(([, input]) => routerTakesClick(input)).map(([name]) => name);
    expect(takenByRouter).toStrictEqual([]);
  });

  test('text-link/AC-2: de eigen onClick draait eerst en kan navigatie annuleren', async () => {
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

  test('text-link/AC-3: onderstreept, focusring, 44 px aanraakdoel en geen uitrekken', async () => {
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

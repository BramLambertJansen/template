import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
  useSearch,
} from '@tanstack/react-router';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useSyncExternalStore } from 'react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { UI_LOCALES } from '../../shared/language.ts';
import { tableTotal } from '../../shared/table-search.ts';
import { uiTextSets } from '../copy/ui.ts';
import { useListSearch } from '../lib/list-search.ts';
import { Button } from './button.tsx';
import { PagedView, type PagedViewProps } from './paged-view.tsx';
import { UiLanguageProvider } from './ui-language.tsx';

// Spec page-buttons, AC-1 to AC-10: PagedView on a real router with memory history. The "server" of these tests is a row
// count: the answer is the page of the address, clamped to the pages that exist, unless a test holds an answer back.

const { previousPage: PREVIOUS, nextPage: NEXT } = uiTextSets.en;

interface Data {
  readonly rows: number;
  readonly pageSize: number;
  readonly more: boolean;
  readonly busy: boolean;
  // The page of an answer that does not follow the address: the old answer while the next one is on its way.
  readonly held: number | null;
}

function createStore(initial: Partial<Data>) {
  let data: Data = { rows: 290, pageSize: 25, more: false, busy: false, held: null, ...initial };
  const listeners = new Set<() => void>();
  return {
    get: () => data,
    set: (change: Partial<Data>) => {
      act(() => {
        data = { ...data, ...change };
        for (const listener of listeners) listener();
      });
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

type Store = ReturnType<typeof createStore>;

function answerFor(data: Data, address: unknown): PagedViewProps['result'] {
  const pages = Math.max(1, Math.ceil(data.rows / data.pageSize));
  const asked = typeof address === 'number' ? address : 1;
  return {
    page: data.held ?? Math.min(Math.max(asked, 1), pages),
    pageSize: data.pageSize,
    total: tableTotal.parse({ count: data.rows, more: data.more }),
  };
}

function Screen({ store }: { readonly store: Store }) {
  const data = useSyncExternalStore(store.subscribe, store.get);
  const address: Record<string, unknown> = useSearch({ strict: false });
  const list = useListSearch();
  return (
    <div>
      <Button
        onClick={() => {
          list.setQuery('bea');
        }}
      >
        search
      </Button>
      <Button
        onClick={() => {
          list.setFilter('rol', 'admin');
        }}
      >
        filter
      </Button>
      <Button
        onClick={() => {
          list.setSort('name-desc');
        }}
      >
        sort
      </Button>
      <Button>outside</Button>
      <PagedView label="Accounts" result={answerFor(data, address['page'])} busy={data.busy}>
        <p data-testid="rows">the rows</p>
      </PagedView>
    </div>
  );
}

// Turns of the event loop and not one wait: on a busy machine they get longer, but not fewer.
async function settle(): Promise<void> {
  for (let turn = 0; turn < 10; turn += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 5));
    });
  }
}

async function show(url: string, initial: Partial<Data> = {}, options: { readonly dutch?: boolean } = {}) {
  const store = createStore(initial);
  const root = createRootRoute();
  const route = createRoute({
    getParentRoute: () => root,
    path: '/lijst',
    validateSearch: (raw: Record<string, unknown>) => raw,
    component: () =>
      options.dutch === true ? (
        <UiLanguageProvider locale={UI_LOCALES.nl} texts={uiTextSets.nl}>
          <Screen store={store} />
        </UiLanguageProvider>
      ) : (
        <Screen store={store} />
      ),
  });
  const history = createMemoryHistory({ initialEntries: ['/lijst?before=1', url] });
  const router = createRouter({ routeTree: root.addChildren([route]), history });
  render(<RouterProvider router={router} />);
  await screen.findByTestId('rows');
  await settle();
  return { store, router, history };
}

const link = (name: string) => screen.getByRole('link', { name });
const range = () => screen.getByRole('status');
const button = (name: string) => screen.getByRole('button', { name });

// Who acts on an event: the browser with its default, or the app, which prevented that default.
const actsOn = (notPrevented: boolean) => (notPrevented ? 'browser' : 'app');

async function click(element: HTMLElement, init: MouseEventInit = {}): Promise<string> {
  const notPrevented = fireEvent.click(element, init);
  await settle();
  return actsOn(notPrevented);
}

function focus(element: HTMLElement): void {
  act(() => {
    element.focus();
  });
}

// The numbers and gaps between previous and next, in the order on screen.
function numbers(name = 'Pages of Accounts'): string[] {
  const nav = screen.getByRole('navigation', { name });
  return within(nav)
    .getAllByRole('listitem', { hidden: true })
    .map((item) => item.textContent.trim())
    .filter((text) => /^(\d+|…)$/.test(text));
}

const currentLinks = () =>
  within(screen.getByRole('navigation'))
    .getAllByRole('link')
    .filter((item) => item.getAttribute('aria-current') === 'page')
    .map((item) => item.getAttribute('aria-label'));

function hrefParams(element: HTMLElement): { readonly path: string; readonly params: Record<string, string> } {
  const url = new URL(element.getAttribute('href') ?? '', 'http://app.test');
  return { path: url.pathname, params: Object.fromEntries(url.searchParams) };
}

let scrolled: { readonly element: Element; readonly options: unknown }[] = [];

beforeEach(() => {
  scrolled = [];
  // jsdom has no scrollIntoView.
  Element.prototype.scrollIntoView = function scrollIntoView(this: Element, options?: unknown) {
    scrolled.push({ element: this, options });
  };
});

afterEach(() => {
  cleanup();
  Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
});

describe('PagedView: the numbers', () => {
  test.each([
    [1, ['1', '2', '…', '12'], '1 to 25 of 290'],
    [3, ['1', '2', '3', '4', '…', '12'], '51 to 75 of 290'],
    [4, ['1', '…', '3', '4', '5', '…', '12'], '76 to 100 of 290'],
    [5, ['1', '…', '4', '5', '6', '…', '12'], '101 to 125 of 290'],
    [12, ['1', '…', '11', '12'], '276 to 290 of 290'],
  ])('page-buttons/AC-1: page %i of 12', async (page, expected, text) => {
    await show(`/lijst?page=${String(page)}`);

    expect(range().textContent).toBe(text);
    expect(numbers()).toStrictEqual(expected);
    expect(currentLinks()).toStrictEqual([`Page ${String(page)}`]);
    for (const number of expected.filter((entry) => entry !== '…')) {
      expect(link(`Page ${number}`).textContent).toBe(number);
    }
  });

  test('page-buttons/AC-1: a gap is hidden from screen readers, and the range is below the rows and can take the focus', async () => {
    await show('/lijst?page=5');

    const gaps = within(screen.getByRole('navigation')).getAllByText('…');
    expect(gaps).toHaveLength(2);
    for (const gap of gaps) expect(gap.closest('[aria-hidden="true"]')).not.toBeNull();
    expect(range().getAttribute('tabindex')).toBe('-1');
    expect(screen.getByTestId('rows').compareDocumentPosition(range()) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
  });
});

describe('PagedView: one page or none', () => {
  // Without a router: a screen test with one page needs none (design 1).
  const alone = (count: number) => {
    render(
      <PagedView label="Accounts" result={answerFor({ ...createStore({}).get(), rows: count }, 1)} busy={false}>
        <p>the rows</p>
      </PagedView>,
    );
  };

  test.each([
    [25, '1 to 25 of 25'],
    [3, '1 to 3 of 3'],
  ])('page-buttons/AC-2: %i rows of 25 per page show only the range', (count, text) => {
    alone(count);

    expect(range().textContent).toBe(text);
    expect(screen.queryByRole('navigation')).toBeNull();
    expect(screen.queryByRole('link')).toBeNull();
  });

  test('page-buttons/AC-2: without any row the range is empty and there is no nav', () => {
    alone(0);

    expect(range().textContent).toBe('');
    expect(screen.queryByRole('navigation')).toBeNull();
  });
});

describe('PagedView: more than the highest count', () => {
  test('page-buttons/AC-3: 30 per page of more than 10,000: page 1 and the last page 334', async () => {
    const { router } = await show('/lijst', { rows: 10_000, pageSize: 30, more: true });

    expect(range().textContent).toBe('1 to 30 of more than 10,000');
    expect(numbers()).toStrictEqual(['1', '2', '…', '334']);

    await click(link('Page 334'));

    expect(router.state.location.search).toEqual({ page: 334 });
    expect(range().textContent).toBe('9,991 to 10,000 of more than 10,000');
    expect(numbers()).toStrictEqual(['1', '…', '333', '334']);
    expect(link(NEXT).getAttribute('aria-disabled')).toBe('true');
  });
});

describe('PagedView: the Dutch set', () => {
  test('page-buttons/AC-4: range, names and "Page 2 of 12" in Dutch', async () => {
    const { store } = await show('/lijst?page=2', {}, { dutch: true });

    expect(range().textContent).toBe('26 tot 50 van 290');
    const nav = screen.getByRole('navigation', { name: 'Pagina’s van Accounts' });
    expect(link('Pagina 2').getAttribute('aria-current')).toBe('page');
    expect(link(uiTextSets.nl.previousPage)).toBeDefined();
    expect(link(uiTextSets.nl.nextPage)).toBeDefined();
    expect(within(nav).getByText('Pagina 2 van 12')).toBeDefined();

    store.set({ rows: 10_000, more: true });
    expect(range().textContent).toBe('26 tot 50 van meer dan 10.000');
    expect(within(nav).getByText('Pagina 2 van 400')).toBeDefined();

    store.set({ busy: true });
    expect(range().textContent).toBe(uiTextSets.nl.loading);
  });
});

describe('PagedView: the links', () => {
  const START = '/lijst?q=ada&sort=name-asc&page=3';

  test('page-buttons/AC-5: the link of a page is the address with only page changed, page 1 without page', async () => {
    await show(START);

    expect(hrefParams(link('Page 4'))).toStrictEqual({
      path: '/lijst',
      params: { q: 'ada', sort: 'name-asc', page: '4' },
    });
    expect(hrefParams(link('Page 1'))).toStrictEqual({ path: '/lijst', params: { q: 'ada', sort: 'name-asc' } });
    expect(hrefParams(link(PREVIOUS)).params).toStrictEqual({ q: 'ada', sort: 'name-asc', page: '2' });
    expect(hrefParams(link(NEXT)).params).toStrictEqual({ q: 'ada', sort: 'name-asc', page: '4' });
  });

  test.each([
    ['Ctrl', { ctrlKey: true }],
    ['Meta', { metaKey: true }],
    ['Shift', { shiftKey: true }],
    ['the middle button', { button: 1 }],
  ])('page-buttons/AC-5: a click with %s is left to the browser', async (_, init) => {
    const { router, history } = await show(START);
    const before = history.length;

    expect(await click(link('Page 4'), init)).toBe('browser');
    expect(router.state.location.search).toEqual({ q: 'ada', sort: 'name-asc', page: 3 });
    expect(history.length).toBe(before);
  });

  test.each([
    ['Page 4', 4],
    [NEXT, 4],
    [PREVIOUS, 2],
  ])(
    'page-buttons/AC-5: a plain click on "%s" changes the address as a new history entry, without a reload',
    async (name, page) => {
      const { router, history } = await show(START);
      const before = history.length;

      // Default prevented: the browser does not load the address.
      expect(await click(link(name))).toBe('app');
      expect(router.state.location.search).toEqual({ q: 'ada', sort: 'name-asc', page });
      expect(history.length).toBe(before + 1);

      act(() => {
        history.back();
      });
      await waitFor(() => {
        expect(router.state.location.search).toEqual({ q: 'ada', sort: 'name-asc', page: 3 });
      });
    },
  );
});

describe('PagedView: previous on the first page, next on the last', () => {
  test.each([
    [PREVIOUS, '/lijst', {}],
    [NEXT, '/lijst?page=12', { page: '12' }],
  ])('page-buttons/AC-6: "%s" is disabled and click, middle click and Enter change nothing', async (name, url, own) => {
    const { router, history } = await show(url);
    const before = history.length;
    const search = router.state.location.search;
    const disabled = link(name);
    const other = link(name === PREVIOUS ? NEXT : PREVIOUS);

    expect(disabled.getAttribute('aria-disabled')).toBe('true');
    expect(other.getAttribute('aria-disabled')).toBeNull();
    expect(hrefParams(disabled).params).toStrictEqual(own);

    const middle = () => new MouseEvent('auxclick', { button: 1, bubbles: true, cancelable: true });
    // The enabled one is left to the browser for the middle button and Enter, the disabled one refuses both.
    expect(actsOn(fireEvent(other, middle()))).toBe('browser');
    expect(actsOn(fireEvent.keyDown(other, { key: 'Enter' }))).toBe('browser');
    expect(actsOn(fireEvent(disabled, middle()))).toBe('app');
    expect(actsOn(fireEvent.keyDown(disabled, { key: 'Enter' }))).toBe('app');
    expect(await click(disabled)).toBe('app');

    expect(router.state.location.search).toEqual(search);
    expect(history.length).toBe(before);
  });

  test('page-buttons/AC-6: a next that becomes disabled by its own click keeps the focus', async () => {
    const { router } = await show('/lijst?page=11');
    const next = link(NEXT);
    focus(next);

    await click(next);

    expect(router.state.location.search).toEqual({ page: 12 });
    expect(link(NEXT)).toBe(next);
    expect(next.getAttribute('aria-disabled')).toBe('true');
    expect(document.activeElement).toBe(next);
  });
});

describe('PagedView: scrolling to the top of what is paged', () => {
  function expectOneScrollToTheTop(): void {
    expect(scrolled).toHaveLength(1);
    const [call] = scrolled;
    const rows = screen.getByTestId('rows');
    const element = call?.element ?? document.body;
    // The element is the top of the children: it holds them or stands before them.
    expect(
      element.contains(rows) || (element.compareDocumentPosition(rows) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0,
    ).toBe(true);
    expect(call?.options).toMatchObject({ block: 'start' });
    expect(call?.options).not.toMatchObject({ behavior: 'smooth' });
  }

  test.each(['Page 2', NEXT])('page-buttons/AC-7: choosing "%s" scrolls once', async (name) => {
    const { store } = await show('/lijst');
    store.set({ held: 1, busy: true });

    await click(link(name));
    store.set({ held: null, busy: false });
    await settle();

    expectOneScrollToTheTop();
  });

  test('page-buttons/AC-7: a search, a filter, a sort order and Back do not scroll', async () => {
    const { router, history } = await show('/lijst');

    await click(link('Page 2'));
    expectOneScrollToTheTop();

    act(() => {
      history.back();
    });
    await waitFor(() => {
      expect(router.state.location.search).toEqual({});
    });
    await settle();
    for (const name of ['search', 'filter', 'sort']) await click(button(name));

    expect(router.state.location.search).toEqual({ q: 'bea', rol: 'admin', sort: 'name-desc' });
    expect(scrolled).toHaveLength(1);
  });

  test('page-buttons/AC-7: a corrected address does not scroll', async () => {
    // The router moves the window through scrollTo, PagedView through scrollIntoView.
    const reset = vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
    const { store, router } = await show('/lijst?page=3', { rows: 90 });
    reset.mockClear();

    store.set({ rows: 40 });
    await waitFor(() => {
      expect(router.state.location.search).toEqual({ page: 2 });
    });
    await settle();

    expect(scrolled).toHaveLength(0);
    expect(reset).not.toHaveBeenCalled();
    // The recorder sees a navigation that does reset the scroll.
    await click(button('sort'));
    expect(reset).toHaveBeenCalled();
    reset.mockRestore();
  });
});

describe('PagedView: a focused button that disappears', () => {
  async function choose(store: Store, name: string): Promise<void> {
    const chosen = link(name);
    focus(chosen);
    const current = currentLinks()[0]?.replace('Page ', '');
    store.set({ held: Number(current), busy: true });
    await click(chosen);
    expect(document.activeElement).toBe(chosen);
  }

  test('page-buttons/AC-8: the chosen page is gone in the answer: the focus goes to the range', async () => {
    const { store, router } = await show('/lijst?page=5');
    await choose(store, 'Page 6');

    store.set({ rows: 100, held: null, busy: false });
    await settle();

    expect(router.state.location.search).toEqual({ page: 4 });
    expect(screen.queryByRole('link', { name: 'Page 6' })).toBeNull();
    expect(document.activeElement).toBe(range());
  });

  test('page-buttons/AC-8: one page is left in the answer: the focus goes to the range', async () => {
    const { store } = await show('/lijst');
    await choose(store, NEXT);

    store.set({ rows: 20, held: null, busy: false });
    await settle();

    expect(screen.queryByRole('navigation')).toBeNull();
    expect(document.activeElement).toBe(range());
  });

  test('page-buttons/AC-8: a later refetch takes the focused button away: the focus goes to the range', async () => {
    const { store } = await show('/lijst');
    focus(link('Page 12'));

    store.set({ rows: 100 });
    await settle();

    expect(screen.queryByRole('link', { name: 'Page 12' })).toBeNull();
    expect(document.activeElement).toBe(range());
  });

  test('page-buttons/AC-8: a number that remains keeps its element and the focus', async () => {
    const { store, router } = await show('/lijst?page=5');
    const six = link('Page 6');
    focus(six);

    await click(six);
    expect(router.state.location.search).toEqual({ page: 6 });
    expect(numbers()).toStrictEqual(['1', '…', '5', '6', '7', '…', '12']);
    expect(document.activeElement).toBe(six);

    store.set({ rows: 180 });
    await settle();
    expect(link('Page 6')).toBe(six);
    expect(document.activeElement).toBe(six);
  });

  test('page-buttons/AC-8: a focus that the user put elsewhere stays there', async () => {
    const { store } = await show('/lijst');
    await choose(store, NEXT);
    focus(button('outside'));

    store.set({ rows: 20, held: null, busy: false });
    await settle();

    expect(screen.queryByRole('navigation')).toBeNull();
    expect(document.activeElement).toBe(button('outside'));
  });
});

describe('PagedView: a page that no longer exists', () => {
  test('page-buttons/AC-9: page=9 with an answer of page 3 becomes page=3, in place of the history entry', async () => {
    const { router, history } = await show('/lijst?q=ada&sort=name-asc&rol=admin&page=9', { rows: 60 });

    await waitFor(() => {
      expect(router.state.location.search).toEqual({ q: 'ada', sort: 'name-asc', rol: 'admin', page: 3 });
    });
    expect(history.length).toBe(2);
    act(() => {
      history.back();
    });
    await waitFor(() => {
      expect(router.state.location.search).toEqual({ before: 1 });
    });
  });

  test('page-buttons/AC-9: page=abc with an answer of page 1 leaves the address without page', async () => {
    const { router, history } = await show('/lijst?q=ada&page=abc');

    await waitFor(() => {
      expect(router.state.location.search).toEqual({ q: 'ada' });
    });
    expect(history.length).toBe(2);
  });

  test('page-buttons/AC-9: page=1 stays', async () => {
    const { store, router } = await show('/lijst?page=1');

    expect(router.state.location.search).toEqual({ page: 1 });
    // The same address with an answer of another page is corrected.
    store.set({ held: 2 });
    await waitFor(() => {
      expect(router.state.location.search).toEqual({ page: 2 });
    });
  });

  test('page-buttons/AC-9: nothing changes as long as busy is true', async () => {
    const { store, router } = await show('/lijst?page=9', { rows: 60, held: 1, busy: true });

    expect(router.state.location.search).toEqual({ page: 9 });

    store.set({ held: null, busy: false });
    await waitFor(() => {
      expect(router.state.location.search).toEqual({ page: 3 });
    });
  });
});

describe('PagedView: busy', () => {
  test('page-buttons/AC-10: "Loading…", the buttons of the last answer still work and the focus stays', async () => {
    const { store, router } = await show('/lijst?page=5');
    const status = range();
    const six = link('Page 6');
    focus(six);

    store.set({ held: 5, busy: true });

    expect(range()).toBe(status);
    expect(status.textContent).toBe('Loading…');
    expect(numbers()).toStrictEqual(['1', '…', '4', '5', '6', '…', '12']);
    expect(currentLinks()).toStrictEqual(['Page 5']);
    expect(document.activeElement).toBe(six);

    await click(six);

    expect(router.state.location.search).toEqual({ page: 6 });
    expect(currentLinks()).toStrictEqual(['Page 5']);
    expect(status.textContent).toBe('Loading…');
    expect(document.activeElement).toBe(six);
  });
});

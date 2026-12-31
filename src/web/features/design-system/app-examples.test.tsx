import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createRootRoute, createRouter, createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { afterAll, afterEach, beforeAll, expect, test, vi } from 'vitest';
import type * as metadata from '#web/ui/component-metadata.ts';
import { Section } from '#web/ui/kit.ts';
import type * as ownList from '../app-examples/examples.tsx';
import { invalidAppExamples, type AppExample } from './app-example.ts';

// Spec kit-and-app-parts, PR 4a: the examples of the app in the catalogue. This file ships to an app, so the page and
// the index run on fake entries; only AC-86 reads the list of the repo itself.
const state = vi.hoisted((): { examples: readonly unknown[] } => ({ examples: [] }));

vi.mock('../app-examples/examples.tsx', () => ({
  get appExamples() {
    return state.examples;
  },
}));

vi.mock('#web/ui/component-metadata.ts', () => ({
  components: [
    { name: 'Dipstick', source: 'src/web/ui/dipstick.tsx', public: true, importNames: ['Dipstick'], variants: {} },
  ],
}));

// A name the kit does not have: the search shows the kit example first when both have the name.
const DIPSTICK: AppExample = {
  names: ['Dipstick'],
  id: 'own-dipstick',
  text: 'A custom dipstick.',
  content: (
    <Section id="own-dipstick" title="Custom dipstick">
      <p>Dipstick reading</p>
    </Section>
  ),
};

const GAUGE: AppExample = {
  names: ['Gauge'],
  id: 'own-gauge',
  text: 'A custom gauge.',
  content: (
    <Section id="own-gauge" title="Custom gauge">
      <p>Dial reading</p>
    </Section>
  ),
};

const KIT_TABS = [
  'Basics',
  'Actions',
  'Forms',
  'Notices and status',
  'Data display',
  'Navigation and layout',
  'Shells',
  'Patterns',
];

afterEach(cleanup);

// jsdom has no scrollIntoView; showExample scrolls to the section after the focus.
beforeAll(() => {
  Object.defineProperty(Element.prototype, 'scrollIntoView', { configurable: true, value: vi.fn() });
});
afterAll(() => {
  Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
});

// The tabs are fixed when sections.ts loads, so every list gets fresh modules.
async function openPage(entry: string, examples: readonly AppExample[]) {
  state.examples = examples;
  vi.resetModules();
  const { DesignSystemPage } = await import('./design-system-page.tsx');
  const { ToastProvider } = await import('#core/web/ui/toast.tsx');
  const route = createRootRoute({ component: DesignSystemPage });
  const router = createRouter({ routeTree: route, history: createMemoryHistory({ initialEntries: [entry] }) });
  render(
    <ToastProvider>
      <QueryClientProvider client={new QueryClient()}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </ToastProvider>,
  );
  await screen.findByRole('tablist', { name: 'Components by kind' });
  return router;
}

function tabs(): HTMLElement[] {
  return within(screen.getByRole('tablist', { name: 'Components by kind' })).getAllByRole('tab');
}

function tabNames(): string[] {
  return tabs().map((tab) => tab.textContent.trim());
}

function selectedTab(): string | undefined {
  return tabs()
    .find((tab) => tab.getAttribute('aria-selected') === 'true')
    ?.textContent.trim();
}

test('kit-app-parts/AC-39: an example gives the last tab Eigen onderdelen; an empty list the tabs of today', async () => {
  await openPage('/?vak=eigen', [DIPSTICK, GAUGE]);

  expect(tabNames()).toStrictEqual([...KIT_TABS, 'Own components']);
  expect(selectedTab()).toBe('Own components');
  const headings = within(screen.getByRole('tabpanel')).getAllByRole('heading', { level: 2 });
  expect(headings.map((heading) => heading.textContent)).toStrictEqual(['Custom dipstick', 'Custom gauge']);

  cleanup();
  await openPage('/?vak=layout', []);

  expect(tabNames()).toStrictEqual(KIT_TABS);
}, 60_000);

test('kit-app-parts/AC-84: Toon opens the tab eigen with focus on the section; empty, ?vak=eigen is the first tab', async () => {
  const router = await openPage('/', [DIPSTICK]);
  fireEvent.change(screen.getByLabelText('Search components'), { target: { value: 'Dipstick' } });
  const button = screen.queryByRole('button', { name: 'Show Dipstick' });

  expect(button).toBeTruthy();
  if (button !== null) fireEvent.click(button);
  await waitFor(() => {
    expect(document.activeElement?.id).toBe('own-dipstick');
  });
  expect(router.state.location.search).toMatchObject({ vak: 'eigen' });
  expect(selectedTab()).toBe('Own components');

  cleanup();
  await openPage('/?vak=eigen', []);

  expect(selectedTab()).toBe('Basics');
}, 60_000);

const KNOWN = { kit: { ids: ['buttons'], names: ['Button'] }, components: ['Button', 'Meter', 'Gauge'] };
const entry = (id: string, name: string): AppExample => ({ names: [name], id, text: 'x', content: null });

test('kit-app-parts/AC-85: each wrong entry gets its message; a right entry and no entries get none', () => {
  expect(invalidAppExamples([entry('meter', 'Meter'), entry('meter', 'Gauge')], KNOWN)).toStrictEqual([
    'meter: id is used twice',
  ]);
  expect(invalidAppExamples([entry('buttons', 'Meter')], KNOWN)).toStrictEqual(['buttons: id is taken by the kit']);
  expect(invalidAppExamples([entry('meter', 'Button')], KNOWN)).toStrictEqual(['Button: has a kit example']);
  expect(invalidAppExamples([entry('meter', 'Metre')], KNOWN)).toStrictEqual(['Metre: no such component']);
  expect(invalidAppExamples([entry('meter', 'Meter'), entry('dial', 'Meter')], KNOWN)).toStrictEqual([
    'Meter: has two own examples',
  ]);
  expect(invalidAppExamples([entry('meter', 'Meter')], KNOWN)).toStrictEqual([]);
  expect(invalidAppExamples([], KNOWN)).toStrictEqual([]);
});

test('kit-app-parts/AC-86: the list of the repo itself has no wrong entries', async () => {
  const own = await vi.importActual<typeof ownList>('../app-examples/examples.tsx');
  const { components } = await vi.importActual<typeof metadata>('#web/ui/component-metadata.ts');
  // With an empty own list the page has no own tab and exampleTarget knows only the kit groups.
  await openPage('/', []);
  const ids = [...document.querySelectorAll('[id]')].map((element) => element.id);
  const { exampleTarget } = await import('./example-targets.ts');
  const names = components.map(({ name }) => name);
  const kit = { ids, names: names.filter((name) => exampleTarget(name) !== undefined) };

  expect(kit.names).toContain('Button');
  for (const id of ['example-refresh', 'component-search']) {
    expect(ids).toContain(id);
    expect(invalidAppExamples([{ names: [], id, text: 'x', content: null }], { kit, components: names })).toStrictEqual(
      [`${id}: id is taken by the kit`],
    );
  }
  expect(invalidAppExamples(own.appExamples, { kit, components: names })).toStrictEqual([]);
}, 60_000);

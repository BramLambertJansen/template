import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createRootRoute, createRouter, createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from 'vitest';
import { ToastProvider } from '#core/web/ui/toast.tsx';
import { components } from '#web/ui/component-metadata.ts';
import { copy } from '#web/copy/ui.ts';
import { DesignSystemPage } from './design-system-page.tsx';
import { appExamples } from '../app-examples/examples.tsx';
import { exampleTarget } from './example-targets.ts';

// Spec designsystem-toolbox, AC-1 through AC-5: the catalogue as a toolbox with tabs per kind (`vak`), a collapsed
// component list and a usage sentence per example section. Setup as in design-system-page.test.tsx.
afterEach(cleanup);

// jsdom has no scrollIntoView; showExample scrolls to the section after the focus.
beforeAll(() => {
  Object.defineProperty(Element.prototype, 'scrollIntoView', { configurable: true, value: vi.fn() });
});
afterAll(() => {
  Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
});

function setup(entry: string) {
  const route = createRootRoute({ component: DesignSystemPage });
  const router = createRouter({ routeTree: route, history: createMemoryHistory({ initialEntries: [entry] }) });
  render(
    <ToastProvider>
      <QueryClientProvider client={new QueryClient()}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </ToastProvider>,
  );
  return router;
}

const TABS = [
  copy.schillen.voorbeeld.basis,
  copy.schillen.voorbeeld.acties,
  copy.schillen.voorbeeld.formulieren,
  copy.schillen.voorbeeld.meldingen,
  'Data display',
  copy.schillen.voorbeeld.layout,
  copy.schillen.voorbeeld.schillen,
  copy.schillen.voorbeeld.patronen,
  // The tab for the examples of the app, last and only when there is one.
  ...(appExamples.length > 0 ? ['Own components'] : []),
];

const INTRO =
  'The toolbox of this app: all components and styles that screens are built with, with live examples in the real theme. Everything here is sample data; nothing changes real data.';

function normalized(text: string | null): string {
  return (text ?? '').replace(/\s+/g, ' ').trim();
}

function precedes(first: Element, second: Element): boolean {
  return (first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
}

function selectedTab(): string {
  const tablist = screen.getByRole('tablist', { name: 'Components by kind' });
  return normalized(within(tablist).getByRole('tab', { selected: true }).textContent);
}

function listToggle(): HTMLElement {
  return screen.getByRole('button', { name: 'List of all components' });
}

describe('designsystem-toolbox/AC-1: opbouw van de pagina', () => {
  test('designsystem-toolbox/AC-1: kop, inleiding, Componentenindex met dichte lijst en de tabbladen in volgorde', async () => {
    setup('/');
    const heading = await screen.findByRole('heading', { level: 1, name: copy.designSystem.title });
    const intro = screen.getByText(
      (_, element) => element?.tagName === 'P' && normalized(element.textContent) === INTRO,
    );
    const index = screen.getByRole('region', { name: 'Component index' });
    expect(
      within(index).getByText(
        'Find a component by name or variant. Show opens the right tab and jumps to the example.',
      ),
    ).toBeTruthy();
    expect(within(index).getByRole('button', { name: 'List of all components' }).getAttribute('aria-expanded')).toBe(
      'false',
    );
    const tablist = screen.getByRole('tablist', { name: 'Components by kind' });
    expect(
      within(tablist)
        .getAllByRole('tab')
        .map((tab) => normalized(tab.textContent)),
    ).toEqual(TABS);
    expect(precedes(heading, intro)).toBe(true);
    expect(precedes(intro, index)).toBe(true);
    expect(precedes(index, tablist)).toBe(true);
  });
});

describe('designsystem-toolbox/AC-2: tabblad uit de zoekparameter vak', () => {
  test('designsystem-toolbox/AC-2: ?vak=formulieren maakt Formulieren actief en verbergt de andere panelen', async () => {
    setup('/?vak=formulieren');
    expect(await screen.findByRole('region', { name: 'Form: states' })).toBeTruthy();
    expect(selectedTab()).toBe(copy.schillen.voorbeeld.formulieren);
    const tablist = screen.getByRole('tablist', { name: 'Components by kind' });
    const panels = within(tablist)
      .getAllByRole('tab')
      .map((tab) => ({
        selected: tab.getAttribute('aria-selected') === 'true',
        panel: document.getElementById(tab.getAttribute('aria-controls') ?? ''),
      }));
    expect(panels).toHaveLength(TABS.length);
    for (const { selected, panel } of panels) {
      expect(panel).not.toBeNull();
      expect(panel?.hidden).toBe(!selected);
    }
  });

  test.each(['/?vak=onzin', '/'])('designsystem-toolbox/AC-2: %s selecteert Basis', async (entry) => {
    setup(entry);
    expect(await screen.findByRole('region', { name: 'Tokens' })).toBeTruthy();
    expect(selectedTab()).toBe(copy.schillen.voorbeeld.basis);
    expect(screen.queryByRole('region', { name: 'Form: states' })).toBeNull();
  });

  test('designsystem-toolbox/AC-2: een ander tabblad kiezen zet vak in de URL', async () => {
    const router = setup('/');
    await screen.findByRole('tablist', { name: 'Components by kind' });
    fireEvent.click(screen.getByRole('tab', { name: copy.schillen.voorbeeld.acties }));
    await waitFor(() => {
      expect(router.state.location.search).toMatchObject({ vak: 'acties' });
    });
    expect(selectedTab()).toBe(copy.schillen.voorbeeld.acties);
    expect(screen.getByRole('region', { name: 'Button' })).toBeTruthy();
  });
});

describe('designsystem-toolbox/AC-3: Toon opent het tabblad en focust het voorbeeld', () => {
  test('designsystem-toolbox/AC-3: Toon Combobox vanaf Basis opent Formulieren als nieuwe stap, q blijft, sectie heeft focus', async () => {
    const router = setup('/');
    await screen.findByRole('tablist', { name: 'Components by kind' });
    fireEvent.change(screen.getByLabelText('Search components'), { target: { value: 'Combobox' } });
    await waitFor(() => {
      expect(router.state.location.search).toMatchObject({ q: 'Combobox' });
    });
    expect(selectedTab()).toBe(copy.schillen.voorbeeld.basis);
    const historyBefore = router.history.length;

    const show = screen.getByRole('button', { name: 'Show Combobox' });
    const targetId = show.getAttribute('aria-controls');
    expect(targetId).toBeTruthy();
    fireEvent.click(show);

    await waitFor(() => {
      expect(selectedTab()).toBe(copy.schillen.voorbeeld.formulieren);
    });
    await waitFor(() => {
      expect(document.activeElement?.id).toBe(targetId);
    });
    const focused = document.getElementById(targetId ?? '');
    expect(focused === null ? null : within(focused).getByRole('heading', { level: 2, name: 'Combobox' })).toBeTruthy();
    expect(router.state.location.search).toMatchObject({ q: 'Combobox', vak: 'formulieren' });
    expect(router.state.location.href).toContain('q=');
    expect(router.history.length).toBe(historyBefore + 1);

    // Going back in the browser restores the previous tab (spec: Focus en toetsenbord).
    router.history.back();
    await waitFor(() => {
      expect(selectedTab()).toBe(copy.schillen.voorbeeld.basis);
    });
  });

  test('designsystem-toolbox/AC-3: Toon TokenSwatch zonder vak in de URL zet vak=basis als nieuwe stap en focust', async () => {
    const router = setup('/?q=TokenSwatch');
    await screen.findByRole('tablist', { name: 'Components by kind' });
    expect(selectedTab()).toBe(copy.schillen.voorbeeld.basis);
    const historyBefore = router.history.length;

    const show = screen.getByRole('button', { name: 'Show TokenSwatch' });
    const targetId = show.getAttribute('aria-controls');
    fireEvent.click(show);

    await waitFor(() => {
      expect(document.activeElement?.id).toBe(targetId);
    });
    expect(router.state.location.search).toMatchObject({ q: 'TokenSwatch', vak: 'basis' });
    expect(router.history.length).toBe(historyBefore + 1);
  });
});

describe('designsystem-toolbox/AC-4: de lijst volgt de zoekopdracht', () => {
  test('designsystem-toolbox/AC-4: met ?q=tabs bij openen is de lijst open', async () => {
    setup('/?q=tabs');
    await screen.findByRole('region', { name: 'Component index' });
    expect(listToggle().getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByRole('button', { name: 'Show Tabs' })).toBeTruthy();
  });

  test('designsystem-toolbox/AC-4: zonder q dicht, tijdens typen open', async () => {
    setup('/');
    await screen.findByRole('region', { name: 'Component index' });
    expect(listToggle().getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('button', { name: 'Show Tabs' })).toBeNull();
    fireEvent.change(screen.getByLabelText('Search components'), { target: { value: 'tabs' } });
    await waitFor(() => {
      expect(listToggle().getAttribute('aria-expanded')).toBe('true');
    });
  });
});

// Sample from each tab: section title and usage sentence verbatim from the table in the spec.
const USAGE: readonly (readonly [string, readonly (readonly [string, string])[]])[] = [
  ['basis', [['Tokens', 'The basis of the appearance: all other components use these values.']]],
  [
    'acties',
    [
      ['Button', 'For an action. One primary per screen; destructive only for something that cannot be undone.'],
      ['CopyButton', 'Copy a value such as an address or code with one click.'],
      ['ConfirmDialog', 'Have an irreversible action confirmed; the focus is on Cancel.'],
    ],
  ],
  [
    'formulieren',
    [
      ['Form, Field and Input', 'Every form goes through Form; Field gives the label, explanation and error message.'],
      ['Combobox', 'One choice from a long list, with search.'],
      ['PasswordInput and DateInput', 'A password that you can show, and a date.'],
    ],
  ],
  [
    'meldingen',
    [
      ['Notice', 'A notice that stays on the page, in four tones.'],
      ['StatusBadge', 'The status of an item in a list or table.'],
      ['RouteError and NotFound', 'Error screens: something went wrong, no access, not found.'],
    ],
  ],
  [
    'gegevens',
    [
      ['DataTable', 'A table with search, filtering, sorting, selection and load more.'],
      ['DescriptionList', 'Properties of one item: term and value.'],
      ['QrCode', 'A QR code, for example to connect an authenticator app.'],
    ],
  ],
  [
    'layout',
    [
      ['PageHeader', 'The header of every page, with title and main action.'],
      ['Breadcrumbs', 'Shows where a page sits in the structure.'],
      ['Text, Heading, Stack and Inline', 'Text, headings and spacing; use these instead of your own classes.'],
    ],
  ],
  [
    'patronen',
    [
      ['Selection and bulk actions', 'Choose several rows and process them in one go.'],
      ['Refresh that keeps the content', 'Refresh data while the old content stays visible.'],
    ],
  ],
];

describe('designsystem-toolbox/AC-5: gebruikszin per sectie', () => {
  test.each(USAGE)(
    'designsystem-toolbox/AC-5: secties in ?vak=%s tonen hun gebruikszin onder de titel',
    async (vak, sections) => {
      setup(`/?vak=${vak}`);
      await screen.findByRole('tablist', { name: 'Components by kind' });
      for (const [title, sentence] of sections) {
        const region = screen.getByRole('region', { name: title });
        const heading = within(region).getAllByRole('heading', { level: 2, name: title })[0];
        const usage = within(region).getByText(sentence);
        expect(heading).toBeTruthy();
        if (heading !== undefined) expect(precedes(heading, usage)).toBe(true);
      }
    },
  );
});

// designsystem-toolbox/AC-7: the coverage stays without exceptions; every component from the source index has a location
// in a tab, and that section is in the page (even if its tab is closed). check:catalogus proves the source.
test('designsystem-toolbox/AC-7: elk component uit de bronindex heeft een voorbeeld in een tabblad', async () => {
  setup('/');
  await screen.findByRole('tablist', { name: 'Components by kind' });
  const missing = components.filter((item) => {
    const target = exampleTarget(item.naam);
    return target === undefined || document.getElementById(target.id) === null;
  });
  expect(missing.map((item) => item.naam)).toStrictEqual([]);
});

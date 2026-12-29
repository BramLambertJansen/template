import { copy } from '#web/copy/ui.ts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from '@tanstack/react-router';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import { ToastProvider } from '#core/web/ui/toast.tsx';
import { DesignSystemPage } from './design-system-page.tsx';
import { exampleTarget } from './example-targets.ts';

afterEach(cleanup);

const SECTION = 'Text, Heading, Stack and Inline';

// Spec designsystem-toolbox: the section is in the Navigatie en layout tab.
function setup() {
  const route = createRootRoute({ component: DesignSystemPage });
  const router = createRouter({ routeTree: route, history: createMemoryHistory({ initialEntries: ['/?vak=layout'] }) });
  return render(
    <ToastProvider>
      <QueryClientProvider client={new QueryClient()}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </ToastProvider>,
  );
}

async function section() {
  return within(await screen.findByRole('region', { name: SECTION }, { timeout: 2000 }));
}

// typografie-en-layout/AC-10
test('typografie-en-layout/AC-10: één vindplaats met de uitleg uit de spec voor alle vier componenten', () => {
  const text =
    'Typography and spacing from components: text size, tone and weight, headings per level and vertical or horizontal stacks.';
  const targets = ['Text', 'Heading', 'Stack', 'Inline'].map((name) => exampleTarget(name));
  expect(targets.map((target) => target?.text)).toStrictEqual([text, text, text, text]);
  expect(new Set(targets.map((target) => target?.id)).size).toBe(1);
});

// typografie-en-layout/AC-10
test('typografie-en-layout/AC-10: de sectie toont elke Text-variant met de letterlijke voorbeeldteksten', async () => {
  setup();
  const view = await section();
  const cases: readonly [string, string, readonly string[]][] = [
    ['Default text in the base size.', 'P', ['text-base', 'text-foreground', 'font-normal']],
    ['Small text.', 'P', ['text-sm']],
    ['Muted explanation.', 'P', ['text-muted-foreground']],
    ['Emphasis with medium weight.', 'P', ['font-medium']],
    ['Text in a span.', 'SPAN', []],
    ['Text in a div.', 'DIV', []],
    ['Muted explanation on a card.', 'P', ['text-muted-foreground']],
  ];
  for (const [text, tag, classes] of cases) {
    const element = view.getByText(text);
    expect(element.tagName, text).toBe(tag);
    expect([...element.classList], text).toEqual(expect.arrayContaining([...classes]));
  }
});

// typografie-en-layout/AC-10: the numeric variant of Heading is not enforced by the catalogue, but is here.
test('typografie-en-layout/AC-10: Heading toont niveau 2, 3 en 4 binnen de sectie', async () => {
  setup();
  const view = await section();
  for (const level of [2, 3, 4]) {
    const heading = view.getByRole('heading', { level, name: `Level ${String(level)} heading` });
    expect(heading.tagName).toBe(`H${String(level)}`);
  }
});

// typografie-en-layout/AC-10
test('typografie-en-layout/AC-10: Stack per gap, als ul, ol en section; Inline per gap, align en justify', async () => {
  setup();
  const view = await section();
  for (const gap of ['xs', 'sm', 'md', 'lg', 'xl']) expect(view.getAllByText(`Gap ${gap}`).length).toBeGreaterThan(0);
  for (const align of ['start', 'center', 'baseline']) expect(view.getByText(`Alignment ${align}`)).toBeTruthy();
  for (const justify of ['start', 'between', 'end']) expect(view.getByText(`Distribution ${justify}`)).toBeTruthy();
  expect(view.getByRole('region', { name: 'Example section' }).tagName).toBe('SECTION');
  const lists = view.getAllByRole('list');
  expect(lists.some((list) => list.tagName === 'UL')).toBe(true);
  expect(lists.some((list) => list.tagName === 'OL')).toBe(true);
  expect(view.getAllByText('First').length).toBeGreaterThan(1);
  expect(view.getAllByText('Draft').length).toBeGreaterThan(0);
});

// typografie-en-layout/AC-10
test('typografie-en-layout/AC-10: de componentindex vindt Text, Heading, Stack en Inline met hun tabblad', async () => {
  setup();
  const search = await screen.findByLabelText('Search components');
  // Search on cell text within the index: computing a row by accessible name over all rows takes too long in CI.
  const index = search.closest('section');
  expect(index?.getAttribute('aria-labelledby')).toBeTruthy();
  for (const name of ['Text', 'Heading', 'Stack', 'Inline']) {
    fireEvent.change(search, { target: { value: name } });
    const cell = await within(index ?? document.body).findByText(name, { selector: 'td' });
    const row = cell.closest('tr');
    expect(row === null ? null : within(row).getByText(copy.schillen.voorbeeld.layout)).toBeTruthy();
    expect(row === null ? null : within(row).getByRole('button', { name: `Show ${name}` })).toBeTruthy();
  }
});

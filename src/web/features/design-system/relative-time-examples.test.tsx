import { UiLanguageProvider } from '#core/web/ui/ui-language.tsx';
import { uiTexts } from '#core/web/copy/ui.ts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from '@tanstack/react-router';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import { ToastProvider } from '#core/web/ui/toast.tsx';
import * as ui from '#web/ui/kit.ts';
import { DesignSystemPage } from './design-system-page.tsx';
import { exampleTarget } from './example-targets.ts';

afterEach(cleanup);

const USAGE = 'A moment relative to now, with the full date for screen readers and as a tooltip.';

// Spec relatieve-tijd: the section is in the Gegevens tonen tab.
function setup() {
  const route = createRootRoute({ component: DesignSystemPage });
  const router = createRouter({
    routeTree: route,
    history: createMemoryHistory({ initialEntries: ['/?vak=gegevens'] }),
  });
  // The subject is the format, so the locale is named and the literals stay.
  return render(
    <UiLanguageProvider locale="nl-NL" texts={uiTexts}>
      <ToastProvider>
        <QueryClientProvider client={new QueryClient()}>
          <RouterProvider router={router} />
        </QueryClientProvider>
      </ToastProvider>
    </UiLanguageProvider>,
  );
}

test('relatieve-tijd/AC-9: RelativeTime comes from the barrel src/web/ui/kit.ts', () => {
  expect(typeof ui.RelativeTime).toBe('function');
});

test('relatieve-tijd/AC-10: location in the tab gegevens with the target text from the spec', () => {
  expect(exampleTarget('RelativeTime')).toStrictEqual({
    names: ['RelativeTime'],
    id: 'example-relative-time',
    section: 'gegevens',
    text: 'Look at moments in the past and the future; the full date is in the tooltip.',
  });
});

test('relatieve-tijd/AC-10: the section shows the usage sentence and the nine example terms with their text', async () => {
  setup();
  const region = await screen.findByRole('region', { name: 'RelativeTime' }, { timeout: 2000 });
  const view = within(region);
  expect(region.id).toBe('example-relative-time');
  expect(view.getByText(USAGE)).toBeTruthy();
  const cases: readonly (readonly [string, string])[] = [
    ['Just now', 'nu'],
    ['Minutes ago', '3 minuten geleden'],
    ['Today', '3 uur geleden'],
    ['Yesterday', 'gisteren'],
    ['Last week', 'vorige week'],
    ['Months ago', '3 maanden geleden'],
    ['Years ago', '3 jaar geleden'],
    ['Tomorrow', 'morgen'],
    ['In 2 weeks', 'over 2 weken'],
  ];
  const terms = region.querySelectorAll('dt');
  expect([...terms].map((term) => term.textContent)).toStrictEqual(cases.map(([term]) => term));
  for (const [term, text] of cases) {
    const value = view.getByText(term).nextElementSibling;
    const time = value?.querySelector('time');
    expect(time?.firstChild?.textContent, term).toBe(text);
  }
});

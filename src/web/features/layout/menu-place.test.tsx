import { QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { uiTexts } from '#core/web/copy/ui.ts';
import { createQueryClient } from '#core/web/lib/query.ts';
import { ErrorTextsProvider } from '#core/web/ui/error-texts.tsx';
import { TOPBAR_INLINE_ITEMS } from '#core/web/ui/topbar-shell.tsx';
import { ToastProvider } from '#core/web/ui/toast.tsx';
import { can } from '#shared/permissions.ts';
import { copy } from '#web/copy/ui.ts';
import { errorTexts } from '#web/copy/errors.ts';
import { navItems } from '#web/lib/nav.ts';
import { createAppRouter } from '#web/lib/router.ts';
import { APP_NAME } from '#shared/app.ts';

// Spec schillen, AC-20: the app chooses its main menu by one word (menuPlace in src/web/lib/nav.ts). The stand-in only
// changes that word; the list of items, the routes and the guards are those of the app.
const choice = vi.hoisted((): { place: 'side' | 'top'; before: number | undefined } => ({
  place: 'side',
  before: undefined,
}));
vi.mock('#web/lib/nav.ts', async (importOriginal) => {
  const original = await importOriginal<typeof import('#web/lib/nav.ts')>();
  const ownNumber: unknown = Reflect.get(original, 'itemsBeforeMore');
  return {
    ...original,
    get menuPlace() {
      return choice.place;
    },
    // Spec app-thema (AC-43): the same for the number of items in the top menu.
    get itemsBeforeMore() {
      return choice.before ?? ownNumber;
    },
  };
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  choice.before = undefined;
});

async function show(place: 'side' | 'top', role: 'user' | 'admin', at = '/') {
  choice.place = place;
  const me = { id: role, name: 'Anna Vaughan', email: 'anna@example.test', role, twoFactor: true };
  vi.stubGlobal('fetch', (url: string) =>
    Promise.resolve(new Response(JSON.stringify(url.endsWith('/api/me') ? me : { items: [], nextCursor: null }))),
  );
  const router = createAppRouter(createQueryClient(), createMemoryHistory({ initialEntries: [at] }));
  render(
    <ErrorTextsProvider texts={errorTexts}>
      <QueryClientProvider client={createQueryClient()}>
        <ToastProvider>
          <RouterProvider router={router} />
        </ToastProvider>
      </QueryClientProvider>
    </ErrorTextsProvider>,
  );
  const heading = (await screen.findByRole('heading', { level: 1 }, { timeout: 10_000 })).textContent;
  const name = place === 'side' ? uiTexts.mainMenu : uiTexts.mainNavigation;
  const nav = screen.getByRole('navigation', { name });
  return {
    heading,
    items: within(nav)
      .getAllByRole('link')
      .map((link) => link.getAttribute('href')),
    // In a column or not; the dev panel is an aside too, so ask where the menu itself stands.
    column: nav.closest('aside') !== null,
  };
}

describe('schillen/AC-20: both menus show the same screen and items', () => {
  test.each(['user', 'admin'] as const)(
    'schillen/AC-20: both menus show the same screen and items (%s)',
    async (role) => {
      const actor = { role, sessionStrength: 'mfa' } as const;
      const allowed = navItems.filter((item) => can(actor, item.permission)).map((item) => item.href);
      const side = await show('side', role);
      cleanup();
      const top = await show('top', role);

      expect([side.column, top.column], 'the side menu in a column, the top menu not').toStrictEqual([true, false]);
      expect(top.heading).toBe(side.heading);
      expect(side.items).toStrictEqual(allowed);
      expect(top.items).toStrictEqual(allowed.slice(0, TOPBAR_INLINE_ITEMS));
    },
  );

  test('schillen/AC-20: both menus show the same screen and items: an item of another role is in neither', async () => {
    for (const place of ['side', 'top'] as const) {
      const shown = await show(place, 'user');
      expect(shown.items, place).not.toContain('/admin');
      // The name stands in every menu of the shell, so more than once.
      expect(screen.getAllByText(APP_NAME).length, place).toBeGreaterThan(0);
      expect(screen.getByRole('heading', { level: 1 }).textContent, place).toBe(copy.home.title);
      cleanup();
    }
  });
});

describe('app-thema/AC-43: itemsBeforeMore in nav.ts', () => {
  test('app-thema/AC-43: the app menu shows one item before "More", the example shell with nine items still five', async () => {
    choice.before = 1;
    const actor = { role: 'admin', sessionStrength: 'mfa' } as const;
    const allowed = navItems.filter((item) => can(actor, item.permission)).map((item) => item.href);
    // More than one item, or "one" says nothing.
    expect(allowed.length).toBeGreaterThan(1);
    const app = await show('top', 'admin');
    expect(app.items).toStrictEqual(allowed.slice(0, 1));
    expect(screen.getByRole('button', { name: uiTexts.more })).toBeDefined();
    cleanup();

    const example = await show('top', 'admin', '/design-system?schil=topbalk&items=9');
    expect(example.items).toHaveLength(5);
  }, 30_000);
});

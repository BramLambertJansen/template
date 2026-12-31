import { QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { UI_LOCALES } from '#core/shared/language.ts';
import { validationTextSets } from '#core/shared/account/validation-texts.ts';
import { accountTextSets } from '#core/web/copy/account.ts';
import { coreErrorTextSets } from '#core/web/copy/errors.ts';
import { uiTextSets } from '#core/web/copy/ui.ts';
import { createQueryClient } from '#core/web/lib/query.ts';
import { ErrorTextsProvider } from '#core/web/ui/error-texts.tsx';
import { ToastProvider } from '#core/web/ui/toast.tsx';
import { UiLanguageProvider } from '#core/web/ui/ui-language.tsx';
import { accountPaths } from '#shared/account.ts';
import { appErrorTextsEn } from '#web/copy/errors.en.ts';
import { appErrorTextsNl } from '#web/copy/errors.nl.ts';
import { errorTexts } from '#web/copy/errors.ts';
import { appUiTextsEn } from '#web/copy/ui.en.ts';
import { appUiTextsNl } from '#web/copy/ui.nl.ts';
import { copy } from '#web/copy/ui.ts';
import { createAppRouter } from '#web/lib/router.ts';

// Spec ui-language, AC-7: the Dutch smoke test. The app is mocked to 'nl', so its copy and its zod schemas load Dutch,
// and the screens get the Dutch set of core from the provider, as main.tsx does. The API is mocked here.
// Template only (.kit/starter.json): an app has one language, and may write its own words over the sets.
vi.mock('#shared/app.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('#shared/app.ts')>()),
  APP_LANGUAGE: 'nl',
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const ADMIN = { id: 'a1', name: 'Bea', email: 'bea@example.test', role: 'admin', twoFactor: true };
const ACCOUNT = {
  id: 'u1',
  name: 'Anna',
  email: 'anna@example.test',
  role: 'user',
  status: 'active',
  createdAt: '2026-10-21T08:00:00Z',
  lastLoginAt: null,
  deactivated: false,
  blocked: false,
  invitation: null,
};

/** Every plain text in a set, at any depth; text functions are left out. */
function leaves(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  return typeof value === 'object' && value !== null ? Object.values(value).flatMap(leaves) : [];
}

const setsOf = (language: 'en' | 'nl') => [
  uiTextSets[language],
  accountTextSets[language],
  coreErrorTextSets[language],
  validationTextSets[language],
  language === 'en' ? [appUiTextsEn, appErrorTextsEn] : [appUiTextsNl, appErrorTextsNl],
];
const DUTCH = new Set(leaves(setsOf('nl')));
// A word that both languages write, such as "Accounts", says nothing about the language.
const ENGLISH_ONLY = new Set(leaves(setsOf('en')).filter((text) => !DUTCH.has(text)));

/** What a user reads or hears on the screen: every text node and every naming attribute. */
function shown(): string[] {
  const texts: string[] = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) texts.push(walker.currentNode.textContent?.trim() ?? '');
  for (const name of ['aria-label', 'placeholder', 'title', 'alt'])
    for (const element of document.body.querySelectorAll(`[${name}]`)) texts.push(element.getAttribute(name) ?? '');
  return texts;
}

const englishShown = (): string[] => shown().filter((text) => ENGLISH_ONLY.has(text));

function show(path: string, signedIn = true): void {
  vi.stubGlobal('fetch', (url: string) => {
    const reply = (status: number, body: unknown) => Promise.resolve(new Response(JSON.stringify(body), { status }));
    if (!signedIn) return reply(401, { code: 'UNAUTHENTICATED' });
    if (url.startsWith('/api/me/sessions')) return reply(200, { items: [] });
    if (url.startsWith('/api/accounts'))
      return reply(200, { items: [ACCOUNT], page: 1, pageSize: 25, total: { count: 1, more: false } });
    return reply(200, ADMIN);
  });
  const queryClient = createQueryClient();
  const router = createAppRouter(queryClient, createMemoryHistory({ initialEntries: [path] }));
  render(
    <UiLanguageProvider locale={UI_LOCALES.nl} texts={uiTextSets.nl}>
      <ErrorTextsProvider texts={errorTexts}>
        <QueryClientProvider client={queryClient}>
          <ToastProvider>
            <RouterProvider router={router} />
          </ToastProvider>
        </QueryClientProvider>
      </ErrorTextsProvider>
    </UiLanguageProvider>,
  );
}

const texts = accountTextSets.nl;
const heading = (level: number, name: string) => screen.findByRole('heading', { level, name });

describe('ui-language/AC-7: with APP_LANGUAGE nl the screens show the Dutch sets and no English text', () => {
  test('the login screen', async () => {
    show(accountPaths.login, false);

    await heading(1, texts.login.title);
    expect(screen.getByLabelText(texts.login.email)).toBeTruthy();
    expect(screen.getByRole('button', { name: texts.login.submit })).toBeTruthy();
    expect(screen.getByRole('button', { name: texts.login.visibilityLabel })).toBeTruthy();
    expect(document.documentElement.lang).toBe(UI_LOCALES.nl);
    expect(englishShown()).toStrictEqual([]);
  });

  test('a form with a field error', async () => {
    show(accountPaths.login, false);

    fireEvent.click(await screen.findByRole('button', { name: texts.login.submit }));

    expect(await screen.findByText(validationTextSets.nl.email)).toBeTruthy();
    expect(screen.getByText(validationTextSets.nl.passwordMissing)).toBeTruthy();
    expect(englishShown()).toStrictEqual([]);
  });

  test('the accounts list', async () => {
    show(accountPaths.accounts);

    await heading(1, texts.accounts.title);
    expect(await screen.findByRole('cell', { name: texts.accounts.statuses.active })).toBeTruthy();
    expect(screen.getByRole('columnheader', { name: texts.accounts.name })).toBeTruthy();
    expect(screen.getByRole('button', { name: texts.accounts.invite })).toBeTruthy();
    // The menu of the layout, a text of the app.
    expect(screen.getAllByRole('link', { name: copy.nav.dashboard }).length).toBeGreaterThan(0);
    expect(englishShown()).toStrictEqual([]);
  });

  test('the own-account page', async () => {
    show(accountPaths.account);

    await heading(1, texts.account.title);
    await heading(2, texts.account.sessions.title);
    expect(screen.getByRole('textbox', { name: texts.account.name.label })).toBeTruthy();
    expect(screen.getByRole('heading', { level: 2, name: texts.account.password.title })).toBeTruthy();
    expect(englishShown()).toStrictEqual([]);
  });

  test('self-test: an English text of a set on a screen is found', () => {
    document.body.innerHTML = `<p>${accountTextSets.en.login.submit}</p><input aria-label="${uiTextSets.en.close}">`;

    expect(englishShown()).toStrictEqual([accountTextSets.en.login.submit, uiTextSets.en.close]);
    document.body.innerHTML = '';
  });
});

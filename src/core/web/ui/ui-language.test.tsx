import { cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from 'vitest';
import { DEFAULT_UI_LANGUAGE, UI_LOCALES } from '../../shared/language.ts';
import { uiTextSets, type UiTexts } from '../copy/ui.ts';
import { themeOptions, defineThemes } from '../lib/theme.ts';
import { Combobox } from './combobox.tsx';
import { CopyButton } from './copy-button.tsx';
import { Dialog } from './dialog.tsx';
import { RelativeTime } from './relative-time.tsx';
import { UiLanguageProvider, useFormat, useUiLocale, useUiTexts } from './ui-language.tsx';

const original = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'showModal');
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  Object.defineProperty(Element.prototype, 'scrollIntoView', { value: vi.fn(), configurable: true });
});
afterAll(() => {
  if (original === undefined) Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal');
  else Object.defineProperty(HTMLDialogElement.prototype, 'showModal', original);
  Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
});
afterEach(() => {
  cleanup();
  document.documentElement.removeAttribute('lang');
});

// A third language, which core does not ship.
const own: UiTexts = { ...uiTextSets.en, close: 'Fermer', copy: 'Copier' };

const SETS = [
  { name: 'the English set', locale: 'en-GB', texts: uiTextSets.en },
  { name: 'the Dutch set', locale: 'nl-NL', texts: uiTextSets.nl },
  { name: 'a set of its own', locale: 'fr-FR', texts: own },
];

function Screen({ closeLabel, label }: { readonly closeLabel?: string; readonly label?: string }) {
  return (
    <>
      <CopyButton value="x" {...(label === undefined ? {} : { label })} />
      <Dialog open onOpenChange={() => undefined} title="Title" {...(closeLabel === undefined ? {} : { closeLabel })}>
        <p>Body</p>
      </Dialog>
    </>
  );
}

function expectButtons(...names: readonly string[]) {
  for (const name of names) expect(screen.getByRole('button', { name })).toBeDefined();
}

describe('ui-language/AC-3: core components show the texts of the provider', () => {
  test('without a provider the set of DEFAULT_UI_LANGUAGE', () => {
    render(<Screen />);

    const texts = uiTextSets[DEFAULT_UI_LANGUAGE];
    expectButtons(texts.close, texts.copy);
  });

  test.each(SETS)('inside the provider with $name', ({ locale, texts }) => {
    render(
      <UiLanguageProvider locale={locale} texts={texts}>
        <Screen />
      </UiLanguageProvider>,
    );

    expectButtons(texts.close, texts.copy);
  });

  test.each(SETS)('a prop that replaces the word still wins over $name', ({ locale, texts }) => {
    render(
      <UiLanguageProvider locale={locale} texts={texts}>
        <Screen closeLabel="Own close" label="Own copy" />
      </UiLanguageProvider>,
    );

    expectButtons('Own close', 'Own copy');
    expect(screen.queryByRole('button', { name: texts.close })).toBeNull();
    expect(screen.queryByRole('button', { name: texts.copy })).toBeNull();
  });

  test('themeOptions takes the word for no theme from the texts it is given', () => {
    const themes = defineThemes({ blue: { label: 'Blue' } });

    expect(themeOptions(themes, own)[0]?.label).toBe(own.defaultAppTheme);
    expect(themeOptions(themes, uiTextSets.en)[0]?.label).toBe(uiTextSets.en.defaultAppTheme);
    expect(themeOptions(themes)[0]?.label).toBe(uiTextSets[DEFAULT_UI_LANGUAGE].defaultAppTheme);
  });
});

// A component that shows everything the provider gives, mounted once and fed another set.
const OPTIONS = [{ value: 'a', label: 'Izmir' }];

function Mounted() {
  return (
    <>
      <p data-testid="text">{useUiTexts().loading}</p>
      <p data-testid="locale">{useUiLocale()}</p>
      <RelativeTime iso="2026-12-05T10:00:00Z" now={new Date('2026-12-06T10:00:00Z')} />
      <Combobox aria-label="City" value="" onValueChange={() => undefined} options={OPTIONS} />
    </>
  );
}

const provided = (locale: string, texts: UiTexts) => (
  <UiLanguageProvider locale={locale} texts={texts}>
    <Mounted />
  </UiLanguageProvider>
);

describe('ui-language/AC-12: another set and locale reach the mounted component', () => {
  test('text, locale, relative time and the search of Combobox follow', () => {
    const view = render(provided('en-GB', uiTextSets.en));
    const text = screen.getByTestId('text');
    const input = screen.getByRole('combobox', { name: 'City' });
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: 'iz' } });
    expect(text.textContent).toBe(uiTextSets.en.loading);
    expect(view.container.querySelector('time')?.firstChild?.textContent).toBe('yesterday');
    expect(screen.queryAllByRole('option')).toHaveLength(1);

    view.rerender(provided('nl-NL', uiTextSets.nl));

    expect(screen.getByTestId('text')).toBe(text);
    expect(text.textContent).toBe(uiTextSets.nl.loading);
    expect(screen.getByTestId('locale').textContent).toBe('nl-NL');
    expect(view.container.querySelector('time')?.firstChild?.textContent).toBe('gisteren');

    // In Turkish a capital I becomes a dotless one, so "iz" no longer finds "Izmir".
    view.rerender(provided('tr-TR', uiTextSets.en));

    expect(screen.queryAllByRole('option')).toHaveLength(0);
  });

  test('useFormat gives the same object while the locale stays, and another one for another locale', () => {
    let locale = 'en-GB';
    const hook = renderHook(useFormat, {
      wrapper: ({ children }: { children: ReactNode }) => (
        <UiLanguageProvider locale={locale} texts={{ ...uiTextSets.en }}>
          {children}
        </UiLanguageProvider>
      ),
    });
    const first = hook.result.current;
    hook.rerender();
    expect(hook.result.current).toBe(first);

    locale = 'nl-NL';
    hook.rerender();
    expect(hook.result.current).not.toBe(first);
    expect(hook.result.current.date('2026-12-06T10:00:00Z')).toBe('6 december 2026');
  });

  test('without a provider the locale of DEFAULT_UI_LANGUAGE', () => {
    expect(renderHook(useUiLocale).result.current).toBe(UI_LOCALES[DEFAULT_UI_LANGUAGE]);
  });
});

test('ui-language/AC-13: the provider puts its locale on <html lang>, and the new one when it changes', () => {
  const view = render(
    <UiLanguageProvider locale="en-GB" texts={uiTextSets.en}>
      <p />
    </UiLanguageProvider>,
  );
  expect(document.documentElement.lang).toBe('en-GB');

  view.rerender(
    <UiLanguageProvider locale="nl-NL" texts={uiTextSets.nl}>
      <p />
    </UiLanguageProvider>,
  );
  expect(document.documentElement.lang).toBe('nl-NL');
});

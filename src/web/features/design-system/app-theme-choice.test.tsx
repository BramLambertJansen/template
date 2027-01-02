import { uiTexts, uiTextSets } from '#core/web/copy/ui.ts';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import { defineThemes } from '#core/web/lib/theme.ts';
import { UiLanguageProvider } from '#core/web/ui/ui-language.tsx';
import { AppThemeChoice } from './app-theme-choice.tsx';

// Spec trial-screen: the choice of the theme of the whole app, at the end of the example work screen. An own registry: the
// themes of the app may be any, or none.
const themes = defineThemes({ one: { label: 'One' }, two: { label: 'Two' } });
const html = document.documentElement;

afterEach(() => {
  cleanup();
  localStorage.clear();
  delete html.dataset['appTheme'];
});

const picker = () => screen.getByRole<HTMLSelectElement>('combobox', { name: uiTexts.appTheme });

test('the picker of the trial screen shows the theme of the document, sets and clears it there and keeps the focus', () => {
  html.dataset['appTheme'] = 'two';
  render(<AppThemeChoice themes={themes} />);
  expect(picker().value).toBe('two');

  picker().focus();
  fireEvent.change(picker(), { target: { value: 'one' } });
  expect([html.getAttribute('data-app-theme'), localStorage.getItem('app-thema'), picker().value]).toStrictEqual([
    'one',
    'one',
    'one',
  ]);
  expect(document.activeElement).toBe(picker());

  fireEvent.change(picker(), { target: { value: '' } });
  expect([html.hasAttribute('data-app-theme'), localStorage.getItem('app-thema'), picker().value]).toStrictEqual([
    false,
    null,
    '',
  ]);
  expect(document.activeElement).toBe(picker());
});

test('the description of the picker is "For the whole app in this browser, until you choose Default here."', () => {
  render(<AppThemeChoice themes={themes} />);
  const ids = picker().getAttribute('aria-describedby')?.split(' ') ?? [];
  expect(ids.map((id) => document.getElementById(id)?.textContent)).toStrictEqual([
    'For the whole app in this browser, until you choose Default here.',
  ]);
});

test('the description names the default option as the list does, also in Dutch', () => {
  render(
    <UiLanguageProvider locale="nl-NL" texts={uiTextSets.nl}>
      <AppThemeChoice themes={themes} />
    </UiLanguageProvider>,
  );
  const option = screen.getByRole('option', { name: uiTextSets.nl.defaultAppTheme });
  expect(screen.getByText(/until you choose/).textContent).toContain(` ${option.textContent} here.`);
  expect(option.textContent).not.toBe(uiTextSets.en.defaultAppTheme);
});

test('without themes the trial screen has no picker', () => {
  const { container } = render(<AppThemeChoice themes={defineThemes({})} />);
  expect(container.innerHTML).toBe('');
});

import { uiTexts } from '#core/web/copy/ui.ts';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { defineThemes } from '#core/web/lib/theme.ts';
import { LookAdjuster } from './look-adjuster.tsx';

// Spec app-thema, part E: the section "Adjust the look" (AC-44, AC-46, AC-58, AC-64). jsdom has no CSS, so nothing of the
// look itself is measured here. An own registry: the app's themes may go. The texts of the section are fixed English.
const themes = defineThemes({ probe: { label: 'Probe' } });

const NOTHING = 'Nothing chosen yet.';
const COLOR = 'Main color in light mode';
const LINES = 'Lines for the theme';
const PASTE = 'Paste these lines in src/web/styles/theme.css, below the blocks of the app itself and above the themes.';
const PASTE_THEME = 'Paste these lines in src/web/styles/theme.css, below the blocks of this theme.';
const FLAT = 'The button gets one flat color; leave out the line with --button-background-image to keep the gradient.';
const DARK_TOO =
  'This color also counts in dark mode and is often hard to read there. Switch to dark mode and choose a color there too.';
const DARK_TOO_THEME =
  'This color also counts in dark mode, unless this theme has its own there. Switch to dark mode to check it.';

// A sheet of someone else: it stays, whatever the section does.
let other: CSSStyleSheet;
beforeEach(() => {
  other = new CSSStyleSheet();
  other.replaceSync('p { margin: 0; }');
  document.adoptedStyleSheets = [other];
});
afterEach(() => {
  cleanup();
  document.adoptedStyleSheets = [];
  delete document.documentElement.dataset['appTheme'];
});

const colorField = () => screen.getByLabelText<HTMLInputElement>(COLOR);
const lines = () => screen.getByRole<HTMLTextAreaElement>('textbox', { name: LINES }).value;
const pickColor = (hex: string) => fireEvent.change(colorField(), { target: { value: hex } });
// By position, so the test does not depend on how an option writes its value. 0 is "As in the theme".
function pickOption(name: 'Rounding' | 'Space', index: number) {
  const select = screen.getByRole<HTMLSelectElement>('combobox', { name });
  fireEvent.change(select, { target: { value: select.options[index]?.value } });
}
const startAgain = () => fireEvent.click(screen.getByRole('button', { name: 'Start again' }));

const rulesOf = (sheet: CSSStyleSheet) => [...sheet.cssRules].map((rule) => rule.cssText);
// jsdom hands out its own kind of array, which toStrictEqual never finds equal to one of the test: compare a copy.
const adopted = () => [...document.adoptedStyleSheets];
const own = () => adopted().filter((sheet) => sheet !== other);
function expectSheetIsTheLines() {
  const reference = new CSSStyleSheet();
  reference.replaceSync(lines());
  expect(rulesOf(reference).length).toBeGreaterThan(0);
  expect(document.adoptedStyleSheets).toHaveLength(2);
  expect(document.adoptedStyleSheets).toContain(other);
  expect(own().map(rulesOf)).toStrictEqual([rulesOf(reference)]);
}

function expectNothingChosen() {
  expect(screen.getByText(NOTHING)).toBeDefined();
  expect(screen.queryByRole('textbox', { name: LINES })).toBeNull();
  expect(screen.queryByRole('button', { name: uiTexts.copy })).toBeNull();
  expect(adopted()).toStrictEqual([other]);
  expect(colorField().value).toBe('#000000');
}

describe('app-thema/AC-44: the preview is the lines themselves', () => {
  test('app-thema/AC-44: a choice adds one sheet with the rules of the lines; a next choice replaces its text', () => {
    render(<LookAdjuster themes={themes} picked={null} />);
    pickOption('Rounding', 3);
    expect(lines()).toContain('--radius: 0.5rem');
    expectSheetIsTheLines();
    const [sheet] = own();
    pickOption('Rounding', 8);
    expect(lines()).toContain('--radius: 2rem');
    expect(lines()).not.toContain('0.5rem');
    expectSheetIsTheLines();
    expect(sheet === undefined ? [] : rulesOf(sheet).join()).toContain('--radius: 2rem');
  });

  test('app-thema/AC-44: after "Start again" the sheet is gone and the other sheet stays', () => {
    render(<LookAdjuster themes={themes} picked={null} />);
    pickColor('#336699');
    expectSheetIsTheLines();
    startAgain();
    expect(screen.getByText(NOTHING)).toBeDefined();
    expect(adopted()).toStrictEqual([other]);
  });

  test('app-thema/AC-44: after unmounting the sheet is gone and the other sheet stays', () => {
    const view = render(<LookAdjuster themes={themes} picked={null} />);
    pickOption('Space', 1);
    expectSheetIsTheLines();
    view.unmount();
    expect(adopted()).toStrictEqual([other]);
  });
});

describe('app-thema/AC-58: nothing chosen', () => {
  test('app-thema/AC-58: it says so, without lines field, copy button or sheet; the color field has #000000', () => {
    render(<LookAdjuster themes={themes} picked={null} />);
    expectNothingChosen();
  });

  test('app-thema/AC-58: another theme in the picker after a choice gives the same', () => {
    const view = render(<LookAdjuster themes={themes} picked={null} />);
    pickColor('#336699');
    pickOption('Rounding', 3);
    expectSheetIsTheLines();
    view.rerender(<LookAdjuster themes={themes} picked="probe" />);
    expectNothingChosen();
  });

  test('app-thema/AC-58: another theme on <html> after a choice gives the same, also with one in the picker', async () => {
    render(<LookAdjuster themes={themes} picked="probe" />);
    pickOption('Rounding', 3);
    expectSheetIsTheLines();
    document.documentElement.dataset['appTheme'] = 'probe';
    await waitFor(expectNothingChosen);
  });
});

describe('app-thema/AC-46: the theme in the lines is one of the registry', () => {
  test('app-thema/AC-46: without a choice in the picker the theme on <html> counts when it is in the registry', () => {
    document.documentElement.dataset['appTheme'] = 'probe';
    render(<LookAdjuster themes={themes} picked={null} />);
    pickOption('Rounding', 3);
    expect(lines()).toContain("[data-app-theme='probe']");
  });

  test.each(['unknown', "x'] , :root, [data-x='", 'constructor'])(
    'app-thema/AC-46: the name %s on <html> is not in the registry and not in the lines',
    (name) => {
      document.documentElement.dataset['appTheme'] = name;
      render(<LookAdjuster themes={themes} picked={null} />);
      pickOption('Rounding', 3);
      expect(lines()).toContain(':root');
      expect(lines()).not.toContain('data-app-theme');
      expect(lines()).not.toContain(name);
    },
  );
});

// The text of the elements a field names in aria-describedby.
function description(field: HTMLElement): string {
  const ids = (field.getAttribute('aria-describedby') ?? '').split(/\s+/).filter((id) => id !== '');
  return ids.map((id) => document.getElementById(id)?.textContent ?? '').join(' ');
}

describe('app-thema/AC-64: the texts below the fields are their description', () => {
  test.each([
    ['without a theme', { picked: null, paste: PASTE, darkToo: DARK_TOO }],
    ['in a theme', { picked: 'probe', paste: PASTE_THEME, darkToo: DARK_TOO_THEME }],
  ] as const)('app-thema/AC-64: %s, for the lines field and the color field', (_case, { picked, paste, darkToo }) => {
    render(<LookAdjuster themes={themes} picked={picked} />);
    pickColor('#336699');
    const field = screen.getByRole('textbox', { name: LINES });
    expect(description(field)).toContain(paste);
    expect(description(field)).toContain(FLAT);
    expect(description(colorField())).toContain(darkToo);
  });
});

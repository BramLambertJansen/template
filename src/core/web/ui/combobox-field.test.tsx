import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from 'vitest';
import { uiTextSets } from '../copy/ui.ts';
import { Combobox } from './combobox.tsx';
import { UiLanguageProvider } from './ui-language.tsx';

// Spec field-as-one: what stands inside the Combobox and what the open list marks.
beforeAll(() => {
  Object.defineProperty(Element.prototype, 'scrollIntoView', { value: vi.fn(), configurable: true });
});
afterAll(() => {
  Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
});
afterEach(cleanup);

const options = [
  { value: 'user', label: 'User' },
  { value: 'admin', label: 'Administrator' },
];
const CLEAR = 'Clear choice';
function arrowNamed(name: string) {
  expect(screen.queryAllByRole('button', { name })).toHaveLength(1);
  return screen.getByRole('button', { name });
}
const showList = () => arrowNamed(uiTextSets.en.showList);

// The events of a mouse press, in the order of a browser.
function press(element: HTMLElement) {
  fireEvent.pointerDown(element);
  fireEvent.mouseDown(element);
  fireEvent.pointerUp(element);
  fireEvent.mouseUp(element);
  fireEvent.click(element);
}

function Example({
  initial = 'user',
  onChange,
}: {
  readonly initial?: string;
  readonly onChange?: (value: string) => void;
}) {
  const [value, setValue] = useState(initial);
  return (
    <UiLanguageProvider locale="en-GB" texts={uiTextSets.en}>
      <Combobox
        aria-label="Role"
        value={value}
        onValueChange={(next) => {
          onChange?.(next);
          setValue(next);
        }}
        options={options}
        clearable
        clearLabel={CLEAR}
      />
    </UiLanguageProvider>
  );
}

const marksOf = (name: string) =>
  screen.getByRole('option', { name }).querySelectorAll('.popup-check[aria-hidden="true"]').length;

test('field-as-one/AC-4: only the selected option holds a check mark, hidden from its name', () => {
  render(<Example />);
  const input = screen.getByRole('combobox', { name: 'Role' });
  fireEvent.focus(input);

  expect(marksOf('User')).toBe(1);
  expect(marksOf('Administrator')).toBe(0);
  // The mark is not part of the name or the text of the row.
  expect(screen.getByRole('option', { name: 'User' }).textContent).toBe('User');

  fireEvent.click(screen.getByRole('option', { name: 'Administrator' }));
  fireEvent.click(input);
  expect(marksOf('Administrator')).toBe(1);
  expect(marksOf('User')).toBe(0);
});

test('field-as-one/AC-22: the clear button has the name of clearLabel, an icon and no visible text, and goes without a value', () => {
  render(<Example />);
  const clear = screen.getByRole('button', { name: CLEAR });
  expect(clear.querySelectorAll('svg')).toHaveLength(1);
  const visible = clear.cloneNode(true);
  if (!(visible instanceof HTMLElement)) throw new Error('no element');
  for (const hidden of visible.querySelectorAll('.sr-only')) hidden.remove();
  expect(visible.textContent).toBe('');

  fireEvent.click(clear);
  expect(screen.queryByRole('button', { name: CLEAR })).toBeNull();
});

describe('field-as-one/AC-26: the arrow of the Combobox', () => {
  test.each(['en', 'nl'] as const)(
    'field-as-one/AC-26: is named by the core text showList (%s), is out of the Tab order and is a plain button',
    (language) => {
      render(
        <UiLanguageProvider locale={language} texts={uiTextSets[language]}>
          <Combobox aria-label="Role" value="" onValueChange={() => undefined} options={options} />
        </UiLanguageProvider>,
      );
      const arrow = arrowNamed(uiTextSets[language].showList);
      expect(arrow.getAttribute('tabindex')).toBe('-1');
      expect(arrow.getAttribute('type')).toBe('button');
    },
  );

  test('field-as-one/AC-26: has aria-expanded that follows the list, and aria-controls while it is open', () => {
    render(<Example />);
    const input = screen.getByRole('combobox', { name: 'Role' });
    expect(showList().getAttribute('aria-expanded')).toBe('false');
    expect(showList().hasAttribute('aria-controls')).toBe(false);

    press(showList());
    expect(showList().getAttribute('aria-expanded')).toBe('true');
    expect(showList().getAttribute('aria-controls')).toBe(screen.getByRole('listbox').id);

    fireEvent.keyDown(input, { key: 'Escape' });
    expect(showList().getAttribute('aria-expanded')).toBe('false');
    expect(showList().hasAttribute('aria-controls')).toBe(false);
  });
});

test.each(['disabled', 'readOnly'] as const)(
  'field-as-one/AC-27: a %s Combobox has a disabled cross and arrow, and a click changes and opens nothing',
  (state) => {
    const change = vi.fn();
    render(
      <UiLanguageProvider locale="en-GB" texts={uiTextSets.en}>
        <Combobox
          aria-label="Role"
          value="user"
          onValueChange={change}
          options={options}
          clearable
          clearLabel={CLEAR}
          {...{ [state]: true }}
        />
      </UiLanguageProvider>,
    );
    const buttons = [screen.getByRole('button', { name: CLEAR }), showList()];
    for (const button of buttons) {
      expect(button.hasAttribute('disabled')).toBe(true);
      press(button);
    }
    expect(change).not.toHaveBeenCalled();
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(screen.getByDisplayValue('User')).toBe(screen.getByRole('combobox'));
  },
);

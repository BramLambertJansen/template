import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { uiTexts } from '../copy/ui.ts';
import { DateInput } from './date-input.tsx';

const original = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'showPicker');
afterEach(() => {
  cleanup();
  if (original === undefined) Reflect.deleteProperty(HTMLInputElement.prototype, 'showPicker');
  else Object.defineProperty(HTMLInputElement.prototype, 'showPicker', original);
});

// Renders in a browser with or without showPicker: the calendar button and the room the input keeps for it.
function renderWith(showPicker: (() => void) | undefined) {
  Object.defineProperty(HTMLInputElement.prototype, 'showPicker', { configurable: true, value: showPicker });
  render(<DateInput aria-label="Date" />);
  const found = {
    buttons: screen.queryAllByRole('button', { name: uiTexts.openCalendar }).length,
    room: screen.getByLabelText('Date').classList.contains('pe-control'),
  };
  cleanup();
  return found;
}

test('field-as-one/AC-30: without showPicker DateInput has no button and no pe-control, with it both', () => {
  expect(renderWith(vi.fn())).toStrictEqual({ buttons: 1, room: true });
  expect(renderWith(undefined)).toStrictEqual({ buttons: 0, room: false });
});

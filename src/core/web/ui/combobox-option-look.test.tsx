// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import { Combobox } from './combobox.tsx';

afterEach(cleanup);

test('a combobox option wraps a long word and shows the disabled cursor', () => {
  const options = [{ value: 'a', label: 'Arbeidsongeschiktheidsverzekering', disabled: true }];
  render(<Combobox aria-label="Role" value="" onValueChange={() => undefined} options={options} />);
  fireEvent.click(screen.getByRole('combobox'));

  expect([...screen.getByRole('option').classList]).toEqual(
    expect.arrayContaining(['popup-item', 'break-words', 'aria-disabled:cursor-not-allowed']),
  );
});

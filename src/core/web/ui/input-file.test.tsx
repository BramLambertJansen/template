import { createRef } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { uiTexts } from '../copy/ui.ts';
import { Input } from './input.tsx';

afterEach(cleanup);

const file = (name: string) => new File(['x'], name);

test('the file field shows "No file chosen yet", or the names of the chosen files with a comma between them', () => {
  render(<Input type="file" multiple aria-label="Attachment" />);
  const input = screen.getByLabelText('Attachment');
  expect(screen.getByText(uiTexts.noFileChosen)).toBeTruthy();
  fireEvent.change(input, { target: { files: [file('one.pdf'), file('two.pdf')] } });
  expect(screen.getByText('one.pdf, two.pdf')).toBeTruthy();
  expect(screen.queryByText(uiTexts.noFileChosen)).toBeNull();
  fireEvent.change(input, { target: { files: [] } });
  expect(screen.getByText(uiTexts.noFileChosen)).toBeTruthy();
  expect(screen.queryByText('one.pdf, two.pdf')).toBeNull();
});

test('the file field keeps the className, ref, onChange and aria attributes of its caller; a disabled one has no cross', () => {
  const ref = createRef<HTMLInputElement>();
  const change = vi.fn();
  const field = (disabled: boolean) => (
    <Input
      type="file"
      ref={ref}
      className="caller-class"
      onChange={change}
      disabled={disabled}
      aria-label="Attachment"
      aria-invalid
      aria-describedby="error"
    />
  );
  const view = render(field(false));
  const input = screen.getByLabelText('Attachment');
  expect(ref.current).toBe(input);
  expect(input.getAttribute('type')).toBe('file');
  expect(input.classList.contains('caller-class')).toBe(true);
  expect(input.getAttribute('aria-invalid')).toBe('true');
  expect(input.getAttribute('aria-describedby')).toBe('error');
  expect(screen.queryByRole('button')).toBeNull();
  fireEvent.change(input, { target: { files: [file('one.pdf')] } });
  expect(change).toHaveBeenCalledOnce();
  const cross = screen.getByRole('button', { name: uiTexts.removeFile });
  expect(cross.getAttribute('type')).toBe('button');
  view.rerender(field(true));
  expect(screen.queryByRole('button')).toBeNull();
  expect(screen.getByText('one.pdf')).toBeTruthy();
  view.rerender(field(false));
  fireEvent.click(screen.getByRole('button', { name: uiTexts.removeFile }));
  expect(change).toHaveBeenCalledTimes(2);
});

test('the file field shows no name of a file that its caller took out, in onChange or later from code', () => {
  const input = () => screen.getByLabelText('Attachment');
  const empty = () => Object.defineProperty(input(), 'files', { value: [], configurable: true });
  const view = render(<Input type="file" aria-label="Attachment" onChange={empty} />);
  fireEvent.change(input(), { target: { files: [file('one.pdf')] } });
  expect(screen.queryByText('one.pdf')).toBeNull();

  view.rerender(<Input type="file" aria-label="Attachment" />);
  fireEvent.change(input(), { target: { files: [file('two.pdf')] } });
  expect(screen.getByText('two.pdf')).toBeTruthy();
  empty();
  view.rerender(<Input type="file" aria-label="Attachment" />);
  expect(screen.queryByText('two.pdf')).toBeNull();
  expect(screen.getByText(uiTexts.noFileChosen)).toBeTruthy();
});

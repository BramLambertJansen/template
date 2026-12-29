import { uiTexts } from '../copy/ui.ts';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { Button } from './button.tsx';
import { DateInput } from './date-input.tsx';
import { ErrorTextsProvider } from './error-texts.tsx';
import { Form, FormField, useZodForm } from './form.tsx';
import { PasswordInput } from './password-input.tsx';

afterEach(cleanup);
const schema = z
  .object({ password: z.string().min(1, 'Enter a password.'), date: z.iso.date('Enter a date.') })
  .strict();

function Example({ submit }: { submit: (values: z.output<typeof schema>) => Promise<unknown> }) {
  const form = useZodForm(schema, { password: '', date: '' });
  return (
    <Form
      form={form}
      submitLabel="Send"
      onSubmit={submit}
      secondaryAction={
        <Button
          onClick={() => {
            form.reset();
          }}
        >
          Clear
        </Button>
      }
    >
      <FormField form={form} name="password" label="Password">
        {(field) => <PasswordInput {...field} />}
      </FormField>
      <FormField form={form} name="date" label="Date">
        {(field) => <DateInput {...field} />}
      </FormField>
    </Form>
  );
}

test('RHF keeps validation, error focus, string payload and reset for both fields', async () => {
  const enteredValue = 'example-value';
  const submit = vi.fn(() => Promise.resolve());
  render(
    <ErrorTextsProvider texts={{}}>
      <Example submit={submit} />
    </ErrorTextsProvider>,
  );
  const password = screen.getByLabelText('Password');
  const date = screen.getByLabelText('Date');
  fireEvent.click(screen.getByRole('button', { name: 'Send' }));
  await screen.findByText('Enter a password.');
  await waitFor(() => {
    expect(document.activeElement).toBe(password);
  });
  expect(password.getAttribute('aria-invalid')).toBe('true');
  expect(date.getAttribute('aria-invalid')).toBe('true');
  fireEvent.change(password, { target: { value: enteredValue } });
  fireEvent.blur(password);
  fireEvent.change(date, { target: { value: '2026-10-20' } });
  fireEvent.blur(date);
  fireEvent.click(screen.getByRole('button', { name: uiTexts.visibilityToggle }));
  expect(submit).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Send' }));
  await waitFor(() => {
    expect(submit).toHaveBeenCalledWith({ password: enteredValue, date: '2026-10-20' });
  });
  fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
  await waitFor(() => {
    expect(password.getAttribute('aria-invalid')).toBe('false');
  });
  expect(new FormData(password.closest('form') ?? undefined).get('password')).toBe('');
  expect(new FormData(date.closest('form') ?? undefined).get('date')).toBe('');
});

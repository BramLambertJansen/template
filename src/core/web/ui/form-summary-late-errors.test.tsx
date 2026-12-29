import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useEffect } from 'react';
import type { UseFormReturn } from 'react-hook-form';
import { afterEach, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { Form, FormField, useZodForm } from './form.tsx';
import { Input } from './input.tsx';

const schema = z.object({ name: z.string().min(1, 'Fill in a name.') }).strict();
type Values = z.output<typeof schema>;
type State = UseFormReturn<Values, unknown, Values>;
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function Example({ ready }: { readonly ready: (form: State) => void }) {
  const form = useZodForm(schema, { name: 'Ada' });
  useEffect(() => {
    ready(form);
  }, [form, ready]);
  return (
    <Form
      form={form}
      onSubmit={() => Promise.resolve()}
      submitLabel="Save"
      errorSummary={{ title: 'Check the input', fields: [{ name: 'name', label: 'Name' }] }}
    >
      <FormField form={form} name="name" label="Name">
        {(field) => <Input {...field} />}
      </FormField>
    </Form>
  );
}

test.each([
  { criterion: 'latere-serverveldfouten/AC-1', type: 'server', shouldFocusSummary: true },
  { criterion: 'latere-serverveldfouten/AC-2', type: 'manual', shouldFocusSummary: false },
])('$criterion: later field error after valid client validation: $type', async ({ type, shouldFocusSummary }) => {
  vi.useFakeTimers();
  let form: State | undefined;
  render(
    <Example
      ready={(value) => {
        form = value;
      }}
    />,
  );
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await Promise.resolve();
  });
  expect(screen.queryByRole('heading', { name: 'Check the input' })).toBeNull();
  const input = screen.getByLabelText('Name');
  input.focus();
  act(() => {
    if (form === undefined) throw new Error('Form is missing');
    form.setError('name', { type, message: 'Name is not available' });
  });
  await act(async () => {
    await vi.runOnlyPendingTimersAsync();
  });
  const summary = screen.getByRole('heading', { name: 'Check the input' }).parentElement;
  expect(document.activeElement).toBe(shouldFocusSummary ? summary : input);
});

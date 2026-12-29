import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { ApiError } from '../lib/api-client.ts';
import { Form, FormField, useZodForm } from './form.tsx';
import { Input } from './input.tsx';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});
const schema = z.object({ name: z.string().min(1, 'Fill in a name.') }).strict();

function Example() {
  const form = useZodForm(schema, { name: '' });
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

test('the deferred RHF error focus ends on the overview, also when timers run only after React effects', async () => {
  vi.useFakeTimers();
  render(<Example />);
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await Promise.resolve();
  });
  const summary = screen.getByRole('heading', { name: 'Check the input' }).parentElement;
  await act(async () => {
    await vi.runOnlyPendingTimersAsync();
  });
  expect(document.activeElement).toBe(summary);
});

function ServerErrorExample() {
  const form = useZodForm(schema, { name: 'Ada' });
  return (
    <Form
      form={form}
      onSubmit={() => Promise.reject(new ApiError('VALIDATION', 400))}
      submitLabel="Save"
      fieldForCode={{ VALIDATION: 'name' }}
      errorSummary={{ title: 'Check the input', fields: [{ name: 'name', label: 'Name' }] }}
    >
      <FormField form={form} name="name" label="Name">
        {(field) => <Input {...field} />}
      </FormField>
    </Form>
  );
}

test('a server field error after a valid submission focuses the overview', async () => {
  vi.useFakeTimers();
  render(<ServerErrorExample />);
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await Promise.resolve();
  });
  await act(async () => {
    await vi.runOnlyPendingTimersAsync();
  });
  const summary = screen.getByRole('heading', { name: 'Check the input' }).parentElement;
  expect(document.activeElement).toBe(summary);
});

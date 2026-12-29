import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { Form, FormField, useZodForm } from './form.tsx';
import { FormChanges } from './form-changes.tsx';
import { FormCheckboxField } from './form-checkbox-field.tsx';
import { Input } from './input.tsx';
import { Button } from './button.tsx';

afterEach(cleanup);
const schema = z
  .object({
    contact: z.object({ name: z.string().min(1, 'Fill in a name.') }),
    accepted: z.boolean().refine((value) => value, 'Confirm the choice.'),
  })
  .strict();
const saved = { contact: { name: 'Anna' }, accepted: true };

function Example({ save }: { save: (values: z.output<typeof schema>) => Promise<unknown> }) {
  const form = useZodForm(schema, saved);
  return (
    <Form
      form={form}
      submitLabel="Save"
      onSubmit={save}
      errorSummary={{
        title: 'Check input',
        fields: [
          { name: 'contact.name', label: 'Name' },
          { name: 'accepted', label: 'Choice' },
        ],
      }}
    >
      <FormField form={form} name="contact.name" label="Name">
        {(field) => <Input {...field} />}
      </FormField>
      <FormCheckboxField form={form} name="accepted" label="Choice" />
      <FormChanges form={form} message="Unsaved changes" discardLabel="Clear" focusOnDiscard="contact.name" />
      <Button
        onClick={() => {
          form.reset(form.getValues());
        }}
      >
        Als opgeslagen markeren
      </Button>
    </Form>
  );
}

test('the summary appears only after submitting, focuses the overview and navigates to nested fields and the checkbox', async () => {
  const save = vi.fn(() => Promise.resolve());
  render(<Example save={save} />);
  const name = screen.getByLabelText('Name');
  fireEvent.change(name, { target: { value: '' } });
  fireEvent.blur(name);
  await screen.findByText('Fill in a name.');
  expect(screen.queryByText('Check input')).toBeNull();
  fireEvent.click(screen.getByLabelText('Choice'));
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  const heading = await screen.findByRole('heading', { name: 'Check input' });
  await waitFor(() => {
    expect(document.activeElement).toBe(heading.parentElement);
  });
  // The error focus that RHF defers must not leave the summary again either.
  await act(
    () =>
      new Promise<void>((resolve) => {
        setTimeout(resolve, 10);
      }),
  );
  expect(document.activeElement).toBe(heading.parentElement);
  fireEvent.click(screen.getByRole('button', { name: 'Choice: Confirm the choice.' }));
  await waitFor(() => {
    expect(document.activeElement).toBe(screen.getByLabelText('Choice'));
  });
  fireEvent.click(screen.getByRole('button', { name: 'Name: Fill in a name.' }));
  await waitFor(() => {
    expect(document.activeElement).toBe(name);
  });
  fireEvent.change(name, { target: { value: 'Bert' } });
  await waitFor(() => {
    expect(screen.queryByRole('button', { name: 'Name: Fill in a name.' })).toBeNull();
  });
  expect(document.activeElement).toBe(name);
  expect(save).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
  await waitFor(() => {
    expect(screen.queryByText('Check input')).toBeNull();
  });
});

test('dirty and reset follow saved values; while saving, clearing cannot remove input', async () => {
  let finish: () => void = () => undefined;
  render(
    <Example
      save={() =>
        new Promise<void>((resolve) => {
          finish = resolve;
        })
      }
    />,
  );
  expect(screen.queryByRole('button', { name: 'Clear' })).toBeNull();
  const name = screen.getByLabelText('Name');
  fireEvent.change(name, { target: { value: 'Bert' } });
  await screen.findByText('Unsaved changes');
  fireEvent.click(screen.getByRole('button', { name: 'Mark as saved' }));
  await waitFor(() => {
    expect(screen.queryByRole('button', { name: 'Clear' })).toBeNull();
  });
  fireEvent.change(name, { target: { value: 'Carla' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  const discard = screen.getByRole('button', { name: 'Clear' });
  await waitFor(() => {
    expect(discard.hasAttribute('disabled')).toBe(true);
  });
  fireEvent.click(discard);
  expect(screen.getByDisplayValue('Carla')).toBe(name);
  act(() => {
    finish();
  });
  await waitFor(() => {
    expect(discard.hasAttribute('disabled')).toBe(false);
  });
  fireEvent.click(discard);
  expect(screen.getByDisplayValue('Bert')).toBe(name);
  expect(screen.queryByText('Unsaved changes')).toBeNull();
  await waitFor(() => {
    expect(document.activeElement).toBe(name);
  });
});

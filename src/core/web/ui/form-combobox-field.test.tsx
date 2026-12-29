import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { afterEach, expect, expectTypeOf, test } from 'vitest';
import { z } from 'zod';
import { ApiError } from '../lib/api-client.ts';
import { useZodForm } from './form.tsx';
import { Button } from './button.tsx';
import { ErrorTextsProvider } from './error-texts.tsx';
import { Form } from './form.tsx';
import { FormComboboxField } from './form-combobox-field.tsx';

const schema = z.object({ role: z.string().min(1, 'Choose a role.'), enabled: z.boolean() });
type Values = z.infer<typeof schema>;
afterEach(cleanup);

const options = [
  { value: 'user', label: 'User' },
  { value: 'admin', label: 'Administrator' },
];

function Example({ submit, initial = '' }: { submit: (values: Values) => Promise<unknown>; initial?: string }) {
  const form = useZodForm(schema, { role: initial, enabled: false });
  return (
    <Form
      form={form}
      onSubmit={submit}
      submitLabel="Send"
      fieldForCode={{ VALIDATION: 'role' }}
      secondaryAction={
        <Button
          onClick={() => {
            form.reset();
          }}
        >
          Reset
        </Button>
      }
    >
      <FormComboboxField form={form} name="role" label="Role" options={options} description="Choose carefully." />
    </Form>
  );
}

function show(props: ComponentProps<typeof Example>) {
  render(
    <ErrorTextsProvider texts={{ VALIDATION: 'Invalid.' }}>
      <Example {...props} />
    </ErrorTextsProvider>,
  );
}

// ui-collections/AC-5
test('AC-5: touched links error and help; a validation error focuses the native combobox', async () => {
  show({ submit: () => Promise.resolve() });
  const input = screen.getByRole('combobox', { name: 'Role' });
  fireEvent.blur(input);
  const error = await screen.findByText('Choose a role.');
  expect(input.getAttribute('aria-invalid')).toBe('true');
  expect(input.getAttribute('aria-describedby')?.split(' ')).toStrictEqual([
    screen.getByText('Choose carefully.').id,
    error.id,
  ]);
  fireEvent.click(screen.getByRole('button', { name: 'Send' }));
  await waitFor(() => {
    expect(document.activeElement).toBe(input);
  });
});

// ui-collections/AC-5
test('AC-5: the choice becomes a string payload and a server field error keeps choice and focus', async () => {
  const sent: Values[] = [];
  show({
    submit: (values) => {
      sent.push(values);
      return Promise.reject(new ApiError('VALIDATION', 400));
    },
  });
  const input = screen.getByRole('combobox');
  fireEvent.focus(input);
  fireEvent.click(screen.getByRole('option', { name: 'Administrator' }));
  fireEvent.click(screen.getByRole('button', { name: 'Send' }));
  const error = await screen.findByText('Invalid.');
  expect(sent).toStrictEqual([{ role: 'admin', enabled: false }]);
  expect(screen.getByDisplayValue('Administrator')).toBe(input);
  expect(input.getAttribute('aria-describedby')?.split(' ')).toContain(error.id);
  await waitFor(() => {
    expect(document.activeElement).toBe(input);
  });
});

// ui-collections/AC-5
test('AC-5: reset restores the label and discards the search also when the chosen value did not change', () => {
  show({ initial: 'user', submit: () => Promise.resolve() });
  const input = screen.getByRole('combobox');
  fireEvent.focus(input);
  fireEvent.change(input, { target: { value: 'beheer' } });
  fireEvent.click(screen.getByRole('button', { name: 'Reset' }));
  expect(screen.getByDisplayValue('User')).toBe(input);
  fireEvent.focus(input);
  fireEvent.click(screen.getByRole('option', { name: 'Administrator' }));
  fireEvent.click(screen.getByRole('button', { name: 'Reset' }));
  expect(screen.getByDisplayValue('User')).toBe(input);
});

// ui-collections/AC-5
test('AC-5: the adapter accepts only string fields', () => {
  type Names = ComponentProps<typeof FormComboboxField<Values, Values>>['name'];
  expectTypeOf<Names>().toEqualTypeOf<'role'>();
});

function MissingDefault() {
  const form = useZodForm(schema, { enabled: false });
  return <FormComboboxField form={form} name="role" label="Role" options={options} />;
}

// ui-collections/AC-5
test('AC-5: a missing string default fails explicitly', () => {
  expect(() => render(<MissingDefault />)).toThrow(/string default value/);
});

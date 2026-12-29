import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { afterEach, expect, expectTypeOf, test } from 'vitest';
import { z } from 'zod';
import { ApiError } from '../lib/api-client.ts';
import { Button } from './button.tsx';
import { Checkbox } from './checkbox.tsx';
import { ErrorTextsProvider } from './error-texts.tsx';
import { FormCheckboxField } from './form-checkbox-field.tsx';
import { FormRadioGroupField } from './form-radio-group-field.tsx';
import { Form, FormField, useZodForm } from './form.tsx';
import { Input } from './input.tsx';
import { Select } from './select.tsx';
import { Textarea } from './textarea.tsx';

afterEach(cleanup);
const schema = z
  .object({ name: z.string().min(1, 'Fill in a name.'), notifications: z.boolean(), role: z.enum(['user', 'admin']) })
  .strict();
type Values = z.output<typeof schema>;
const options = [
  { value: 'user', label: 'User' },
  { value: 'admin', label: 'Administrator' },
];

function Example({ submit, target = 'name' }: { submit: (values: Values) => Promise<unknown>; target?: keyof Values }) {
  const form = useZodForm(schema, { name: '', notifications: false, role: 'user' });
  return (
    <Form
      form={form}
      onSubmit={submit}
      submitLabel="Send"
      fieldForCode={{ VALIDATION: target }}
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
      <FormField form={form} name="name" label="Name" description="Explanation">
        {(field) => <Textarea {...field} />}
      </FormField>
      <FormCheckboxField form={form} name="notifications" label="Notifications" description="Boolean" />
      <FormRadioGroupField form={form} name="role" label="Role" options={options} description="Choice" />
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

// ui-kit-basics/AC-2, ui-kit-basics/AC-3, ui-kit-basics/AC-4
test('AC-2/3/4: text, boolean and radio keep their value in payload and reset', async () => {
  const sent: Values[] = [];
  show({
    submit: (values) => {
      sent.push(values);
      return Promise.resolve();
    },
  });
  fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Ada\nLovelace' } });
  fireEvent.click(screen.getByText('Notifications'));
  fireEvent.click(screen.getByLabelText('Administrator'));
  fireEvent.click(screen.getByRole('button', { name: 'Send' }));
  await waitFor(() => {
    expect(sent).toStrictEqual([{ name: 'Ada\nLovelace', notifications: true, role: 'admin' }]);
  });
  fireEvent.click(screen.getByRole('button', { name: 'Reset' }));
  expect(screen.getByLabelText('Name').getAttribute('aria-invalid')).toBe('false');
  expect(screen.getByLabelText('Name').textContent).toBe('');
  expect(screen.getByRole('checkbox', { checked: false })).toBeDefined();
  expect(screen.getByRole('radio', { name: 'User', checked: true })).toBeDefined();
  expect(screen.getAllByRole('radio', { checked: true })).toHaveLength(1);
});

// ui-kit-basics/AC-2
test('AC-2: touched validation links help and error to the textarea', async () => {
  show({ submit: () => Promise.resolve() });
  const input = screen.getByLabelText('Name');
  fireEvent.blur(input);
  const error = await screen.findByText('Fill in a name.');
  expect(input.getAttribute('aria-invalid')).toBe('true');
  expect(input.getAttribute('aria-describedby')?.split(' ')).toStrictEqual([
    screen.getByText('Explanation').id,
    error.id,
  ]);
});

// ui-kit-basics/AC-2, ui-kit-basics/AC-3
test.each<keyof Values>(['name', 'notifications', 'role'])(
  'a server error focuses %s and stays linked after recovery',
  async (target) => {
    show({ target, submit: () => Promise.reject(new ApiError('VALIDATION', 400)) });
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Ada' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    const error = await screen.findByText('Invalid.');
    const anchor = screen.getByLabelText(
      target === 'name' ? 'Name' : target === 'notifications' ? 'Notifications' : 'User',
    );
    await waitFor(() => {
      expect(document.activeElement).toBe(anchor);
    });
    expect(anchor.getAttribute('aria-describedby')?.split(' ')).toContain(error.id);
    expect(anchor.getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByRole('button', { name: 'Send' }).hasAttribute('disabled')).toBe(false);
  },
);

// ui-kit-basics/AC-3
test('AC-3: a native disabled checkbox keeps its value', () => {
  render(<Checkbox label="Notifications" disabled defaultChecked />);
  const checkbox = screen.getByRole('checkbox', { checked: true });
  expect(checkbox.hasAttribute('disabled')).toBe(true);
  fireEvent.click(screen.getByText('Notifications'));
  expect(screen.getByRole('checkbox', { checked: true })).toBe(checkbox);
});

// ui-kit-basics/AC-5
test('AC-5: names follow the real field type, including an enum string', () => {
  type StringNames = ComponentProps<typeof FormField<Values, Values>>['name'];
  type BooleanNames = ComponentProps<typeof FormCheckboxField<Values, Values>>['name'];
  type RadioNames = ComponentProps<typeof FormRadioGroupField<Values, Values>>['name'];
  expectTypeOf<StringNames>().toEqualTypeOf<'name' | 'role'>();
  expectTypeOf<BooleanNames>().toEqualTypeOf<'notifications'>();
  expectTypeOf<RadioNames>().toEqualTypeOf<'name' | 'role'>();
});

const requiredSchema = z.object({
  notifications: z.boolean().refine(Boolean, 'Choose notifications.'),
  role: z.string().refine((role) => role === 'user' || role === 'admin', 'Choose a role.'),
});

function RequiredExample({ submit }: { submit: () => Promise<unknown> }) {
  const form = useZodForm(requiredSchema, { notifications: false, role: '' });
  return (
    <Form form={form} onSubmit={submit} submitLabel="Send">
      <FormCheckboxField form={form} name="notifications" label="Notifications" />
      <FormRadioGroupField form={form} name="role" label="Role" options={options} />
    </Form>
  );
}

// ui-kit-basics/AC-3, ui-kit-basics/AC-4
test('AC-3/4: schema errors block submit; radio does not implicitly choose a first option', async () => {
  let calls = 0;
  render(
    <ErrorTextsProvider texts={{}}>
      <RequiredExample
        submit={() => {
          calls += 1;
          return Promise.resolve();
        }}
      />
    </ErrorTextsProvider>,
  );
  expect(screen.queryByRole('radio', { checked: true })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Send' }));
  const error = await screen.findByText('Choose a role.');
  expect(await screen.findByText('Choose notifications.')).toBeDefined();
  expect(calls).toBe(0);
  expect(screen.getByRole('radio', { name: 'User' }).getAttribute('aria-describedby')).toBe(error.id);
  fireEvent.click(screen.getByRole('checkbox'));
  fireEvent.click(screen.getByRole('radio', { name: 'User' }));
  fireEvent.click(screen.getByRole('button', { name: 'Send' }));
  await waitFor(() => {
    expect(calls).toBe(1);
  });
});

function MissingDefault() {
  const form = useZodForm(schema, { notifications: false, role: 'user' });
  return (
    <FormField form={form} name="name" label="Name">
      {(field) => <Textarea {...field} />}
    </FormField>
  );
}

// ui-kit-basics/AC-5
test('AC-5: a missing string default causes an assertion instead of a silent empty value', () => {
  expect(() => render(<MissingDefault />)).toThrow('FormField requires a string default value');
});

function Legacy({ submit }: { submit: (values: Values) => Promise<unknown> }) {
  const form = useZodForm(schema, { name: 'Ada', role: 'user', notifications: false });
  return (
    <Form
      form={form}
      onSubmit={submit}
      submitLabel="Send"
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
      <FormField form={form} name="name" label="Name">
        {(field) => <Input {...field} />}
      </FormField>
      <FormField form={form} name="role" label="Role">
        {(field) => <Select {...field} options={options} />}
      </FormField>
    </Form>
  );
}

// ui-kit-basics/AC-1
test('AC-1: the existing Input/Select binding keeps supporting submit and reset', async () => {
  const sent: Values[] = [];
  render(
    <ErrorTextsProvider texts={{}}>
      <Legacy
        submit={(values) => {
          sent.push(values);
          return Promise.resolve();
        }}
      />
    </ErrorTextsProvider>,
  );
  fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Grace' } });
  fireEvent.change(screen.getByLabelText('Role'), { target: { value: 'admin' } });
  fireEvent.click(screen.getByRole('button', { name: 'Send' }));
  await waitFor(() => {
    expect(sent).toStrictEqual([{ name: 'Grace', role: 'admin', notifications: false }]);
  });
  fireEvent.click(screen.getByRole('button', { name: 'Reset' }));
  expect(screen.getByDisplayValue('Ada')).toBeDefined();
  expect(screen.getByDisplayValue('User')).toBeDefined();
});

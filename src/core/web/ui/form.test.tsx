import { accountTexts } from '../copy/account.ts';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, test } from 'vitest';
import { z } from 'zod';
import { ApiError } from '../lib/api-client.ts';
import { ErrorTextsProvider } from './error-texts.tsx';
import { Form, FormField, useZodForm } from './form.tsx';
import { Input } from './input.tsx';

afterEach(cleanup);

const schema = z.object({ email: z.email('This address is not valid.') }).strict();

function Invite({ onSubmit }: { onSubmit: (values: z.output<typeof schema>) => Promise<unknown> }) {
  const form = useZodForm(schema, { email: '' });
  return (
    <Form
      form={form}
      onSubmit={onSubmit}
      submitLabel={accountTexts.inviteDialog.submit}
      fieldForCode={{ ALREADY_EXISTS: 'email' }}
    >
      <FormField form={form} name="email" label="Address" description="The address gets an invitation.">
        {(field) => <Input {...field} />}
      </FormField>
    </Form>
  );
}

function show(onSubmit: (values: { email: string }) => Promise<unknown>) {
  render(
    <ErrorTextsProvider
      texts={{ ALREADY_EXISTS: accountTexts.inviteDialog.exists, INTERNAL_ERROR: 'Something went wrong.' }}
    >
      <Invite onSubmit={onSubmit} />
    </ErrorTextsProvider>,
  );
  return { input: screen.getByLabelText('Address'), button: screen.getByRole('button') };
}

test('pressing the secondary action keeps the focus in the field, only for the main mouse button', () => {
  function WithCancel() {
    const form = useZodForm(schema, { email: '' });
    return (
      <Form
        form={form}
        onSubmit={() => Promise.resolve()}
        submitLabel="Save"
        secondaryAction={<button type="button">Cancel</button>}
      >
        <input aria-label="Name" />
      </Form>
    );
  }
  render(<WithCancel />);
  const cancel = screen.getByRole('button', { name: 'Cancel' });
  // fireEvent answers false when the default action, here the focus change, was prevented. Nothing has the focus yet.
  expect(fireEvent.pointerDown(cancel, { button: 0 })).toBe(true);
  screen.getByLabelText('Name').focus();
  expect(fireEvent.pointerDown(cancel, { button: 0 })).toBe(false);
  expect(fireEvent.pointerDown(cancel, { button: 2 })).toBe(true);
  expect(fireEvent.pointerDown(screen.getByRole('button', { name: 'Save' }), { button: 0 })).toBe(true);
});

describe('Form and FormField', () => {
  test('label above the field; error only after leaving, linked through aria-describedby', async () => {
    const { input } = show(() => Promise.resolve());

    fireEvent.change(input, { target: { value: 'not-an-address' } });
    expect(screen.queryByText('This address is not valid.')).toBeNull();
    fireEvent.blur(input);

    const error = await screen.findByText('This address is not valid.');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(input.getAttribute('aria-describedby')?.split(' ')).toContain(error.id);
  });

  test('submit button off while sending; the schema supplies the values', async () => {
    let finish: () => void = () => undefined;
    const sent: unknown[] = [];
    const { input, button } = show(async (values) => {
      sent.push(values);
      await new Promise<void>((resolve) => {
        finish = resolve;
      });
    });

    fireEvent.change(input, { target: { value: 'anna@example.test' } });
    fireEvent.click(button);
    await waitFor(() => {
      expect(button.hasAttribute('disabled')).toBe(true);
    });
    act(() => {
      finish();
    });
    await waitFor(() => {
      expect(button.hasAttribute('disabled')).toBe(false);
    });
    expect(sent).toStrictEqual([{ email: 'anna@example.test' }]);
  });

  test('a server error that belongs to a field is shown under that field', async () => {
    const { input, button } = show(() => Promise.reject(new ApiError('ALREADY_EXISTS', 409)));

    fireEvent.change(input, { target: { value: 'anna@example.test' } });
    fireEvent.click(button);

    expect(await screen.findByText(accountTexts.inviteDialog.exists)).toBeDefined();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  test('another server error goes above the form and gets the focus', async () => {
    const { input, button } = show(() => Promise.reject(new ApiError('INTERNAL_ERROR', 500)));

    fireEvent.change(input, { target: { value: 'anna@example.test' } });
    fireEvent.click(button);

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe('Something went wrong.');
    await waitFor(() => {
      expect(document.activeElement).toBe(alert);
    });
  });
});

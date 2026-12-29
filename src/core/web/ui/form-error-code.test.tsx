import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { ApiError } from '../lib/api-client.ts';
import { coreErrorTexts } from '../copy/errors.ts';
import { Form, FormField, useZodForm } from './form.tsx';
import { Input } from './input.tsx';

afterEach(cleanup);

const schema = z.object({ name: z.string() }).strict();

function Example({ code, fieldError }: { readonly code: string; readonly fieldError: () => void }) {
  const form = useZodForm(schema, { name: 'Ada' });
  // Observe a wrong field choice without letting RHF's internal path parser crash.
  const observedForm = { ...form, setError: fieldError };
  return (
    <Form
      form={observedForm}
      onSubmit={() => Promise.reject(new ApiError(code, 400))}
      submitLabel="Save"
      fieldForCode={{ VALIDATION: 'name' }}
    >
      <FormField form={form} name="name" label="Name">
        {(field) => <Input {...field} />}
      </FormField>
    </Form>
  );
}

test.each(['constructor', 'toString', '__proto__', 'onbekend'])(
  'unregistered error code %s becomes a form notice',
  async (code) => {
    const fieldError = vi.fn();
    render(<Example code={code} fieldError={fieldError} />);
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe(coreErrorTexts.INTERNAL_ERROR);
    expect(fieldError).not.toHaveBeenCalled();
    await waitFor(() => {
      expect(document.activeElement).toBe(alert);
    });
  },
);

test('a registered error code still goes to the right field', async () => {
  const fieldError = vi.fn();
  render(<Example code="VALIDATION" fieldError={fieldError} />);
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));

  await waitFor(() => {
    expect(fieldError).toHaveBeenCalledWith(
      'name',
      { type: 'server', message: coreErrorTexts.VALIDATION },
      { shouldFocus: true },
    );
  });
  expect(screen.queryByRole('alert')).toBeNull();
});

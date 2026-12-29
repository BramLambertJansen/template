import { uiTexts } from '../copy/ui.ts';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, test } from 'vitest';
import { z } from 'zod';
import { ApiError } from '../lib/api-client.ts';
import { ErrorTextsProvider } from './error-texts.tsx';
import { Form, FormField, useZodForm } from './form.tsx';
import { Input } from './input.tsx';

afterEach(cleanup);

const id = '3f6c2a9e-1b4d-4c8e-9a7f-2d5e8b1c0a64';
const other = 'b7e1d2c3-4a5f-4b6c-8d7e-9f0a1b2c3d4e';
const schema = z.object({ name: z.string() }).strict();

function Example({ submit }: { readonly submit: () => Promise<unknown> }) {
  const form = useZodForm(schema, { name: 'Ada' });
  return (
    <Form form={form} onSubmit={submit} submitLabel="Save" fieldForCode={{ ALREADY_EXISTS: 'name' }}>
      <FormField form={form} name="name" label="Name">
        {(field) => <Input {...field} />}
      </FormField>
    </Form>
  );
}

function show(submit: () => Promise<unknown>) {
  render(
    <ErrorTextsProvider texts={{ INTERNAL_ERROR: 'Something went wrong.', ALREADY_EXISTS: 'Already exists.' }}>
      <Example submit={submit} />
    </ErrorTextsProvider>,
  );
}

function reference(value: string) {
  return screen.queryByText(
    (_, element) => element?.tagName === 'P' && element.textContent === `${uiTexts.errorReference} ${value}`,
  );
}

// The next focusable button or field after `from` in document order (what Tab does).
function nextFocusable(from: Element): Element | undefined {
  const focusable = [...document.querySelectorAll('button:not([disabled]), input:not([disabled])')];
  return focusable.find((element) => (from.compareDocumentPosition(element) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0);
}

describe('Form: error reference', () => {
  test('foutreferentie/AC-12: the notice gets focus, the reference comes after it and Tab goes to the copy button', async () => {
    show(() => Promise.reject(new ApiError('INTERNAL_ERROR', 500, id)));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    const alert = await screen.findByText('Something went wrong.');
    await waitFor(() => {
      expect(document.activeElement).toBe(alert);
    });
    const text = reference(id);
    expect(text).not.toBeNull();
    expect(alert.contains(text)).toBe(false);
    expect(alert.nextElementSibling?.contains(text)).toBe(true);
    expect(nextFocusable(alert)).toBe(screen.getByRole('button', { name: uiTexts.copyErrorReference }));
  });

  test('foutreferentie/AC-13: an error that goes to a field shows no reference anywhere', async () => {
    show(() => Promise.reject(new ApiError('ALREADY_EXISTS', 500, id)));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await screen.findByText('Already exists.');
    expect(document.body.textContent).not.toContain(uiTexts.errorReference.replace(/:$/, ''));
    expect(screen.queryByRole('button', { name: uiTexts.copyErrorReference })).toBeNull();
  });

  test('foutreferentie/AC-14: submitting again with success clears notice and reference', async () => {
    let calls = 0;
    show(() => {
      calls += 1;
      return calls === 1 ? Promise.reject(new ApiError('INTERNAL_ERROR', 500, id)) : Promise.resolve();
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await screen.findByText('Something went wrong.');

    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => {
      expect(screen.queryByText('Something went wrong.')).toBeNull();
    });
    expect(reference(id)).toBeNull();
    expect(screen.queryByRole('button', { name: uiTexts.copyErrorReference })).toBeNull();
  });

  test('foutreferentie/AC-14: failing again with another id shows only the new id', async () => {
    let calls = 0;
    show(() => {
      calls += 1;
      return Promise.reject(new ApiError('INTERNAL_ERROR', 500, calls === 1 ? id : other));
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => {
      expect(reference(id)).not.toBeNull();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => {
      expect(reference(other)).not.toBeNull();
    });
    expect(reference(id)).toBeNull();
    expect(screen.getAllByRole('button', { name: uiTexts.copyErrorReference })).toHaveLength(1);
  });
});

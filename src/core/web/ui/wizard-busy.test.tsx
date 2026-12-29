import { uiTexts } from '../copy/ui.ts';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { FormField, useZodForm } from './form.tsx';
import { Input } from './input.tsx';
import { Wizard, wizardStep } from './wizard.tsx';

afterEach(cleanup);

const note = z.object({ note: z.string().min(1, 'Enter a note.') }).strict();

function Single({ onSubmit }: { readonly onSubmit: () => Promise<unknown> }) {
  const form = useZodForm(note, { note: '' });
  const steps = [
    wizardStep({
      id: 'controleren',
      title: 'Check',
      form,
      content: (
        <FormField form={form} name="note" label="Note">
          {(field) => <Input {...field} />}
        </FormField>
      ),
    }),
  ];
  return <Wizard label="Progress" steps={steps} onSubmit={onSubmit} />;
}

async function flushMicrotasks() {
  await act(async () => {
    for (let tick = 0; tick < 20; tick += 1) await Promise.resolve();
  });
}

// The submit button is disabled during "Bezig…", but a submit of the form itself (Enter in a field, or a script) gets
// past it; even then onSubmit must not run again.
test('stappenformulier/AC-6 submitting the form again during Working… does not call onSubmit another time', async () => {
  let finish: (value: unknown) => void = () => undefined;
  const onSubmit = vi.fn(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  render(<Single onSubmit={onSubmit} />);
  const field = screen.getByRole('textbox', { name: 'Note' });
  fireEvent.change(field, { target: { value: 'Correct' } });
  const form = field.closest('form') ?? field;
  fireEvent.submit(form);
  await screen.findByRole('button', { name: uiTexts.busy });
  fireEvent.submit(form);
  fireEvent.submit(form);
  await flushMicrotasks();
  expect(onSubmit).toHaveBeenCalledTimes(1);
  await act(async () => {
    finish(undefined);
    await Promise.resolve();
  });
  await screen.findByRole('button', { name: uiTexts.wizardSubmit });
  fireEvent.submit(form);
  await flushMicrotasks();
  expect(onSubmit).toHaveBeenCalledTimes(2);
});

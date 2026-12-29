import { uiTexts } from '../copy/ui.ts';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { coreErrorTexts } from '../copy/errors.ts';
import { ApiError } from '../lib/api-client.ts';
import { FormField, useZodForm } from './form.tsx';
import { Input } from './input.tsx';
import { Wizard, wizardStep, type WizardStep } from './wizard.tsx';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const personal = z.object({ name: z.string().min(1, 'Fill in a name.') }).strict();
const address = z.object({ city: z.string().min(2, 'Enter a place.') }).strict();
const review = z.object({ note: z.string().min(1, 'Enter a note.') }).strict();

interface HarnessProps {
  readonly onSubmit?: () => Promise<unknown>;
  readonly count?: number;
  readonly summaries?: boolean;
  readonly submitLabel?: string;
  readonly label?: string;
  readonly codeToField?: boolean;
}

function summary<Name extends string>(name: Name, label: string) {
  return { title: 'Check the input', fields: [{ name, label }] };
}

function Harness(props: HarnessProps) {
  const { onSubmit = () => Promise.resolve(), count = 3, summaries = true, label = 'Progress' } = props;
  const first = useZodForm(personal, { name: '' });
  const second = useZodForm(address, { city: '' });
  const third = useZodForm(review, { note: '' });
  const steps: WizardStep[] = [
    wizardStep({
      id: 'gegevens',
      title: 'Gegevens',
      form: first,
      errorSummary: summaries ? summary('name', 'Name') : undefined,
      content: (
        <FormField form={first} name="name" label="Name">
          {(field) => <Input {...field} />}
        </FormField>
      ),
    }),
    wizardStep({
      id: 'adres',
      title: 'Address',
      form: second,
      errorSummary: summaries ? summary('city', 'City') : undefined,
      content: (
        <FormField form={second} name="city" label="City">
          {(field) => <Input {...field} />}
        </FormField>
      ),
    }),
    wizardStep({
      id: 'controleren',
      title: 'Check',
      form: third,
      errorSummary: summaries ? summary('note', 'Note') : undefined,
      fieldForCode: props.codeToField === true ? { VALIDATION: 'note' } : undefined,
      content: (
        <FormField form={third} name="note" label="Note">
          {(field) => <Input {...field} />}
        </FormField>
      ),
    }),
  ];
  return (
    <>
      <p>Attempts step 2: {second.formState.submitCount}</p>
      <Wizard
        label={label}
        steps={steps.slice(0, count)}
        onSubmit={onSubmit}
        {...(props.submitLabel === undefined ? {} : { submitLabel: props.submitLabel })}
      />
    </>
  );
}

function heading(name: string) {
  return screen.getByRole('heading', { name });
}

async function fillAndNext(fieldLabel: string, value: string, scope: Pick<typeof screen, 'getByRole'> = screen) {
  fireEvent.change(scope.getByRole('textbox', { name: fieldLabel }), { target: { value } });
  fireEvent.click(scope.getByRole('button', { name: uiTexts.wizardNext }));
  await act(async () => {
    await Promise.resolve();
  });
}

async function toLastStep() {
  await fillAndNext('Name', 'Anna de Vries');
  await screen.findByRole('heading', { name: uiTexts.wizardStepHeading(2, 3, 'Address') });
  await fillAndNext('City', 'Voorbeeldstad');
  return screen.findByRole('heading', { name: uiTexts.wizardStepHeading(3, 3, 'Check') });
}

async function flushMicrotasks() {
  await act(async () => {
    for (let tick = 0; tick < 20; tick += 1) await Promise.resolve();
  });
}

test('stappenformulier/AC-1 first render: heading, named list, aria-current only on step 1, no focus stealing', () => {
  render(<Harness />);
  expect(heading(uiTexts.wizardStepHeading(1, 3, 'Gegevens')).tagName).toBe('H2');
  const list = screen.getByRole('list', { name: 'Progress' });
  expect(list.tagName).toBe('OL');
  const items = within(list).getAllByRole('listitem');
  expect(items.map((item) => item.textContent)).toStrictEqual(['1Gegevens', '2Address', '3Check']);
  expect(items.map((item) => item.getAttribute('aria-current'))).toStrictEqual(['step', null, null]);
  expect(document.activeElement).toBe(document.body);
});

test('stappenformulier/AC-2 an invalid step stays active and focuses the error summary (click and Enter)', async () => {
  render(<Harness />);
  fireEvent.click(screen.getByRole('button', { name: uiTexts.wizardNext }));
  const title = await screen.findByRole('heading', { name: 'Check the input' });
  await waitFor(() => {
    expect(document.activeElement).toBe(title.parentElement);
  });
  expect(screen.getAllByText('Fill in a name.').length).toBeGreaterThan(0);
  expect(heading(uiTexts.wizardStepHeading(1, 3, 'Gegevens'))).toBeTruthy();
  const name = screen.getByRole('textbox', { name: 'Name' });
  name.focus();
  fireEvent.submit(name.closest('form') ?? name);
  await waitFor(() => {
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Check the input' }).parentElement);
  });
  expect(heading(uiTexts.wizardStepHeading(1, 3, 'Gegevens'))).toBeTruthy();
});

test('stappenformulier/AC-2 without errorSummary the first invalid field gets the focus', async () => {
  render(<Harness summaries={false} />);
  fireEvent.click(screen.getByRole('button', { name: uiTexts.wizardNext }));
  await screen.findByText('Fill in a name.');
  await waitFor(() => {
    expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Name' }));
  });
  expect(heading(uiTexts.wizardStepHeading(1, 3, 'Gegevens'))).toBeTruthy();
});

test('stappenformulier/AC-3 a valid step continues, moves aria-current and focuses the new step heading', async () => {
  const onSubmit = vi.fn(() => Promise.resolve());
  render(<Harness onSubmit={onSubmit} />);
  await fillAndNext('Name', 'Anna de Vries');
  const next = await screen.findByRole('heading', { name: uiTexts.wizardStepHeading(2, 3, 'Address') });
  await waitFor(() => {
    expect(document.activeElement).toBe(next);
  });
  const items = within(screen.getByRole('list', { name: 'Progress' })).getAllByRole('listitem');
  expect(items.map((item) => item.getAttribute('aria-current'))).toStrictEqual([null, 'step', null]);
  expect(onSubmit).not.toHaveBeenCalled();
});

test('stappenformulier/AC-4 Previous does not validate, focuses the previous step heading and keeps all input', async () => {
  render(<Harness />);
  await fillAndNext('Name', 'Anna de Vries');
  await screen.findByRole('heading', { name: uiTexts.wizardStepHeading(2, 3, 'Address') });
  fireEvent.change(screen.getByRole('textbox', { name: 'City' }), { target: { value: 'V' } });
  const previous = screen.getByRole('button', { name: uiTexts.wizardPrevious });
  expect(fireEvent.pointerDown(previous, { button: 0, cancelable: true })).toBe(false);
  fireEvent.click(previous);
  const back = await screen.findByRole('heading', { name: uiTexts.wizardStepHeading(1, 3, 'Gegevens') });
  await waitFor(() => {
    expect(document.activeElement).toBe(back);
  });
  expect(screen.getByRole('textbox', { name: 'Name' })).toHaveProperty('value', 'Anna de Vries');
  expect(screen.getByText('Attempts step 2: 0')).toBeTruthy();
  expect(screen.queryByText('Check the input')).toBeNull();
  await fillAndNext('Name', 'Anna de Vries');
  await screen.findByRole('heading', { name: uiTexts.wizardStepHeading(2, 3, 'Address') });
  expect(screen.getByRole('textbox', { name: 'City' })).toHaveProperty('value', 'V');
});

test('stappenformulier/AC-5 no Previous on step 1; Next in between; submitLabel on the last step', async () => {
  render(<Harness submitLabel="Aanmelden" />);
  expect(screen.queryByRole('button', { name: uiTexts.wizardPrevious })).toBeNull();
  expect(screen.getByRole('button', { name: uiTexts.wizardNext })).toBeTruthy();
  await toLastStep();
  expect(screen.getByRole('button', { name: 'Aanmelden' })).toBeTruthy();
  expect(screen.getByRole('button', { name: uiTexts.wizardPrevious })).toBeTruthy();
  expect(screen.queryByRole('button', { name: uiTexts.wizardNext })).toBeNull();
});

test('stappenformulier/AC-5 the default submitLabel is Send', async () => {
  render(<Harness />);
  await toLastStep();
  expect(screen.getByRole('button', { name: uiTexts.wizardSubmit })).toBeTruthy();
});

test('stappenformulier/AC-6 submitting calls onSubmit once; Working… disables submit and Previous', async () => {
  let finish: (value: unknown) => void = () => undefined;
  const onSubmit = vi.fn(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  render(<Harness onSubmit={onSubmit} />);
  await toLastStep();
  fireEvent.change(screen.getByRole('textbox', { name: 'Note' }), { target: { value: 'Correct' } });
  fireEvent.click(screen.getByRole('button', { name: uiTexts.wizardSubmit }));
  const busy = await screen.findByRole('button', { name: uiTexts.busy });
  expect(busy).toHaveProperty('disabled', true);
  expect(screen.getByRole('button', { name: uiTexts.wizardPrevious })).toHaveProperty('disabled', true);
  fireEvent.click(busy);
  await flushMicrotasks();
  expect(onSubmit).toHaveBeenCalledTimes(1);
  await act(async () => {
    finish(undefined);
    await Promise.resolve();
  });
  await screen.findByRole('button', { name: uiTexts.wizardSubmit });
  expect(onSubmit).toHaveBeenCalledTimes(1);
});

test('stappenformulier/AC-7 rejected onSubmit: the last step stays, values intact, notice and button usable again', async () => {
  render(<Harness onSubmit={() => Promise.reject(new Error('failed'))} />);
  await toLastStep();
  fireEvent.change(screen.getByRole('textbox', { name: 'Note' }), { target: { value: 'Correct' } });
  fireEvent.click(screen.getByRole('button', { name: uiTexts.wizardSubmit }));
  const alert = await screen.findByRole('alert');
  expect(alert.textContent).toBe(coreErrorTexts.INTERNAL_ERROR);
  expect(heading(uiTexts.wizardStepHeading(3, 3, 'Check'))).toBeTruthy();
  expect(screen.getByRole('button', { name: uiTexts.wizardSubmit })).toHaveProperty('disabled', false);
  expect(screen.getByRole('textbox', { name: 'Note' })).toHaveProperty('value', 'Correct');
  const hidden = [...document.querySelectorAll('input')].map((input) => input.value);
  expect(hidden).toStrictEqual(['Anna de Vries', 'Voorbeeldstad', 'Correct']);
});

test('stappenformulier/AC-7 rejected onSubmit with fieldForCode shows the field error on the last step', async () => {
  render(<Harness codeToField onSubmit={() => Promise.reject(new ApiError('VALIDATION', 400))} />);
  await toLastStep();
  fireEvent.change(screen.getByRole('textbox', { name: 'Note' }), { target: { value: 'Correct' } });
  fireEvent.click(screen.getByRole('button', { name: uiTexts.wizardSubmit }));
  await waitFor(() => {
    expect(screen.getByRole('textbox', { name: 'Note' }).getAttribute('aria-invalid')).toBe('true');
  });
  expect(heading(uiTexts.wizardStepHeading(3, 3, 'Check'))).toBeTruthy();
  expect(screen.getByRole('button', { name: uiTexts.wizardSubmit })).toHaveProperty('disabled', false);
});

test('stappenformulier/AC-8 an invalid last step does not submit and focuses the error summary', async () => {
  const onSubmit = vi.fn(() => Promise.resolve());
  render(<Harness onSubmit={onSubmit} />);
  await toLastStep();
  fireEvent.click(screen.getByRole('button', { name: uiTexts.wizardSubmit }));
  const title = await screen.findByRole('heading', { name: 'Check the input' });
  await waitFor(() => {
    expect(document.activeElement).toBe(title.parentElement);
  });
  expect(onSubmit).not.toHaveBeenCalled();
});

function single(id: string, title: string) {
  return { id, title, render: () => <p>{title}</p> };
}

test.each([
  ['an empty list', []],
  ['an empty id', [single('', 'Empty')]],
  ['duplicate ids', [single('a', 'One'), single('a', 'Two')]],
])('stappenformulier/AC-9 %s fails with an assert', (_name, steps) => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  expect(() => render(<Wizard label="Progress" steps={steps} onSubmit={() => Promise.resolve()} />)).toThrow();
});

test('stappenformulier/AC-10 one step: heading 1 of 1, no Previous, button submitLabel', () => {
  render(<Harness count={1} />);
  expect(heading(uiTexts.wizardStepHeading(1, 1, 'Gegevens'))).toBeTruthy();
  expect(screen.queryByRole('button', { name: uiTexts.wizardPrevious })).toBeNull();
  expect(screen.getByRole('button', { name: uiTexts.wizardSubmit })).toBeTruthy();
});

test('stappenformulier/AC-11 a shortened list makes the last existing step active without submitting or focus', async () => {
  const onSubmit = vi.fn(() => Promise.resolve());
  const view = render(<Harness onSubmit={onSubmit} />);
  const last = await toLastStep();
  await waitFor(() => {
    expect(document.activeElement).toBe(last);
  });
  view.rerender(<Harness onSubmit={onSubmit} count={2} />);
  const second = heading(uiTexts.wizardStepHeading(2, 2, 'Address'));
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
  expect(document.activeElement).not.toBe(second);
  expect(onSubmit).not.toHaveBeenCalled();
  expect(screen.getByRole('button', { name: uiTexts.wizardSubmit })).toBeTruthy();
});

test('stappenformulier/AC-12 two instances: unique ids, own heading and list references, independent steps', async () => {
  render(
    <>
      <div data-testid="a">
        <Harness label="Progress A" />
      </div>
      <div data-testid="b">
        <Harness label="Progress B" />
      </div>
    </>,
  );
  const ids = [...document.querySelectorAll('[id]')].map((element) => element.id);
  expect(new Set(ids).size).toBe(ids.length);
  for (const [testId, label] of [
    ['a', 'Progress A'],
    ['b', 'Progress B'],
  ] as const) {
    const root = screen.getByTestId(testId);
    const list = within(root).getByRole('list', { name: label });
    const sections = [...root.querySelectorAll('section')];
    expect(sections).toHaveLength(3);
    for (const section of sections) {
      const title = document.getElementById(section.getAttribute('aria-labelledby') ?? '');
      expect(title !== null && section.contains(title)).toBe(true);
      expect(title?.getAttribute('aria-describedby')).toBe(list.id);
    }
  }
  const a = within(screen.getByTestId('a'));
  const b = within(screen.getByTestId('b'));
  await fillAndNext('Name', 'Anna de Vries', a);
  await a.findByRole('heading', { name: uiTexts.wizardStepHeading(2, 3, 'Address') });
  expect(b.getByRole('heading', { name: uiTexts.wizardStepHeading(1, 3, 'Gegevens') })).toBeTruthy();
  expect(b.getAllByRole('listitem')[0]?.getAttribute('aria-current')).toBe('step');
});

test('stappenformulier/AC-13 a step that was valid before validates again after Previous', async () => {
  render(<Harness />);
  await fillAndNext('Name', 'Anna de Vries');
  await screen.findByRole('heading', { name: uiTexts.wizardStepHeading(2, 3, 'Address') });
  fireEvent.click(screen.getByRole('button', { name: uiTexts.wizardPrevious }));
  await screen.findByRole('heading', { name: uiTexts.wizardStepHeading(1, 3, 'Gegevens') });
  await fillAndNext('Name', '');
  await screen.findByRole('heading', { name: 'Check the input' });
  expect(heading(uiTexts.wizardStepHeading(1, 3, 'Gegevens'))).toBeTruthy();
  expect(screen.queryByRole('heading', { name: uiTexts.wizardStepHeading(2, 3, 'Address') })).toBeNull();
});

test('stappenformulier/AC-18 return to an invalid step: the step heading keeps the focus after all timers', async () => {
  vi.useFakeTimers();
  render(<Harness />);
  fireEvent.change(screen.getByRole('textbox', { name: 'Name' }), { target: { value: 'Anna de Vries' } });
  fireEvent.click(screen.getByRole('button', { name: uiTexts.wizardNext }));
  await flushMicrotasks();
  act(() => {
    vi.runAllTimers();
  });
  fireEvent.click(screen.getByRole('button', { name: uiTexts.wizardNext }));
  await flushMicrotasks();
  expect(screen.getByRole('heading', { name: 'Check the input' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: uiTexts.wizardPrevious }));
  await flushMicrotasks();
  fireEvent.click(screen.getByRole('button', { name: uiTexts.wizardNext }));
  await flushMicrotasks();
  act(() => {
    vi.runAllTimers();
  });
  const step = heading(uiTexts.wizardStepHeading(2, 3, 'Address'));
  expect(document.activeElement).toBe(step);
  expect(screen.getByRole('heading', { name: 'Check the input' })).toBeTruthy();
});

test('stappenformulier/AC-19 all steps mounted as sections; only the active one without hidden', async () => {
  const { container } = render(<Harness />);
  const sections = () => [...container.querySelectorAll('section')];
  expect(sections()).toHaveLength(3);
  for (const section of sections()) {
    const title = document.getElementById(section.getAttribute('aria-labelledby') ?? '');
    expect(title?.tabIndex).toBe(-1);
    expect(title !== null && section.contains(title)).toBe(true);
  }
  expect(sections().map((section) => section.hidden)).toStrictEqual([false, true, true]);
  await fillAndNext('Name', 'Anna de Vries');
  await screen.findByRole('heading', { name: uiTexts.wizardStepHeading(2, 3, 'Address') });
  expect(sections().map((section) => section.hidden)).toStrictEqual([true, false, true]);
});

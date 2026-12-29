import { uiTexts } from '#core/web/copy/ui.ts';
import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from '@tanstack/react-router';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, expect, test } from 'vitest';
import { exampleTarget } from './example-targets.ts';
import { WizardExample } from './wizard-example.tsx';

// jsdom lacks native dialog methods; modality and focus restoration are checked by e2e/stappenformulier.spec.ts.
const originalShow = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'showModal');
const originalClose = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'close');
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function showModal() {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function close() {
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  };
});
afterAll(() => {
  if (originalShow === undefined) Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal');
  else Object.defineProperty(HTMLDialogElement.prototype, 'showModal', originalShow);
  if (originalClose === undefined) Reflect.deleteProperty(HTMLDialogElement.prototype, 'close');
  else Object.defineProperty(HTMLDialogElement.prototype, 'close', originalClose);
});
afterEach(cleanup);

const sources = import.meta.glob<string>('/src/web/features/design-system/wizard-example.tsx', {
  query: '?raw',
  import: 'default',
  eager: true,
});

async function renderExample() {
  const route = createRootRoute({ component: WizardExample });
  const router = createRouter({ routeTree: route, history: createMemoryHistory({ initialEntries: ['/'] }) });
  await act(async () => {
    await router.load();
  });
  render(<RouterProvider router={router} />);
  return within(await screen.findByRole('region', { name: 'Multi-step form' }));
}

type Scope = Awaited<ReturnType<typeof renderExample>>;

function type(scope: Scope, label: string, value: string) {
  fireEvent.change(scope.getByRole('textbox', { name: label }), { target: { value } });
}

async function next(scope: Scope, heading: string) {
  fireEvent.click(scope.getByRole('button', { name: uiTexts.wizardNext }));
  await scope.findByRole('heading', { name: heading });
}

async function fillAll(scope: Scope) {
  type(scope, 'Name', 'Anna de Vries');
  type(scope, 'Email address', 'anna@example.test');
  await next(scope, uiTexts.wizardStepHeading(2, 3, 'Address'));
  type(scope, 'Street and house number', 'Dorpsstraat 1');
  type(scope, 'Postcode', '1234 AB');
  type(scope, 'City', 'Voorbeeldstad');
  await next(scope, uiTexts.wizardStepHeading(3, 3, 'Review'));
}

async function submit(scope: Scope) {
  fireEvent.click(scope.getByRole('checkbox', { name: 'I confirm that these details are correct.' }));
  fireEvent.click(scope.getByRole('button', { name: uiTexts.wizardSubmit }));
  return scope.findByText('Registration sent. This example stores nothing.');
}

test('stappenformulier/AC-14 example shows the literal texts of all three steps', async () => {
  const scope = await renderExample();
  expect(
    scope.getByText('Multi-step input with progress, validation per step and going back without losing data.'),
  ).toBeTruthy();
  expect(
    scope.getByText('Fill in three steps; Previous keeps your input. This example stores nothing outside the browser.'),
  ).toBeTruthy();
  expect(scope.getByRole('list', { name: 'Registration progress' })).toBeTruthy();
  expect(scope.getByRole('heading', { name: uiTexts.wizardStepHeading(1, 3, 'Details'), level: 3 })).toBeTruthy();
  fireEvent.click(scope.getByRole('button', { name: uiTexts.wizardNext }));
  await scope.findByRole('heading', { name: 'Check your input' });
  expect(scope.getAllByText('Enter a name.').length).toBeGreaterThan(0);
  expect(scope.getAllByText('Enter a valid email address.').length).toBeGreaterThan(0);
  type(scope, 'Name', 'Anna de Vries');
  type(scope, 'Email address', 'anna@example.test');
  await next(scope, uiTexts.wizardStepHeading(2, 3, 'Address'));
  expect(scope.getByText('For example 1234 AB.')).toBeTruthy();
  type(scope, 'Postcode', '12');
  fireEvent.click(scope.getByRole('button', { name: uiTexts.wizardNext }));
  await scope.findAllByText('Enter a street and house number.');
  expect(scope.getAllByText('Enter a valid postcode, for example 1234 AB.').length).toBeGreaterThan(0);
  expect(scope.getAllByText('Enter a city.').length).toBeGreaterThan(0);
  type(scope, 'Street and house number', 'Dorpsstraat 1');
  type(scope, 'Postcode', '1234 AB');
  type(scope, 'City', 'Voorbeeldstad');
  await next(scope, uiTexts.wizardStepHeading(3, 3, 'Review'));
  for (const term of ['Name', 'Email address', 'Street and house number', 'Postcode', 'City']) {
    expect(scope.getByText(term, { selector: 'dt' })).toBeTruthy();
  }
  for (const value of ['Anna de Vries', 'anna@example.test', 'Dorpsstraat 1', '1234 AB', 'Voorbeeldstad']) {
    expect(scope.getByText(value, { selector: 'dd' })).toBeTruthy();
  }
  fireEvent.click(scope.getByRole('button', { name: uiTexts.wizardSubmit }));
  await scope.findAllByText('Confirm the details to send.');
});

test('stappenformulier/AC-14 example imports only from the kit barrel and can be found in the source index', () => {
  const source = Object.values(sources)[0] ?? '';
  const imports = [...source.matchAll(/from '([^']+)'/g)].map((match) => match[1]);
  expect(imports.length).toBeGreaterThan(0);
  // The path of the link to the accounts screen is of the app (account-module/AC-103).
  expect(imports.filter((path) => path !== 'react' && path !== 'zod')).toStrictEqual([
    '#shared/account.ts',
    '#web/ui/kit.ts',
  ]);
  expect(exampleTarget('Wizard')).toMatchObject({ id: 'example-wizard', vak: 'patronen' });
});

test('stappenformulier/AC-15 changed input: leaving opens the guard with the fixed texts', async () => {
  const scope = await renderExample();
  type(scope, 'Name', 'Anna');
  fireEvent.click(scope.getByRole('link', { name: 'Back to accounts' }));
  const dialog = await screen.findByRole('alertdialog', { name: 'Leave page?' });
  expect(within(dialog).getByText('You have unsaved changes. They are lost when you leave.')).toBeTruthy();
  expect(within(dialog).getByRole('button', { name: 'Discard changes and leave' })).toBeTruthy();
});

test('stappenformulier/AC-15 without a change the guard does not open', async () => {
  const scope = await renderExample();
  fireEvent.click(scope.getByRole('link', { name: 'Back to accounts' }));
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
  expect(screen.queryByRole('alertdialog')).toBeNull();
});

test('stappenformulier/AC-15 after a successful submission the guard does not open', async () => {
  const scope = await renderExample();
  await fillAll(scope);
  await submit(scope);
  fireEvent.click(scope.getByRole('link', { name: 'Back to accounts' }));
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
  expect(screen.queryByRole('alertdialog')).toBeNull();
});

test('stappenformulier/AC-16 success message gets focus; New registration clears everything and goes back to step 1', async () => {
  const scope = await renderExample();
  await fillAll(scope);
  const notice = await submit(scope);
  await waitFor(() => {
    expect(document.activeElement?.contains(notice)).toBe(true);
  });
  expect(document.activeElement).not.toBe(document.body);
  fireEvent.click(scope.getByRole('button', { name: 'New registration' }));
  const first = await scope.findByRole('heading', { name: uiTexts.wizardStepHeading(1, 3, 'Details') });
  const region = screen.getByRole('region', { name: 'Multi-step form' });
  const values = [...region.querySelectorAll('input')].map((input) =>
    input.type === 'checkbox' ? String(input.checked) : input.value,
  );
  expect(values).toStrictEqual(['', '', '', '', '', 'false']);
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
  expect(document.activeElement).not.toBe(first);
  const items = within(scope.getByRole('list', { name: 'Registration progress' })).getAllByRole('listitem');
  expect(items[0]?.getAttribute('aria-current')).toBe('step');
});

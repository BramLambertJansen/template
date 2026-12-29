import { coreErrorTexts } from '#core/web/copy/errors.ts';
import { uiTexts } from '#core/web/copy/ui.ts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { createRootRoute, createRouter, createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { AsyncAndErrorSections, CenteredCardSection } from './additional-examples.tsx';

function AdditionalExamples() {
  return (
    <>
      <CenteredCardSection />
      <AsyncAndErrorSections />
    </>
  );
}
import { afterEach, expect, test } from 'vitest';
import { AsyncStatesExample } from './async-states-example.tsx';
import { FormStateExamples } from './form-state-examples.tsx';

afterEach(cleanup);

test('AsyncView keeps loading in place and recovers from a local error with retry; empty uses the default text', async () => {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <AsyncStatesExample />
    </QueryClientProvider>,
  );
  await screen.findByText('Example loaded.');
  const choice = screen.getByLabelText('AsyncView state');
  fireEvent.change(choice, { target: { value: 'loading' } });
  expect(screen.getByRole('status').textContent).toBe(uiTexts.loading);
  fireEvent.change(choice, { target: { value: 'error' } });
  await screen.findByRole('alert');
  fireEvent.click(screen.getByRole('button', { name: uiTexts.retry }));
  await screen.findByText('Example loaded.');
  fireEvent.change(choice, { target: { value: 'empty' } });
  await screen.findByText(uiTexts.empty);
  fireEvent.change(choice, { target: { value: 'error' } });
  await screen.findByRole('alert');
});

test('Form shows adapter errors, disables all fields and demonstrates a server error, a field error and a pending submit', async () => {
  render(<FormStateExamples />);
  const section = within(screen.getByRole('region', { name: 'Form: states' }));
  const submit = section.getByRole('button', { name: 'Send example' });
  fireEvent.click(submit);
  await section.findByText('Turn on notifications for this example.');
  await section.findByText('Choose a preference.');
  expect(section.getByLabelText('Notifications').getAttribute('aria-invalid')).toBe('true');
  expect(section.getByRole('radio', { name: 'User' }).getAttribute('aria-describedby')).toBeTruthy();
  fireEvent.click(section.getByRole('button', { name: 'Disable fields' }));
  expect(section.getByLabelText('Name').hasAttribute('disabled')).toBe(true);
  expect(section.getByLabelText('Notifications').hasAttribute('disabled')).toBe(true);
  fireEvent.click(section.getByRole('button', { name: 'Enable fields' }));
  fireEvent.change(section.getByLabelText('Name'), { target: { value: 'Ada' } });
  fireEvent.change(section.getByLabelText('Role'), { target: { value: 'user' } });
  fireEvent.click(section.getByLabelText('Notifications'));
  fireEvent.click(section.getByRole('radio', { name: 'User' }));
  fireEvent.change(section.getByLabelText('Outcome of sending'), { target: { value: 'server' } });
  fireEvent.click(section.getByRole('button', { name: 'Send example' }));
  await section.findByRole('alert');
  fireEvent.change(section.getByLabelText('Outcome of sending'), { target: { value: 'field' } });
  fireEvent.click(section.getByRole('button', { name: 'Send example' }));
  await section.findByText(coreErrorTexts.ALREADY_EXISTS);
  expect(document.activeElement).toBe(section.getByLabelText('Name'));
  fireEvent.change(section.getByLabelText('Outcome of sending'), { target: { value: 'pending' } });
  fireEvent.click(section.getByRole('button', { name: 'Send example' }));
  expect((await section.findByRole('button', { name: uiTexts.busy })).hasAttribute('disabled')).toBe(true);
  fireEvent.click(section.getByRole('button', { name: 'Finish' }));
  await section.findByText('Example sent.');
});

test('Forbidden-preview shows the forbidden text without retry, extra main or change of the document title', async () => {
  const previousTitle = document.title;
  document.title = 'Catalogus';
  const route = createRootRoute({ component: AdditionalExamples });
  const router = createRouter({ routeTree: route, history: createMemoryHistory({ initialEntries: ['/'] }) });
  try {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    );
    const message = await screen.findByText(coreErrorTexts.FORBIDDEN);
    expect(message.closest('main')).toBeNull();
    const preview = message.parentElement;
    expect(preview?.tagName).toBe('DIV');
    if (preview === null) throw new Error('Forbidden-preview is missing');
    expect(within(preview).queryByRole('button', { name: uiTexts.retry })).toBeNull();
    expect(document.title).toBe('Catalogus');
    expect(screen.queryByRole('heading', { level: 1 })).toBeNull();
  } finally {
    document.title = previousTitle;
  }
});

import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from '@tanstack/react-router';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import { EditableDetailsExample } from './editable-details-example.tsx';

afterEach(cleanup);

test.each([true, false])(
  'form mounted later shows the error summary; blur validation finished: %s',
  async (settled) => {
    const route = createRootRoute({ component: EditableDetailsExample });
    const router = createRouter({ routeTree: route, history: createMemoryHistory({ initialEntries: ['/'] }) });
    await act(async () => {
      await router.load();
    });
    render(<RouterProvider router={router} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit contact details' }));
    const detail = within(screen.getByRole('region', { name: 'Contact details' }));
    const name = detail.getByRole('textbox', { name: 'Name' });
    const email = detail.getByRole('textbox', { name: 'Email address' });
    fireEvent.change(name, { target: { value: '' } });
    fireEvent.blur(name);
    if (settled) await detail.findByText('Enter a name.');
    fireEvent.change(email, { target: { value: 'invalid' } });
    fireEvent.blur(email);
    if (settled) await detail.findByText('Enter a valid email address.');
    const submit = detail.getByRole('button', { name: 'Save contact details' });
    let submitted = 0;
    submit.closest('form')?.addEventListener('submit', () => {
      submitted += 1;
    });
    expect(fireEvent.pointerDown(submit, { button: 0, cancelable: true })).toBe(false);
    expect(submitted).toBe(0);
    fireEvent.click(submit);
    expect(submitted).toBe(1);
    const summary = await detail.findByRole('heading', { name: 'Check your input' });
    await waitFor(() => {
      expect(document.activeElement).toBe(summary.parentElement);
    });
  },
);

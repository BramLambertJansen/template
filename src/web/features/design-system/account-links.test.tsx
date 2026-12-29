import { uiTexts } from '#core/web/copy/ui.ts';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, expect, test } from 'vitest';
import { accountPaths } from '#shared/account.ts';
import { EditableDetailsExample } from './editable-details-example.tsx';
import { BreadcrumbsSection, CopyButtonSection, InputUtilitiesSection } from './input-utilities-examples.tsx';

// jsdom lacks native dialog methods; the router and the navigation blocking stay real.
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

function Catalogue() {
  return (
    <>
      <EditableDetailsExample />
      <InputUtilitiesSection />
      <BreadcrumbsSection />
      <CopyButtonSection />
    </>
  );
}

async function show() {
  const root = createRootRoute({ component: Outlet });
  const catalogue = createRoute({ getParentRoute: () => root, path: '/design-system', component: Catalogue });
  const accounts = createRoute({
    getParentRoute: () => root,
    path: accountPaths.accounts,
    component: () => <h1>Account management destination</h1>,
  });
  const router = createRouter({
    routeTree: root.addChildren([catalogue, accounts]),
    history: createMemoryHistory({ initialEntries: ['/design-system'] }),
  });
  await act(async () => {
    await router.load();
  });
  render(<RouterProvider router={router} />);
  await screen.findByRole('link', { name: 'Back to accounts' });
  return router;
}

test.each(['Back to accounts', 'Accounts'])('%s reaches the existing account management route', async (name) => {
  const router = await show();
  const link = screen.getByRole('link', { name });
  expect(link.getAttribute('href')).toBe(accountPaths.accounts);
  fireEvent.click(link);
  await screen.findByRole('heading', { name: 'Account management destination' });
  expect(router.state.location.pathname).toBe(accountPaths.accounts);
  expect(screen.queryByRole('alertdialog')).toBeNull();
});

test('changed input stays after canceling; discarding follows the account link', async () => {
  const router = await show();
  fireEvent.click(screen.getByRole('button', { name: 'Edit contact details' }));
  const details = within(screen.getByRole('region', { name: 'Contact details' }));
  fireEvent.change(details.getByRole('textbox', { name: 'Name' }), { target: { value: 'Changed name' } });
  const link = screen.getByRole('link', { name: 'Back to accounts' });
  fireEvent.click(link);
  const dialog = within(await screen.findByRole('alertdialog', { name: 'Leave page?' }));
  expect(router.state.location.pathname).toBe('/design-system');
  fireEvent.click(dialog.getByRole('button', { name: uiTexts.cancel }));
  await waitFor(() => {
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });
  expect(router.state.location.pathname).toBe('/design-system');
  expect(details.getByDisplayValue('Changed name')).toBe(details.getByRole('textbox', { name: 'Name' }));
  fireEvent.click(link);
  const reopened = within(await screen.findByRole('alertdialog', { name: 'Leave page?' }));
  fireEvent.click(reopened.getByRole('button', { name: 'Discard changes and leave' }));
  await waitFor(() => {
    expect(router.state.location.pathname).toBe(accountPaths.accounts);
  });
  expect(screen.getByRole('heading', { name: 'Account management destination' })).toBeDefined();
});

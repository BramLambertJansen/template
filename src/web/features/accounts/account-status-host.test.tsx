import { QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, expect, test, vi } from 'vitest';
import type { z } from 'zod';
import { createQueryClient } from '#core/web/lib/query.ts';
import type { accountItem } from '#shared/contracts/accounts.ts';
import { errorTexts } from '#web/copy/errors.ts';
import { ErrorTextsProvider } from '#web/ui/index.ts';
import { AccountsPage } from './accounts-page.tsx';

// Block and deactivate under a status filter: the row goes away after the refetch, the dialog and the focus must not.
vi.mock('@tanstack/react-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tanstack/react-router')>()),
  useSearch: () => ({ status: 'actief' }),
  useNavigate: () => vi.fn(),
}));

type Account = z.output<typeof accountItem>;

function account(id: string, naam: string, geblokkeerd = false): Account {
  return {
    id,
    naam,
    email: `${naam.toLowerCase()}@example.test`,
    rol: 'user',
    status: 'actief',
    aangemaakt: '2026-10-21T08:00:00Z',
    laatstIngelogd: null,
    gedeactiveerd: false,
    geblokkeerd,
    uitnodiging: null,
  };
}
const ANNA = account('a-1', 'Anna');
const BERT = account('b-1', 'Bert');

const original = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'showModal');
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  };
});
afterAll(() => {
  Reflect.deleteProperty(HTMLDialogElement.prototype, 'close');
  if (original === undefined) Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal');
  else Object.defineProperty(HTMLDialogElement.prototype, 'showModal', original);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function show(before: readonly Account[], after: readonly Account[], actionStatus = 200) {
  let lists = 0;
  vi.stubGlobal('fetch', (url: string, init: RequestInit = {}) => {
    const json = (status: number, body: unknown) => Promise.resolve(new Response(JSON.stringify(body), { status }));
    if (init.method === 'POST') return json(actionStatus, actionStatus === 200 ? null : { code: 'INTERNAL_ERROR' });
    if (url.startsWith('/api/me'))
      return json(200, { id: 'admin-1', name: 'Admin', email: 'admin@x.test', role: 'admin', twoFactor: true });
    lists += 1;
    return json(200, { items: lists === 1 ? before : after, nextCursor: null });
  });
  render(
    <ErrorTextsProvider texts={errorTexts}>
      <QueryClientProvider client={createQueryClient()}>
        <AccountsPage />
      </QueryClientProvider>
    </ErrorTextsProvider>,
  );
  await screen.findByRole('button', { name: 'Acties voor Anna' });
}

async function choose(item: string) {
  const trigger = screen.getByRole('button', { name: 'Acties voor Anna' });
  trigger.focus();
  fireEvent.keyDown(trigger, { key: 'Enter' });
  fireEvent.click(await screen.findByRole('menuitem', { name: item }));
}

async function confirm(item: string) {
  await choose(item);
  const dialog = await screen.findByRole('alertdialog');
  fireEvent.click(within(dialog).getByRole('button', { name: item }));
}

const rowGone = () =>
  waitFor(() => {
    expect(screen.queryByText('anna@example.test')).toBeNull();
  });
const focused = (role: string, name: string) =>
  waitFor(() => {
    expect(document.activeElement).toBe(screen.getByRole(role, { name }));
  });

// Only blocking refetches after an error (useBlock, onSettled): that is where the row goes away under the error.
test('Blokkeren: de fout blijft zichtbaar als de rij door het filter verdwijnt; sluiten zet de focus op de region', async () => {
  await show([ANNA, BERT], [BERT], 500);
  await confirm('Blokkeren');
  await rowGone();

  const dialog = screen.getByRole('alertdialog');
  expect(await within(dialog).findByText(errorTexts.INTERNAL_ERROR)).toBeDefined();
  fireEvent.click(within(dialog).getByRole('button', { name: 'Annuleren' }));
  await focused('region', 'Accounts');
});

for (const item of ['Blokkeren', 'Deactiveren']) {
  test(`${item}: na succes zonder rij gaat de focus naar de region "Accounts"`, async () => {
    await show([ANNA, BERT], [BERT]);
    await confirm(item);
    await rowGone();
    await focused('region', 'Accounts');
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });
}

test('na succes met de rij nog in de lijst gaat de focus naar haar menuknop', async () => {
  await show([ANNA, BERT], [account('a-1', 'Anna', true), BERT]);
  await confirm('Blokkeren');
  expect(await screen.findByText('Anna is geblokkeerd.')).toBeDefined();
  await focused('button', 'Acties voor Anna');
});

test('na succes met een lege lijst gaat de focus naar "Account uitnodigen"', async () => {
  await show([ANNA], []);
  await confirm('Blokkeren');
  await rowGone();
  await focused('button', 'Account uitnodigen');
});

test('deblokkeren dat de rij laat verdwijnen zet de focus op de region "Accounts"', async () => {
  await show([account('a-1', 'Anna', true), BERT], [BERT]);
  await choose('Deblokkeren');
  await rowGone();
  await focused('region', 'Accounts');
});

test('deblokkeren laat de focus staan als de gebruiker die intussen zelf verplaatste', async () => {
  await show([account('a-1', 'Anna', true), BERT], [BERT]);
  await choose('Deblokkeren');
  const search = screen.getByRole('searchbox');
  search.focus();
  await rowGone();
  // The focus would move in the next frame.
  await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 20)));
  expect(document.activeElement).toBe(search);
});

test('activeren dat de laatste rij laat verdwijnen zet de focus op "Account uitnodigen"', async () => {
  await show([{ ...ANNA, gedeactiveerd: true }], []);
  await choose('Activeren');
  await rowGone();
  await focused('button', 'Account uitnodigen');
});

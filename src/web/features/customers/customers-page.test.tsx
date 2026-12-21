import { QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { format } from '#core/web/lib/format.ts';
import { createQueryClient } from '#core/web/lib/query.ts';
import { ErrorTextsProvider } from '#core/web/ui/error-texts.tsx';
import { ToastProvider } from '#core/web/ui/toast.tsx';
import { errorTexts } from '#web/copy/errors.ts';
import { createAppRouter } from '#web/lib/router.ts';

// Spec customers, AC-12: /klanten with a mocked API (the real flow is in e2e/customers.spec.ts). The mock keeps the
// customers in memory, so create, edit and delete show up in the list again after the invalidation. jsdom does not know
// showModal and close; the stubs only open and close. The texts are verbatim from "Reuse and UX" of the spec.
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

interface Customer {
  id: string;
  name: string;
  email: string | null;
  note: string | null;
  createdAt: string;
}

const customer = (id: string, fields: Pick<Customer, 'name' | 'email' | 'note'>): Customer => ({
  id: `00000000-0000-4000-8000-0000000000${id}`,
  ...fields,
  createdAt: '2026-11-30T10:00:00.123456Z',
});
const ACME = customer('0a', { name: 'Acme BV', email: 'info@acme.example', note: 'Pays late' });
const BAKER = customer('0b', { name: 'Bakkerij Jansen', email: null, note: null });

interface Call {
  readonly method: string;
  readonly url: string;
  readonly body: unknown;
}

const fieldsSchema = z.object({ name: z.string(), email: z.string().nullable(), note: z.string().nullable() });

function reply(status: number, body: unknown): Promise<Response> {
  return Promise.resolve(new Response(JSON.stringify(body), { status }));
}

interface Failure {
  readonly status: number;
  readonly code: string;
}

// The customers of the user in memory: list, create, change and delete, with an optional one-time error on the next
// PATCH or DELETE (a customer deleted in another tab).
function createBackend(initial: readonly Customer[], failWith: Failure | undefined) {
  let store = [...initial];
  let nextId = 100;
  let failure = failWith;

  function create(body: unknown): Promise<Response> {
    const fields = fieldsSchema.parse(body);
    nextId += 1;
    const made = {
      ...fields,
      id: `00000000-0000-4000-8000-000000000${String(nextId)}`,
      createdAt: '2026-12-01T09:00:00.000000Z',
    };
    store = [made, ...store];
    return reply(200, made);
  }

  function change(method: string, id: string | undefined, body: unknown): Promise<Response> {
    if (failure !== undefined) {
      const { status, code } = failure;
      failure = undefined;
      return reply(status, { code, requestId: 'req-fail' });
    }
    const found = store.find((entry) => entry.id === id);
    if (found === undefined) return reply(404, { code: 'NOT_FOUND', requestId: 'r' });
    if (method === 'DELETE') {
      store = store.filter((entry) => entry.id !== id);
      return reply(200, null);
    }
    const changed = { ...found, ...fieldsSchema.parse(body) };
    store = store.map((entry) => (entry.id === id ? changed : entry));
    return reply(200, changed);
  }

  return (method: string, url: string, body: unknown): Promise<Response> => {
    if (url.endsWith('/api/me')) {
      return reply(200, { id: 'u1', name: 'Anna de Vries', email: 'a@x.test', role: 'user' });
    }
    if (!url.startsWith('/api/customers')) return reply(404, { code: 'NOT_FOUND', requestId: 'r' });
    if (method === 'POST') return create(body);
    if (method === 'PATCH' || method === 'DELETE') return change(method, url.split('?')[0]?.split('/')[3], body);
    return reply(200, { items: store, nextCursor: null });
  };
}

function show(initial: readonly Customer[], failWith?: Failure) {
  const calls: Call[] = [];
  const backend = createBackend(initial, failWith);
  vi.stubGlobal('fetch', (input: string, init: RequestInit = {}) => {
    const method = init.method ?? 'GET';
    const body: unknown = typeof init.body === 'string' ? JSON.parse(init.body) : undefined;
    calls.push({ method, url: input, body });
    return backend(method, input, body);
  });
  const queryClient = createQueryClient();
  const router = createAppRouter(queryClient, createMemoryHistory({ initialEntries: ['/klanten'] }));
  render(
    <ErrorTextsProvider texts={errorTexts}>
      <QueryClientProvider client={queryClient}>
        <ToastProvider>
          <RouterProvider router={router} />
        </ToastProvider>
      </QueryClientProvider>
    </ErrorTextsProvider>,
  );
  return calls;
}

// Waits until the element is there; a missing element is an assertion failure (expect), not a Testing Library lookup error.
async function eventually<T>(find: () => T | null): Promise<T> {
  const found: T[] = [];
  await waitFor(() => {
    const element = find();
    expect(element).not.toBeNull();
    if (element !== null) found.push(element);
  });
  const last = found.at(-1);
  if (last === undefined) throw new Error('unreachable: the expectation above passed');
  return last;
}
const findRole = (...args: Parameters<typeof screen.queryByRole>) => eventually(() => screen.queryByRole(...args));
const findText = (...args: Parameters<typeof screen.queryByText>) => eventually(() => screen.queryByText(...args));

async function rowOf(name: string) {
  const cell = await findText(name);
  const row = cell.closest('tr');
  if (row === null) throw new Error(`no row for ${name}`);
  return within(row);
}

const writes = (calls: readonly Call[]) => calls.filter((call) => call.method !== 'GET');

async function openAdd() {
  fireEvent.click(await findRole('button', { name: 'Klant toevoegen' }));
  return findRole('dialog', { name: 'Klant toevoegen' });
}

const fill = (dialog: HTMLElement, label: string, value: string) => {
  fireEvent.change(within(dialog).getByLabelText(label), { target: { value } });
};

describe('customers/AC-12: the list and the empty state', () => {
  test('customers/AC-12: without customers the page shows the empty state "Je hebt nog geen klanten." and the add button', async () => {
    show([]);

    expect(await findText('Je hebt nog geen klanten.')).toBeTruthy();
    expect(screen.getByRole('heading', { level: 1, name: 'Klanten' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Klant toevoegen' })).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
  });

  test('customers/AC-12: with customers the table shows name, email address and date, with the column headers of the spec', async () => {
    show([ACME, BAKER]);

    const acme = await rowOf('Acme BV');
    expect(acme.getByText('info@acme.example')).toBeTruthy();
    expect(acme.getByText(format.date(ACME.createdAt))).toBeTruthy();
    expect(acme.getByRole('button', { name: 'Bewerken' })).toBeTruthy();
    expect(acme.getByRole('button', { name: 'Verwijderen' })).toBeTruthy();
    const baker = await rowOf('Bakkerij Jansen');
    expect(baker.queryByText(/@/)).toBeNull();
    expect(screen.getAllByRole('columnheader').map((header) => header.textContent)).toStrictEqual(
      expect.arrayContaining(['Naam', 'E-mailadres', 'Aangemaakt op', 'Acties']),
    );
    expect(screen.queryByText('Je hebt nog geen klanten.')).toBeNull();
  });
});

describe('customers/AC-12: create through the dialog', () => {
  test('customers/AC-12: the add dialog has the labels, the description "Optioneel." and the buttons of the spec', async () => {
    show([]);

    const dialog = await openAdd();

    for (const label of ['Naam', 'E-mailadres', 'Notitie']) {
      expect(within(dialog).getByLabelText(label)).toBeTruthy();
    }
    expect(within(dialog).getAllByText('Optioneel.')).toHaveLength(2);
    expect(within(dialog).getByRole('button', { name: 'Opslaan' })).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: 'Annuleren' })).toBeTruthy();
  });

  test('customers/AC-12: creating shows the toast "Klant toegevoegd.", closes the dialog and shows the customer in the list', async () => {
    const calls = show([]);
    const dialog = await openAdd();

    fill(dialog, 'Naam', 'Nieuwe Klant');
    fill(dialog, 'E-mailadres', 'nieuw@klant.example');
    fill(dialog, 'Notitie', 'Eerste notitie');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Opslaan' }));

    expect(await findText('Klant toegevoegd.')).toBeTruthy();
    expect(writes(calls)).toStrictEqual([
      {
        method: 'POST',
        url: '/api/customers',
        body: { name: 'Nieuwe Klant', email: 'nieuw@klant.example', note: 'Eerste notitie' },
      },
    ]);
    expect(await findText('nieuw@klant.example')).toBeTruthy();
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Klant toevoegen' })).toBeNull();
    });
  });

  test('customers/AC-12: an empty email and an empty note (after trim) are sent as null', async () => {
    const calls = show([]);
    const dialog = await openAdd();

    fill(dialog, 'Naam', 'Alleen naam');
    fill(dialog, 'E-mailadres', '   ');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Opslaan' }));

    expect(await findText('Klant toegevoegd.')).toBeTruthy();
    expect(writes(calls)).toStrictEqual([
      { method: 'POST', url: '/api/customers', body: { name: 'Alleen naam', email: null, note: null } },
    ]);
  });
});

describe('customers/AC-12: edit', () => {
  test('customers/AC-12: editing opens the dialog prefilled from the row (no extra GET), saves and shows "Klant opgeslagen."', async () => {
    const calls = show([ACME]);
    fireEvent.click((await rowOf('Acme BV')).getByRole('button', { name: 'Bewerken' }));

    const dialog = await findRole('dialog', { name: 'Klant bewerken' });
    expect(within(dialog).getByLabelText<HTMLInputElement>('Naam').value).toBe('Acme BV');
    expect(within(dialog).getByLabelText<HTMLInputElement>('E-mailadres').value).toBe('info@acme.example');
    expect(within(dialog).getByLabelText<HTMLTextAreaElement>('Notitie').value).toBe('Pays late');
    fill(dialog, 'Naam', 'Acme Holding');
    fill(dialog, 'E-mailadres', '');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Opslaan' }));

    expect(await findText('Klant opgeslagen.')).toBeTruthy();
    const patches = writes(calls);
    expect(patches).toHaveLength(1);
    expect(patches[0]).toMatchObject({
      method: 'PATCH',
      url: `/api/customers/${ACME.id}`,
      body: { name: 'Acme Holding', email: null, note: 'Pays late' },
    });
    expect(calls.filter((call) => call.method === 'GET' && call.url.includes(ACME.id))).toStrictEqual([]);
    expect(await findText('Acme Holding')).toBeTruthy();
  });

  test('customers/AC-12: a customer deleted in the meantime (NOT_FOUND) shows the error text in the dialog, not the toast', async () => {
    show([ACME], { status: 404, code: 'NOT_FOUND' });
    fireEvent.click((await rowOf('Acme BV')).getByRole('button', { name: 'Bewerken' }));
    const dialog = await findRole('dialog', { name: 'Klant bewerken' });

    fireEvent.click(within(dialog).getByRole('button', { name: 'Opslaan' }));

    expect(await eventually(() => within(dialog).queryByText(errorTexts.NOT_FOUND))).toBeTruthy();
    expect(screen.queryByText('Klant opgeslagen.')).toBeNull();
  });
});

describe('customers/AC-12: delete after confirmation', () => {
  test('customers/AC-12: deleting asks for confirmation first (no request yet), then shows "Klant verwijderd."', async () => {
    const calls = show([ACME, BAKER]);
    fireEvent.click((await rowOf('Acme BV')).getByRole('button', { name: 'Verwijderen' }));

    const confirm = await findRole('alertdialog', { name: 'Klant verwijderen?' });
    expect(confirm.textContent).toContain(
      '"Acme BV" wordt definitief verwijderd. Dit kan niet ongedaan worden gemaakt.',
    );
    expect(writes(calls)).toStrictEqual([]);
    fireEvent.click(within(confirm).getByRole('button', { name: 'Verwijderen' }));

    expect(await findText('Klant verwijderd.')).toBeTruthy();
    expect(writes(calls)).toStrictEqual([{ method: 'DELETE', url: `/api/customers/${ACME.id}`, body: undefined }]);
    await waitFor(() => {
      expect(screen.queryByText('Acme BV')).toBeNull();
    });
    expect(screen.getByText('Bakkerij Jansen')).toBeTruthy();
  });

  test('customers/AC-12: cancelling the confirmation sends nothing and keeps the customer', async () => {
    const calls = show([ACME]);
    fireEvent.click((await rowOf('Acme BV')).getByRole('button', { name: 'Verwijderen' }));
    const confirm = await findRole('alertdialog', { name: 'Klant verwijderen?' });

    fireEvent.click(within(confirm).getByRole('button', { name: 'Annuleren' }));

    expect(writes(calls)).toStrictEqual([]);
    expect(screen.getByText('Acme BV')).toBeTruthy();
    expect(screen.queryByText('Klant verwijderd.')).toBeNull();
  });
});

describe('customers/AC-12: validation before any request', () => {
  const longName = 'n'.repeat(201);
  const longNote = 'x'.repeat(2001);

  test.each([
    { naam: 'an empty name', label: 'Naam', value: '', message: 'Vul een naam in.' },
    { naam: 'a name of 201 characters', label: 'Naam', value: longName, message: 'Hooguit 200 tekens.' },
    { naam: 'an invalid email', label: 'E-mailadres', value: 'geen-adres', message: 'Vul een geldig e-mailadres in.' },
    { naam: 'a note of 2001 characters', label: 'Notitie', value: longNote, message: 'Hooguit 2000 tekens.' },
  ])('customers/AC-12: $naam shows "$message" and sends no request', async ({ label, value, message }) => {
    const calls = show([]);
    const dialog = await openAdd();
    fill(dialog, 'Naam', label === 'Naam' ? value : 'Geldige naam');
    if (label !== 'Naam') fill(dialog, label, value);

    fireEvent.click(within(dialog).getByRole('button', { name: 'Opslaan' }));

    expect(await eventually(() => within(dialog).queryByText(message))).toBeTruthy();
    expect(writes(calls)).toStrictEqual([]);
    expect(screen.queryByText('Klant toegevoegd.')).toBeNull();
  });

  test('customers/AC-12: exactly 200 characters of name are accepted by the form', async () => {
    const calls = show([]);
    const dialog = await openAdd();

    fill(dialog, 'Naam', 'n'.repeat(200));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Opslaan' }));

    expect(await findText('Klant toegevoegd.')).toBeTruthy();
    expect(writes(calls)).toHaveLength(1);
  });
});

import { QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from 'vitest';
import { createQueryClient } from '#core/web/lib/query.ts';
import { ErrorTextsProvider } from '#core/web/ui/error-texts.tsx';
import { ToastProvider } from '#core/web/ui/toast.tsx';
import { CUSTOMER_LIMITS } from '#shared/limits.ts';
import { errorTexts } from '#web/copy/errors.ts';
import { createAppRouter } from '#web/lib/router.ts';

// Spec customers (customers/AC-14): the form on /klanten with a mocked API (the real flow is in e2e). An invalid field
// shows the text of the spec and no request goes out; an empty email or note is sent as null. jsdom does not know
// showModal and close; the stubs only open and close.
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
  readonly id: string;
  readonly name: string;
  readonly email: string | null;
  readonly note: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

const ADA: Customer = {
  id: '00000000-0000-4000-8000-00000000000a',
  name: 'Ada Lovelace',
  email: 'ada@example.com',
  note: 'First programmer',
  createdAt: '2026-11-30T10:00:00Z',
  updatedAt: '2026-11-30T10:00:00Z',
};

function reply(status: number, body: unknown): Promise<Response> {
  return Promise.resolve(new Response(JSON.stringify(body), { status }));
}

interface Write {
  readonly method: string;
  readonly url: string;
  readonly body: unknown;
}

function show(items: readonly Customer[] = [ADA]) {
  const writes: Write[] = [];
  vi.stubGlobal('fetch', (input: string, init: RequestInit = {}) => {
    const method = init.method ?? 'GET';
    if (input.endsWith('/api/me'))
      return reply(200, { id: 'u1', name: 'Anna de Vries', email: 'a@x.test', role: 'user' });
    if (method === 'GET') return reply(200, { items, nextCursor: null });
    const body: unknown = typeof init.body === 'string' ? JSON.parse(init.body) : undefined;
    writes.push({ method, url: input, body });
    if (method === 'DELETE') return reply(200, null);
    return reply(200, { ...ADA, ...(typeof body === 'object' ? body : {}) });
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
  return writes;
}

async function openCreateDialog() {
  fireEvent.click(await screen.findByRole('button', { name: 'Klant toevoegen' }));
  const dialog = await screen.findByRole('dialog', { name: 'Klant toevoegen' });
  return {
    dialog,
    name: within(dialog).getByLabelText('Naam'),
    email: within(dialog).getByLabelText('E-mailadres (optioneel)'),
    note: within(dialog).getByLabelText('Notitie (optioneel)'),
  };
}

// fireEvent.submit: the browser check of type=email is not what is under test, the form schema is.
function submit(dialog: HTMLElement) {
  const form = dialog.querySelector('form');
  if (form === null) throw new Error('no form in the dialog');
  fireEvent.submit(form);
}

const type = (field: HTMLElement, value: string) => {
  fireEvent.change(field, { target: { value } });
};

describe('customers/AC-14: the page and the form show the texts of the spec', () => {
  test('customers/AC-14: the list shows the headers and the row, with the row buttons', async () => {
    show();
    const row = (await screen.findByText('Ada Lovelace')).closest('tr');
    if (row === null) throw new Error('no row');
    for (const header of ['Naam', 'E-mailadres', 'Toegevoegd op', 'Acties'])
      expect(screen.getByRole('columnheader', { name: header })).toBeTruthy();
    expect(within(row).getByText('ada@example.com')).toBeTruthy();
    expect(within(row).getByRole('button', { name: 'Bewerken' })).toBeTruthy();
    expect(within(row).getByRole('button', { name: 'Verwijderen' })).toBeTruthy();
  });

  test('customers/AC-14: an empty list shows the empty state', async () => {
    show([]);
    expect(await screen.findByText('Je hebt nog geen klanten.')).toBeTruthy();
  });

  test('customers/AC-14: an empty email is shown as a dash', async () => {
    show([{ ...ADA, email: null }]);
    const row = (await screen.findByText('Ada Lovelace')).closest('tr');
    if (row === null) throw new Error('no row');
    expect(within(row).getByText('—')).toBeTruthy();
  });
});

describe('customers/AC-14: validation in the form, no request goes out', () => {
  test('customers/AC-14: an empty name shows "Vul een naam in." and sends nothing', async () => {
    const writes = show();
    const { dialog } = await openCreateDialog();

    submit(dialog);

    expect(await within(dialog).findByText('Vul een naam in.')).toBeTruthy();
    expect(writes).toStrictEqual([]);
  });

  test('customers/AC-14: a blank name shows "Vul een naam in." and sends nothing', async () => {
    const writes = show();
    const { dialog, name } = await openCreateDialog();
    type(name, '    ');

    submit(dialog);

    expect(await within(dialog).findByText('Vul een naam in.')).toBeTruthy();
    expect(writes).toStrictEqual([]);
  });

  test('customers/AC-14: a name of 201 characters shows "De naam mag maximaal 200 tekens zijn." and sends nothing', async () => {
    const writes = show();
    const { dialog, name } = await openCreateDialog();
    type(name, 'a'.repeat(CUSTOMER_LIMITS.maxNameLength + 1));

    submit(dialog);

    expect(await within(dialog).findByText('De naam mag maximaal 200 tekens zijn.')).toBeTruthy();
    expect(writes).toStrictEqual([]);
  });

  test('customers/AC-14: an invalid email shows "Vul een geldig e-mailadres in." and sends nothing', async () => {
    const writes = show();
    const { dialog, name, email } = await openCreateDialog();
    type(name, 'Ada');
    type(email, 'not-an-email');

    submit(dialog);

    expect(await within(dialog).findByText('Vul een geldig e-mailadres in.')).toBeTruthy();
    expect(writes).toStrictEqual([]);
  });

  test('customers/AC-14: a note of 2001 characters shows "De notitie mag maximaal 2000 tekens zijn." and sends nothing', async () => {
    const writes = show();
    const { dialog, name, note } = await openCreateDialog();
    type(name, 'Ada');
    type(note, 'a'.repeat(CUSTOMER_LIMITS.maxNoteLength + 1));

    submit(dialog);

    expect(await within(dialog).findByText('De notitie mag maximaal 2000 tekens zijn.')).toBeTruthy();
    expect(writes).toStrictEqual([]);
  });
});

describe('customers/AC-14: what goes out when the form is valid', () => {
  test('customers/AC-14: an empty email and an empty note are sent as null', async () => {
    const writes = show();
    const { dialog, name } = await openCreateDialog();
    type(name, 'Grace Hopper');

    submit(dialog);

    await waitFor(() => {
      expect(writes).toHaveLength(1);
    });
    expect(writes[0]?.method).toBe('POST');
    expect(writes[0]?.url).toMatch(/\/api\/customers$/);
    expect(writes[0]?.body).toStrictEqual({ name: 'Grace Hopper', email: null, note: null });
  });

  test('customers/AC-14: a blank email and a blank note are sent as null too, and the values are trimmed', async () => {
    const writes = show();
    const { dialog, name, email, note } = await openCreateDialog();
    type(name, '  Grace Hopper  ');
    type(email, '   ');
    type(note, '  \n ');

    submit(dialog);

    await waitFor(() => {
      expect(writes).toHaveLength(1);
    });
    expect(writes[0]?.body).toStrictEqual({ name: 'Grace Hopper', email: null, note: null });
  });

  test('customers/AC-14: a filled form is sent with the three fields', async () => {
    const writes = show();
    const { dialog, name, email, note } = await openCreateDialog();
    type(name, 'Grace Hopper');
    type(email, 'grace@example.com');
    type(note, 'Compiler pioneer');

    submit(dialog);

    await waitFor(() => {
      expect(writes).toHaveLength(1);
    });
    expect(writes[0]?.body).toStrictEqual({
      name: 'Grace Hopper',
      email: 'grace@example.com',
      note: 'Compiler pioneer',
    });
  });

  test('customers/AC-14: edit opens the same dialog prefilled; clearing email and note sends null with the id in the path', async () => {
    const writes = show();
    const row = (await screen.findByText('Ada Lovelace')).closest('tr');
    if (row === null) throw new Error('no row');
    fireEvent.click(within(row).getByRole('button', { name: 'Bewerken' }));
    const dialog = await screen.findByRole('dialog', { name: 'Klant bewerken' });
    const name = within(dialog).getByLabelText<HTMLInputElement>('Naam');
    const email = within(dialog).getByLabelText<HTMLInputElement>('E-mailadres (optioneel)');
    const note = within(dialog).getByLabelText<HTMLTextAreaElement>('Notitie (optioneel)');
    expect([name.value, email.value, note.value]).toStrictEqual([
      'Ada Lovelace',
      'ada@example.com',
      'First programmer',
    ]);

    type(email, '');
    type(note, '');
    submit(dialog);

    await waitFor(() => {
      expect(writes).toHaveLength(1);
    });
    expect(writes[0]?.method).toBe('PATCH');
    expect(writes[0]?.url).toMatch(new RegExp(`/api/customers/${ADA.id}$`));
    expect(writes[0]?.body).toStrictEqual({ name: 'Ada Lovelace', email: null, note: null });
  });
});

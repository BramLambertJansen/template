import { QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from 'vitest';
import { format } from '#core/web/lib/format.ts';
import { createQueryClient } from '#core/web/lib/query.ts';
import { ErrorTextsProvider } from '#core/web/ui/error-texts.tsx';
import { ToastProvider } from '#core/web/ui/toast.tsx';
import { errorTexts } from '#web/copy/errors.ts';
import { createAppRouter } from '#web/lib/router.ts';

// Spec customers (AC-14 to AC-17): /klanten with a mocked API (the real flow is in e2e/customers.spec.ts). jsdom does not
// know showModal and close; the stubs only open and close, like in the files page test.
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
const customer = (suffix: string, fields: Omit<Customer, 'id' | 'createdAt'>): Customer => ({
  id: `00000000-0000-4000-8000-0000000000${suffix}`,
  ...fields,
  createdAt: '2026-12-01T10:00:00Z',
});
const JANSEN = customer('0a', { name: 'Jansen BV', email: 'info@jansen.test', note: 'Belt op maandag' });
const DE_VRIES = customer('0b', { name: 'De Vries & Zn', email: null, note: null });
const BAKKER = customer('0c', { name: 'Bakker', email: 'bakker@bakker.test', note: null });
const NEW_ID = '00000000-0000-4000-8000-0000000000ff';

interface Call {
  readonly method: string;
  readonly url: string;
  readonly body: unknown;
}

function reply(status: number, body: unknown): Promise<Response> {
  return Promise.resolve(new Response(JSON.stringify(body), { status }));
}

// items: the first page; more: the page after nextCursor 'c2' (none: no next page); patchNotFound: the update answers
// NOT_FOUND (the customer was deleted in another tab). A create, update and delete change the mocked list, so the
// refetch shows the result.
function show({
  items = [JANSEN, DE_VRIES],
  more,
  patchNotFound = false,
}: { items?: readonly Customer[]; more?: readonly Customer[]; patchNotFound?: boolean } = {}) {
  let current = [...items];
  const calls: Call[] = [];
  vi.stubGlobal('fetch', (input: string, init: RequestInit = {}) => {
    const method = init.method ?? 'GET';
    const body: unknown = typeof init.body === 'string' ? JSON.parse(init.body) : undefined;
    calls.push({ method, url: input, body });
    if (input.endsWith('/api/me')) {
      return reply(200, { id: 'u1', name: 'Anna de Vries', email: 'a@x.test', role: 'user' });
    }
    if (method === 'POST') {
      current = [{ ...JANSEN, id: NEW_ID, name: 'Nieuwe klant' }, ...current];
      return reply(200, { id: NEW_ID });
    }
    if (method === 'PATCH') {
      return patchNotFound ? reply(404, { code: 'NOT_FOUND', requestId: 'req-nf' }) : reply(200, null);
    }
    if (method === 'DELETE') {
      current = current.filter((entry) => !input.endsWith(entry.id));
      return reply(200, null);
    }
    if (input.includes('cursor=')) return reply(200, { items: more ?? [], nextCursor: null });
    return reply(200, { items: current, nextCursor: more === undefined ? null : 'c2' });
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
  return {
    calls,
    writes: (method: string) => calls.filter((call) => call.method === method),
    lists: () => calls.filter((call) => call.method === 'GET' && /\/api\/customers(\?|$)/.test(call.url)),
  };
}

// Waits with expect, so an element that never shows up fails as an assertion (not as a TestingLibraryElementError).
async function eventually<T extends HTMLElement>(query: () => T | null, what: string): Promise<T> {
  await waitFor(() => {
    expect(query(), `${what} is on the page`).not.toBeNull();
  });
  const found = query();
  if (found === null) throw new Error(`${what} disappeared again`);
  return found;
}
const byText = (text: string, scope: Pick<typeof screen, 'queryByText'> = screen) =>
  eventually(() => scope.queryByText(text), `text "${text}"`);
const byRole = (role: string, options?: Parameters<typeof screen.queryByRole>[1]) =>
  eventually(() => screen.queryByRole(role, options), `${role} ${JSON.stringify(options ?? {})}`);

async function rowOf(name: string) {
  const cell = await byText(name);
  const row = cell.closest('tr');
  if (row === null) throw new Error(`no row for ${name}`);
  return within(row);
}

const field = (dialog: HTMLElement, label: RegExp) => within(dialog).getByLabelText(label);
const type = (element: HTMLElement, value: string) => {
  fireEvent.change(element, { target: { value } });
};

async function openCreateDialog() {
  fireEvent.click(await byRole('button', { name: 'Klant toevoegen' }));
  return byRole('dialog', { name: 'Klant toevoegen' });
}

async function openEditDialog(name: string) {
  fireEvent.click((await rowOf(name)).getByRole('button', { name: 'Bewerken' }));
  return byRole('dialog', { name: 'Klant bewerken' });
}

describe('customers/AC-14: the page', () => {
  test('customers/AC-14: title, the button "Klant toevoegen" and a table with the columns Naam, E-mailadres and Toegevoegd op', async () => {
    show();

    expect((await byRole('heading', { level: 1 })).textContent).toBe('Klanten');
    expect(screen.getByRole('button', { name: 'Klant toevoegen' })).toBeDefined();
    await byRole('table');
    const headers = screen.getAllByRole('columnheader').map((header) => header.textContent);
    expect(headers).toEqual(expect.arrayContaining(['Naam', 'E-mailadres', 'Toegevoegd op']));
    expect(headers).not.toContain('Notitie');
  });

  test('customers/AC-14: a row shows name, email and the creation date; a customer without email shows "—"; the note is no column', async () => {
    show();

    const withEmail = await rowOf('Jansen BV');
    expect(withEmail.getByText('info@jansen.test')).toBeDefined();
    expect(withEmail.getByText(format.date(JANSEN.createdAt))).toBeDefined();
    expect(withEmail.queryByText('Belt op maandag')).toBeNull();
    const withoutEmail = await rowOf('De Vries & Zn');
    expect(withoutEmail.getByText('—')).toBeDefined();
    expect(withoutEmail.queryByText('info@jansen.test')).toBeNull();
  });

  test('customers/AC-14: with a next page there is "Meer laden", which fetches the next page with the cursor and keeps the rows', async () => {
    const page = show({ more: [BAKKER] });
    await rowOf('Jansen BV');

    fireEvent.click(screen.getByRole('button', { name: 'Meer laden' }));

    expect(await byText('Bakker')).toBeDefined();
    expect(screen.getByText('Jansen BV')).toBeDefined();
    expect(page.calls.some((call) => call.url.includes('cursor=c2'))).toBe(true);
    expect(screen.queryByRole('button', { name: 'Meer laden' })).toBeNull();
  });

  test('customers/AC-14: without a next page there is no "Meer laden"', async () => {
    show();
    await rowOf('Jansen BV');

    expect(screen.queryByRole('button', { name: 'Meer laden' })).toBeNull();
  });

  test('customers/AC-14: without customers the page shows "Je hebt nog geen klanten." and still the button "Klant toevoegen"', async () => {
    show({ items: [] });

    expect(await byText('Je hebt nog geen klanten.')).toBeDefined();
    expect(screen.getByRole('button', { name: 'Klant toevoegen' })).toBeDefined();
    expect(screen.queryByRole('table')).toBeNull();
  });
});

describe('customers/AC-15: create', () => {
  test('customers/AC-15: Naam, E-mailadres and Notitie are sent, the toast "Klant toegevoegd." shows, the dialog closes and the list is fetched again', async () => {
    const page = show();
    await rowOf('Jansen BV');
    const before = page.lists().length;
    const dialog = await openCreateDialog();

    type(field(dialog, /^Naam/), 'Bakker Beheer');
    type(field(dialog, /^E-mailadres/), 'info@bakker.test');
    type(field(dialog, /^Notitie/), 'Bel dinsdag');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Toevoegen' }));

    expect(await byText('Klant toegevoegd.')).toBeDefined();
    expect(page.writes('POST')).toHaveLength(1);
    expect(page.writes('POST')[0]?.url).toBe('/api/customers');
    expect(page.writes('POST')[0]?.body).toStrictEqual({
      name: 'Bakker Beheer',
      email: 'info@bakker.test',
      note: 'Bel dinsdag',
    });
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Klant toevoegen' })).toBeNull();
    });
    await waitFor(() => {
      expect(page.lists().length).toBeGreaterThan(before);
    });
    expect(await byText('Nieuwe klant')).toBeDefined();
  });

  test('customers/AC-15: an empty email and note are sent as null', async () => {
    const page = show();
    const dialog = await openCreateDialog();

    type(field(dialog, /^Naam/), 'Alleen naam');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Toevoegen' }));

    await byText('Klant toegevoegd.');
    expect(page.writes('POST')[0]?.body).toStrictEqual({ name: 'Alleen naam', email: null, note: null });
  });

  test('customers/AC-15: an empty name shows "Vul een naam in." at the field and sends nothing', async () => {
    const page = show();
    const dialog = await openCreateDialog();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Toevoegen' }));

    expect(await byText('Vul een naam in.', within(dialog))).toBeDefined();
    expect(page.writes('POST')).toHaveLength(0);
    expect(dialog.hasAttribute('open')).toBe(true);
    expect(screen.queryByText('Klant toegevoegd.')).toBeNull();
  });

  test('customers/AC-15: an invalid email shows "Vul een geldig e-mailadres in." at the field and sends nothing', async () => {
    const page = show();
    const dialog = await openCreateDialog();

    type(field(dialog, /^Naam/), 'Bakker');
    type(field(dialog, /^E-mailadres/), 'geen-adres');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Toevoegen' }));

    expect(await byText('Vul een geldig e-mailadres in.', within(dialog))).toBeDefined();
    expect(page.writes('POST')).toHaveLength(0);
    expect(within(dialog).queryByText('Vul een naam in.')).toBeNull();
  });

  test('customers/AC-15: "Annuleren" closes the dialog without a request, and the next opening is an empty form', async () => {
    const page = show();
    await rowOf('Jansen BV');
    const dialog = await openCreateDialog();
    type(field(dialog, /^Naam/), 'Half ingevuld');

    fireEvent.click(within(dialog).getByRole('button', { name: 'Annuleren' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Klant toevoegen' })).toBeNull();
    });
    const again = await openCreateDialog();

    expect(page.writes('POST')).toHaveLength(0);
    expect(field(again, /^Naam/)).toHaveProperty('value', '');
  });
});

describe('customers/AC-16: edit', () => {
  test('customers/AC-16: the dialog "Klant bewerken" shows the current name, email and note', async () => {
    show();

    const dialog = await openEditDialog('Jansen BV');

    expect(field(dialog, /^Naam/)).toHaveProperty('value', 'Jansen BV');
    expect(field(dialog, /^E-mailadres/)).toHaveProperty('value', 'info@jansen.test');
    expect(field(dialog, /^Notitie/)).toHaveProperty('value', 'Belt op maandag');
  });

  test('customers/AC-16: after a change and "Opslaan" the update request carries the fields, emptying the email sends null, the toast "Klant opgeslagen." shows and the list is fetched again', async () => {
    const page = show();
    const dialog = await openEditDialog('Jansen BV');
    const before = page.lists().length;

    type(field(dialog, /^Naam/), 'Jansen Holding');
    type(field(dialog, /^E-mailadres/), '');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Opslaan' }));

    expect(await byText('Klant opgeslagen.')).toBeDefined();
    expect(page.writes('PATCH')).toHaveLength(1);
    expect(page.writes('PATCH')[0]?.url).toBe(`/api/customers/${JANSEN.id}`);
    expect(page.writes('PATCH')[0]?.body).toMatchObject({ name: 'Jansen Holding', email: null });
    await waitFor(() => {
      expect(page.lists().length).toBeGreaterThan(before);
    });
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Klant bewerken' })).toBeNull();
    });
  });

  test('customers/AC-16: a note change is sent too', async () => {
    const page = show();
    const dialog = await openEditDialog('Jansen BV');

    type(field(dialog, /^Notitie/), 'Nieuwe notitie');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Opslaan' }));

    await byText('Klant opgeslagen.');
    expect(page.writes('PATCH')[0]?.body).toMatchObject({ note: 'Nieuwe notitie' });
  });

  test('customers/AC-16: when the update answers NOT_FOUND the dialog stays open and shows the error text of NOT_FOUND', async () => {
    const page = show({ patchNotFound: true });
    const dialog = await openEditDialog('Jansen BV');

    type(field(dialog, /^Naam/), 'Te laat');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Opslaan' }));

    expect(await byText(errorTexts.NOT_FOUND, within(dialog))).toBeDefined();
    expect(dialog.hasAttribute('open')).toBe(true);
    expect(page.writes('PATCH')).toHaveLength(1);
    expect(screen.queryByText('Klant opgeslagen.')).toBeNull();
  });

  test('customers/AC-16: an empty name in the edit dialog shows "Vul een naam in." and sends nothing', async () => {
    const page = show();
    const dialog = await openEditDialog('Jansen BV');

    type(field(dialog, /^Naam/), '');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Opslaan' }));

    expect(await byText('Vul een naam in.', within(dialog))).toBeDefined();
    expect(page.writes('PATCH')).toHaveLength(0);
  });
});

describe('customers/AC-17: delete', () => {
  const deleteDialog = () => byRole('alertdialog', { name: 'Klant verwijderen?' });

  test('customers/AC-17: "Verwijderen" opens "Klant verwijderen?" with the name in the description, and "Annuleren" sends nothing', async () => {
    const page = show();
    fireEvent.click((await rowOf('Jansen BV')).getByRole('button', { name: 'Verwijderen' }));

    const dialog = await deleteDialog();
    expect(
      within(dialog).getByText('"Jansen BV" wordt definitief verwijderd. Dit kan niet ongedaan worden gemaakt.'),
    ).toBeDefined();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Annuleren' }));

    await waitFor(() => {
      expect(screen.queryByRole('alertdialog', { name: 'Klant verwijderen?' })).toBeNull();
    });
    expect(page.writes('DELETE')).toHaveLength(0);
    expect(screen.getByText('Jansen BV')).toBeDefined();
    expect(screen.queryByText('Klant verwijderd.')).toBeNull();
  });

  test('customers/AC-17: confirming sends the delete request, shows "Klant verwijderd." and puts the focus on the table', async () => {
    const page = show();
    fireEvent.click((await rowOf('Jansen BV')).getByRole('button', { name: 'Verwijderen' }));
    const dialog = await deleteDialog();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Verwijderen' }));

    expect(await byText('Klant verwijderd.')).toBeDefined();
    expect(page.writes('DELETE')).toHaveLength(1);
    expect(page.writes('DELETE')[0]?.url).toBe(`/api/customers/${JANSEN.id}`);
    await waitFor(() => {
      expect(screen.queryByText('Jansen BV')).toBeNull();
    });
    await waitFor(() => {
      expect(document.activeElement?.getAttribute('role')).toBe('region');
    });
    expect(document.activeElement?.contains(screen.getByRole('table'))).toBe(true);
  });

  test('customers/AC-17: deleting the last customer puts the focus on the empty state', async () => {
    const page = show({ items: [JANSEN] });
    fireEvent.click((await rowOf('Jansen BV')).getByRole('button', { name: 'Verwijderen' }));
    const dialog = await deleteDialog();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Verwijderen' }));

    expect(await byText('Klant verwijderd.')).toBeDefined();
    expect(page.writes('DELETE')).toHaveLength(1);
    await byText('Je hebt nog geen klanten.');
    await waitFor(() => {
      expect(document.activeElement?.textContent).toContain('Je hebt nog geen klanten.');
    });
  });
});

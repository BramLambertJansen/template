import { onlineManager } from '@tanstack/react-query';
import { act, fireEvent, screen, within } from '@testing-library/react';
import { describe, expect, test, vi } from 'vitest';
import { uiTexts } from '../copy/ui.ts';
import { accountTexts, accountTextSets } from '../copy/account.ts';
import { coreErrorTexts } from '../copy/errors.ts';
import {
  advance,
  advanceUntil,
  createServer,
  emit,
  ENDED,
  EXPIRED,
  GET_ME,
  held,
  IDLE,
  json,
  KEY,
  ME,
  parsedHref,
  press,
  renderIdle,
  SIGN_OUT,
  START,
  setupIdleHarness,
  type Server,
} from './testing.tsx';

setupIdleHarness();

const texts = accountTexts.idleSignOut;
const WARNING_AT = IDLE - 120;
const warning = () => screen.queryByRole('alertdialog', { name: texts.title });
const stored = () => localStorage.getItem(KEY);
const keyNow = () => `${String(Date.now())}:${String(IDLE)}`;

async function openWarning() {
  const server = createServer();
  const rendered = await renderIdle();
  await advance(WARNING_AT + 5);
  expect(warning(), 'the warning is open').not.toBeNull();
  return { server, ...rendered };
}

const field = () => screen.getByRole('textbox', { name: 'Veld' });

describe('what counts as input', () => {
  test.each([
    ['keydown', () => fireEvent.keyDown(field(), { key: 'a' })],
    ['input', () => fireEvent.input(field(), { target: { value: 'x' } })],
    ['pointerdown', () => fireEvent.pointerDown(field())],
    ['click', () => fireEvent.click(field())],
    ['wheel', () => fireEvent.wheel(field())],
  ])('idle-sign-out/AC-20: %s counts as input', async (_name, fire) => {
    createServer();
    await renderIdle();
    await advance(600);

    fire();
    await advance(0);

    expect(stored()).toBe(keyNow());
  });

  test.each([
    ['mousemove', () => fireEvent.mouseMove(field())],
    ['focus', () => fireEvent.focus(window)],
    ['a repeated keydown', () => fireEvent.keyDown(field(), { key: 'a', repeat: true })],
  ])('idle-sign-out/AC-20: %s does not count as input', async (_name, fire) => {
    createServer();
    await renderIdle();
    await advance(600);

    fire();
    await advance(5);

    expect(stored()).toBe(`${String(START)}:${String(IDLE)}`);
  });

  test('idle-sign-out/AC-20: a refetch does not count as input', async () => {
    const server = createServer();
    const { client } = await renderIdle();
    await advance(600);
    server.clear();

    await client.refetchQueries({ queryKey: ['me'] });
    await advance(5);

    expect(server.count(GET_ME)).toBeGreaterThan(0);
    expect(stored()).toBe(`${String(START)}:${String(IDLE)}`);
  });
});

describe('the warning', () => {
  test('idle-sign-out/AC-21: an alertdialog with the time of A + I, the focus on staying and a text that stands still', async () => {
    await openWarning();

    const dialog = screen.getByRole('alertdialog', { name: texts.title });
    expect(within(dialog).getByText(texts.description('13:30'))).toBeDefined();
    expect(accountTextSets.nl.idleSignOut.description('13:30')).toBe(
      'Je wordt om 13:30 automatisch uitgelogd, omdat je een tijd niets hebt gedaan. Wat je nog niet hebt opgeslagen, gaat dan verloren.',
    );
    expect(within(dialog).getByRole('button', { name: accountTexts.idleSignOut.signOut })).toBeDefined();
    expect(within(dialog).getByRole('button', { name: uiTexts.close })).toBeDefined();
    expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: accountTexts.idleSignOut.stay }));
    const before = dialog.textContent;
    await advance(60);
    expect(dialog.textContent).toBe(before);
  });

  // Staying: the warning closes, /me goes out at once and a full idle time starts.
  async function expectStayed(server: Server) {
    expect(warning()).toBeNull();
    expect(server.count(GET_ME)).toBe(1);
    expect(stored()).toBe(keyNow());
    await advance(WARNING_AT - 1);
    expect(warning()).toBeNull();
    await advance(6);
    expect(warning()).not.toBeNull();
  }

  test('idle-sign-out/AC-22: "Ingelogd blijven" closes the warning, reports at once and starts a full idle time', async () => {
    const { server } = await openWarning();
    server.clear();

    await press(texts.stay);

    await expectStayed(server);
  });

  test('idle-sign-out/AC-23: Escape does the same as "Ingelogd blijven"', async () => {
    const { server } = await openWarning();
    const dialog = screen.getByRole<HTMLDialogElement>('alertdialog', { name: texts.title });
    server.clear();

    // What a browser does on Escape: keydown, cancel and, unless either was cancelled, close.
    const keyAllowed = fireEvent.keyDown(dialog, { key: 'Escape' });
    const cancelAllowed = fireEvent(dialog, new Event('cancel', { cancelable: true }));
    expect(keyAllowed && cancelAllowed).toBe(true);
    act(() => {
      dialog.close();
    });
    await advance(0);

    await expectStayed(server);
  });

  test('idle-sign-out/AC-37: "Sluiten" does the same as "Ingelogd blijven"', async () => {
    const { server } = await openWarning();
    server.clear();

    await press(uiTexts.close);

    await expectStayed(server);
  });

  test('idle-sign-out/AC-24: newer input of another tab closes the warning, without an own A and without a report', async () => {
    const server = createServer();
    // Reports fail, so they are retried every R: then none is due just after an attempt, and only the closing could send.
    server.on(GET_ME, () => json(500, { code: 'INTERNAL_ERROR', requestId: 'r1' }));
    await renderIdle();
    await advance(WARNING_AT + 5);
    expect(warning()).not.toBeNull();
    expect(Date.now() - (server.lastAt(GET_ME) ?? 0)).toBeLessThan(150_000);
    server.clear();
    const theirs = `${String(Date.now() - 1000)}:${String(IDLE)}`;
    localStorage.setItem(KEY, theirs);

    await emit(window, new StorageEvent('storage', { key: KEY, newValue: theirs }));

    expect(warning()).toBeNull();
    expect(stored()).toBe(theirs);
    expect(server.count(GET_ME)).toBe(0);
  });
});

describe('"Uitloggen" in the warning', () => {
  async function refused() {
    const rendered = await openWarning();
    rendered.server.on(SIGN_OUT, () => json(500, { message: 'boom' }));
    await press(texts.signOut);
    await advanceUntil(() => screen.queryByText(coreErrorTexts.INTERNAL_ERROR) !== null, 3);
    return rendered;
  }

  test('idle-sign-out/AC-25: a refusal keeps the warning open with the error text inside it', async () => {
    const { server, loadPage } = await refused();

    const dialog = screen.getByRole('alertdialog', { name: texts.title });
    expect(within(dialog).getByText(coreErrorTexts.INTERNAL_ERROR)).toBeDefined();
    expect(screen.getAllByText(coreErrorTexts.INTERNAL_ERROR)).toHaveLength(1);
    expect(server.count(SIGN_OUT)).toBe(1);
    expect(loadPage).not.toHaveBeenCalled();
  });

  test('idle-sign-out/AC-38: after that refusal the tab leaves at I like any other', async () => {
    const { server, loadPage } = await refused();
    expect(server.count(SIGN_OUT)).toBe(1);

    await advance(130);

    expect(server.count(SIGN_OUT)).toBe(2);
    expect(loadPage).toHaveBeenCalledTimes(1);
    expect(parsedHref(loadPage.mock.calls[0]?.[0])).toStrictEqual(EXPIRED);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(ENDED);
  });

  test('idle-sign-out/AC-54: a late answer to "Uitloggen" causes no second page load and no other address', async () => {
    const { server, loadPage, navigate } = await openWarning();
    const manual = held();
    const leaving = held();
    server.on(SIGN_OUT, manual.reply);
    await press(texts.signOut);
    server.on(SIGN_OUT, leaving.reply);
    await advanceUntil(() => server.count(SIGN_OUT) === 2, 130);
    expect(server.count(SIGN_OUT)).toBe(2);

    manual.answer(200, { success: true });
    await advance(0);
    expect(loadPage).not.toHaveBeenCalled();
    leaving.answer(200, { success: true });
    await advance(1);

    expect(loadPage).toHaveBeenCalledTimes(1);
    expect(parsedHref(loadPage.mock.calls[0]?.[0])).toStrictEqual(EXPIRED);
    expect(navigate).not.toHaveBeenCalled();
  });
});

describe('"Uitloggen" in the warning that succeeds', () => {
  async function pressSignOut() {
    const rendered = await openWarning();
    const signOut = held();
    rendered.server.on(SIGN_OUT, signOut.reply);
    rendered.server.clear();
    await press(texts.signOut);
    await advance(0);
    return { signOut, ...rendered };
  }

  // "Bezig…", both buttons and closing off, and Escape does nothing.
  async function expectBusy(server: Server) {
    const dialog = screen.getByRole<HTMLDialogElement>('alertdialog', { name: texts.title });
    const busy = within(dialog).getByRole('button', { name: uiTexts.busy });
    const stay = within(dialog).getByRole<HTMLButtonElement>('button', { name: texts.stay });
    expect(busy.textContent).toBe(uiTexts.busy);
    expect(busy.getAttribute('aria-disabled')).toBe('true');
    expect(stay.disabled).toBe(true);
    const before = stored();

    fireEvent.click(busy);
    fireEvent.click(stay);
    expect(fireEvent.keyDown(dialog, { key: 'Escape' })).toBe(false);
    expect(fireEvent(dialog, new Event('cancel', { cancelable: true }))).toBe(false);
    // A browser that closes it anyway.
    act(() => {
      dialog.close();
    });
    await advance(0);

    expect(warning()).not.toBeNull();
    expect(dialog.open).toBe(true);
    expect(stored()).toBe(before);
    expect(server.calls()).toStrictEqual([SIGN_OUT]);
  }

  test('idle-sign-out/AC-63: one sign-out, one page load of the sign-in screen, and busy until and after it', async () => {
    const { server, signOut, loadPage, navigate } = await pressSignOut();
    await expectBusy(server);
    expect(loadPage).not.toHaveBeenCalled();

    signOut.answer(200, { success: true });
    await advance(1);

    expect(loadPage).toHaveBeenCalledTimes(1);
    expect(parsedHref(loadPage.mock.calls[0]?.[0])).toStrictEqual({ path: '/login', search: {} });
    await expectBusy(server);
    await advance(130);
    expect(loadPage).toHaveBeenCalledTimes(1);
    expect(server.calls()).toStrictEqual([SIGN_OUT]);
    expect(navigate).not.toHaveBeenCalled();
  });

  test('idle-sign-out/AC-64: without network after the success only the text stays, and the page loads at online', async () => {
    const { signOut, client, loadPage } = await pressSignOut();
    const onLine = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    await emit(window, new Event('offline'));

    signOut.answer(200, { success: true });
    await advance(10);

    expect(document.body.textContent).toBe(ENDED);
    expect(client.getQueryCache().getAll()).toStrictEqual([]);
    expect(client.getMutationCache().getAll()).toStrictEqual([]);
    expect(loadPage).not.toHaveBeenCalled();

    onLine.mockReturnValue(true);
    await emit(window, new Event('online'));
    await advance(10);
    await emit(window, new Event('online'));

    expect(loadPage).toHaveBeenCalledTimes(1);
    expect(parsedHref(loadPage.mock.calls[0]?.[0])).toStrictEqual({ path: '/login', search: {} });
  });
});

describe('"Uitloggen" in the warning while offline', () => {
  test('idle-sign-out/AC-67: the error text shows in the warning at once, and no sign-out goes out at online', async () => {
    const { server, loadPage } = await openWarning();
    const onLine = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const offline = () => Promise.reject(new TypeError('Failed to fetch'));
    server.on(SIGN_OUT, offline);
    server.on(GET_ME, offline);
    await emit(window, new Event('offline'));
    expect(onlineManager.isOnline()).toBe(false);

    await press(texts.signOut);
    await advance(1);

    // Soft, so that the part about `online` is checked as well.
    const dialog = screen.getByRole('alertdialog', { name: texts.title });
    expect.soft(within(dialog).queryByText(coreErrorTexts.INTERNAL_ERROR), 'the error text at once').not.toBeNull();

    server.on(SIGN_OUT, () => json(200, { success: true }));
    server.on(GET_ME, () => json(200, ME));
    server.clear();
    onLine.mockReturnValue(true);
    await emit(window, new Event('online'));
    await advance(10);

    expect(onlineManager.isOnline()).toBe(true);
    expect(server.count(SIGN_OUT), 'sign-outs sent at online').toBe(0);
    expect(loadPage).not.toHaveBeenCalled();
  });
});

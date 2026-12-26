import { describe, expect, test, vi } from 'vitest';
import { accountTexts } from '../copy/account.ts';
import {
  advance,
  createServer,
  emit,
  GET_ME,
  held,
  IDLE,
  json,
  KEY,
  ME,
  press,
  renderIdle,
  SIGN_OUT,
  setupIdleHarness,
  type RenderOptions,
} from './testing.tsx';

setupIdleHarness();

// Spec idle-sign-out (#1657): another window signed out or signed in, which removes the key of the idle clock.
// Requests are counted well within the refresh time (150 s) after the report of the mount, so no ordinary report is due.
const OTHER = { ...ME, id: 'b2', name: 'Cas', email: 'cas@example.test' };
const FAILED = () => json(500, { code: 'INTERNAL_ERROR', requestId: 'r1' });
const stored = () => localStorage.getItem(KEY);

async function show(options?: RenderOptions) {
  const server = createServer();
  const rendered = await renderIdle(options);
  await advance(1);
  rendered.client.setQueryData(['files'], 'files of Bea');
  server.clear();
  return { server, ...rendered };
}

async function removeKey(): Promise<void> {
  localStorage.removeItem(KEY);
  await emit(window, new StorageEvent('storage', { key: KEY, newValue: null }));
}

describe('another window signed out or signed in', () => {
  test('the key disappears in another window while another user is signed in: this window asks /me at once and drops the cached data of the previous user', async () => {
    const { server, client } = await show();
    server.on(GET_ME, () => json(200, OTHER));

    await removeKey();

    expect(server.calls()).toStrictEqual([GET_ME]);
    expect(client.getQueryData(['files'])).toBeUndefined();
    expect(client.getQueryData(['me'])).toStrictEqual(OTHER);
  });

  test('all of localStorage is cleared in another window: this window asks /me at once', async () => {
    const { server } = await show();

    localStorage.clear();
    await emit(window, new StorageEvent('storage', { key: null }));

    expect(server.calls()).toStrictEqual([GET_ME]);
  });

  test('/me fails with 500 or no network after the signal: this window asks again at every check of 5 seconds until there is an answer, then stops', async () => {
    const { server } = await show();
    server.on(GET_ME, FAILED);

    await removeKey();
    expect(server.count(GET_ME)).toBe(1);
    await advance(5);
    expect(server.count(GET_ME)).toBe(2);
    server.on(GET_ME, () => Promise.reject(new TypeError('Failed to fetch')));
    await advance(5);
    expect(server.count(GET_ME)).toBe(3);
    await advance(5);
    expect(server.count(GET_ME)).toBe(4);
    server.on(GET_ME, () => json(200, ME));
    await advance(5);
    expect(server.count(GET_ME)).toBe(5);

    await advance(30);

    expect(server.count(GET_ME)).toBe(5);
  });

  test('/me answers 401 or 403 after the signal: the existing way out takes over and this window stops asking', async () => {
    const onUnauthenticated = vi.fn();
    const { server, client } = await show({ queryConfig: { onUnauthenticated } });
    server.on(GET_ME, () => json(401, { code: 'UNAUTHENTICATED', requestId: 'r1' }));

    await removeKey();
    await advance(30);

    // The request of the signal and the one of meQuery, whose error takes this window to the sign-in screen.
    expect(server.calls()).toStrictEqual([GET_ME, GET_ME]);
    expect(onUnauthenticated).toHaveBeenCalledOnce();

    server.on(GET_ME, () => json(403, { code: 'MFA_REQUIRED', requestId: 'r2' }));
    server.clear();
    await emit(window, new StorageEvent('storage', { key: KEY, newValue: null }));
    await advance(30);

    expect(server.calls()).toStrictEqual([GET_ME, GET_ME]);
    expect(client.getQueryState(['me'])?.error).toMatchObject({ code: 'MFA_REQUIRED' });
  });

  test('the server refuses after the signal and the request of the way out fails: this window still asks again', async () => {
    const { server, client } = await show();
    const replies = [
      () => json(401, { code: 'UNAUTHENTICATED', requestId: 'r1' }),
      () => json(429, { code: 'RATE_LIMITED', requestId: 'r2' }),
    ];
    server.on(GET_ME, () => (replies.shift() ?? (() => json(200, OTHER)))());

    await removeKey();
    expect(server.calls()).toStrictEqual([GET_ME, GET_ME]);
    expect(client.getQueryData(['me'])).toStrictEqual(ME);
    await advance(5);

    expect(server.count(GET_ME)).toBe(3);
    expect(client.getQueryData(['me'])).toStrictEqual(OTHER);
    expect(client.getQueryData(['files'])).toBeUndefined();
  });

  test('a report sent before the signal is answered after it and the request of the signal fails: this window still asks again', async () => {
    const server = createServer();
    const report = held();
    server.on(GET_ME, report.reply);
    await renderIdle();
    await advance(1);
    expect(server.count(GET_ME)).toBe(1);
    server.on(GET_ME, FAILED);

    await removeKey();
    expect(server.count(GET_ME)).toBe(2);
    report.answer(200, ME);
    await advance(5);

    expect(server.count(GET_ME)).toBe(3);
  });

  test('a late answer to an older report does not open the question again', async () => {
    const server = createServer();
    const report = held();
    server.on(GET_ME, report.reply);
    await renderIdle();
    await advance(1);
    server.on(GET_ME, () => json(200, ME));
    await removeKey();
    server.clear();

    report.answer(200, ME);
    await advance(10);

    expect(server.calls()).toStrictEqual([]);
  });

  test('once the signed-in screens are gone a signal asks nothing', async () => {
    const { server, leaveScreens } = await show();
    leaveScreens();
    await advance(0);
    server.clear();

    await removeKey();

    expect(server.calls()).toStrictEqual([]);
  });

  test('the key only gets a newer time, or another key disappears: no extra request to /me', async () => {
    const { server } = await show();
    const newer = `${String(Date.now())}:${String(IDLE)}`;
    localStorage.setItem(KEY, newer);

    await emit(window, new StorageEvent('storage', { key: KEY, newValue: newer }));
    await emit(window, new StorageEvent('storage', { key: 'theme', newValue: null }));
    await advance(10);

    expect(server.calls()).toStrictEqual([]);
  });

  test('the same user is still signed in after the signal: the cached data stays', async () => {
    const { server, client } = await show();

    await removeKey();

    expect(server.calls()).toStrictEqual([GET_ME]);
    expect(client.getQueryData(['files'])).toBe('files of Bea');
  });

  test('signing out from the menu removes the key', async () => {
    const { server } = await show();
    expect(stored()).not.toBeNull();

    await press('menu-uitloggen');

    expect(server.count(SIGN_OUT)).toBe(1);
    expect(stored()).toBeNull();
  });

  test('signing out from the warning removes the key', async () => {
    const { server, loadPage } = await show();
    await advance(IDLE - 115);
    expect(stored()).not.toBeNull();

    await press(accountTexts.idleSignOut.signOut);

    expect(server.count(SIGN_OUT)).toBe(1);
    expect(loadPage).toHaveBeenCalledOnce();
    expect(stored()).toBeNull();
  });

  test('a sign-out from the menu that fails leaves the key', async () => {
    const { server } = await show();
    server.on(SIGN_OUT, () => json(500, { message: 'boom' }));

    await press('menu-uitloggen');
    await advance(1);

    expect(server.count(SIGN_OUT)).toBe(1);
    expect(stored()).not.toBeNull();
  });

  test('a sign-out from the warning that fails leaves the key', async () => {
    const { server } = await show();
    server.on(SIGN_OUT, () => json(500, { message: 'boom' }));
    await advance(IDLE - 115);

    await press(accountTexts.idleSignOut.signOut);
    await advance(1);

    expect(server.count(SIGN_OUT)).toBe(1);
    expect(stored()).not.toBeNull();
  });
});

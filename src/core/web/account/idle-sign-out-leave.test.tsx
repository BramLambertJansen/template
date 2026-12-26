import { focusManager } from '@tanstack/react-query';
import { act, screen } from '@testing-library/react';
import { describe, expect, test, vi } from 'vitest';
import { ApiError } from '../lib/api-client.ts';
import { accountTexts } from '../copy/account.ts';
import {
  advance,
  advanceUntil,
  createServer,
  emit,
  ENDED,
  EXPIRED,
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
  type RenderOptions,
} from './testing.tsx';
import { expireSession } from './session.ts';
import { sendSignOut } from './sign-out.ts';

// The real module, wrapped so one test can make the sign-out step throw at once (AC-66).
vi.mock('./sign-out.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./sign-out.ts')>();
  return { ...actual, sendSignOut: vi.fn(actual.sendSignOut) };
});

setupIdleHarness();

async function start(options: RenderOptions = {}) {
  const server = createServer();
  const rendered = await renderIdle(options);
  return { server, ...rendered };
}

const heading = () => screen.queryByRole('heading', { level: 1, name: ENDED });

function expectOnePageLoad(loadPage: ReturnType<typeof vi.fn<(href: string) => void>>) {
  expect(loadPage).toHaveBeenCalledTimes(1);
  expect(parsedHref(loadPage.mock.calls[0]?.[0])).toStrictEqual(EXPIRED);
}

describe('the end of the idle time', () => {
  test('idle-sign-out/AC-26: one sign-out, and after its answer one page load with replace to the sign-in screen', async () => {
    const { server, navigate } = await start({ stubLoadPage: false });
    const signOut = held();
    server.on(SIGN_OUT, signOut.reply);
    await advanceUntil(() => server.count(SIGN_OUT) > 0, IDLE + 10);
    expect(server.count(SIGN_OUT)).toBe(1);
    expect(navigate).not.toHaveBeenCalled();

    signOut.answer(200, { success: true });
    await advance(30);

    expect(server.count(SIGN_OUT)).toBe(1);
    expect(navigate).toHaveBeenCalledTimes(1);
    const options = navigate.mock.calls[0]?.[0];
    expect(options).toMatchObject({ replace: true, reloadDocument: true, ignoreBlocker: true });
    expect(parsedHref(options?.href)).toStrictEqual(EXPIRED);
  });

  test('idle-sign-out/AC-46: without a page load only the text stays, the caches are empty and nothing else is sent', async () => {
    const { server, client, loadPage } = await start();
    await advance(IDLE - 1);
    // Something in the mutation cache too, so that "empty" below says something.
    await client
      .getMutationCache()
      .build(client, { mutationFn: () => Promise.resolve('saved') })
      .execute(undefined);
    expect(client.getMutationCache().getAll()).toHaveLength(1);
    expect(client.getQueryCache().getAll()).not.toStrictEqual([]);
    server.clear();

    await advance(10);
    await emit(window, new Event('focus'));
    await emit(window, new Event('visibilitychange'));
    focusManager.setFocused(false);
    focusManager.setFocused(true);
    await advance(60);

    expect(loadPage).toHaveBeenCalled();
    expect(document.body.textContent).toBe(ENDED);
    expect(accountTexts.idleSignOut.ended).toBe('Je sessie is verlopen. Log opnieuw in.');
    expect(client.getQueryCache().getAll()).toStrictEqual([]);
    expect(client.getMutationCache().getAll()).toStrictEqual([]);
    expect(server.calls()).toStrictEqual([SIGN_OUT]);
  });

  test.each([
    ['nowhere in particular', 60],
    ['in the warning', IDLE - 60],
  ])('idle-sign-out/AC-60: the focus is on the heading while leaving, also when it was %s', async (_name, before) => {
    await start();
    await advance(before);
    if (before > IDLE - 120) {
      const stay = screen.queryByRole('button', { name: accountTexts.idleSignOut.stay });
      expect(stay).not.toBeNull();
      expect(document.activeElement).toBe(stay);
    }

    await advance(IDLE - before + 10);

    expect(heading()).not.toBeNull();
    expect(document.activeElement).toBe(heading());
  });

  // The device slept: the wall clock is past the end and the refetch at focus comes before the check of the clock.
  async function wake() {
    vi.setSystemTime(START + (IDLE + 1) * 1000);
    focusManager.setFocused(false);
    focusManager.setFocused(true);
    await advance(0);
  }

  // The app moves to another address after the leaving has started: the return path stays the one of that start.
  async function moveOn(router: Awaited<ReturnType<typeof renderIdle>>['router']) {
    await act(async () => {
      router.history.push('/elders');
      await router.load();
    });
    expect(router.state.location.href).toBe('/elders');
  }

  test('idle-sign-out/AC-47: the refetch of meQuery notices the end first: one sign-out, one page load, the own screen', async () => {
    const { server, loadPage, router } = await start();
    const signOut = held();
    server.on(SIGN_OUT, signOut.reply);
    server.clear();

    await wake();
    await advanceUntil(() => server.count(SIGN_OUT) > 0, 2);
    await moveOn(router);
    signOut.answer(200, { success: true });
    await advance(20);

    expect(server.calls()).toStrictEqual([SIGN_OUT]);
    expectOnePageLoad(loadPage);
  });

  test('idle-sign-out/AC-48: a 401 of another query while leaving causes no navigation of its own', async () => {
    const leaveExpiredSession = vi.fn();
    const onUnauthenticated = (): void => {
      if (expireSession(client)) leaveExpiredSession();
    };
    const { server, client, loadPage, router } = await start({ queryConfig: { onUnauthenticated } });
    const signOut = held();
    server.on(SIGN_OUT, signOut.reply);
    server.clear();
    await wake();
    await advanceUntil(() => server.count(SIGN_OUT) > 0, 2);
    expect(server.count(SIGN_OUT)).toBe(1);
    await moveOn(router);
    // As a late guard could leave it: without the refusal of expireSession this would count as a session.
    client.setQueryData(['me'], ME);

    const other = client.query({
      queryKey: ['other'],
      queryFn: () => Promise.reject(new ApiError('UNAUTHENTICATED', 401)),
    });
    await expect(other).rejects.toThrow('UNAUTHENTICATED');
    signOut.answer(200, { success: true });
    await advance(20);

    expect(leaveExpiredSession).not.toHaveBeenCalled();
    expect(server.calls()).toStrictEqual([SIGN_OUT]);
    expectOnePageLoad(loadPage);
  });
});

describe('a sign-out that does not work', () => {
  test('idle-sign-out/AC-27: the sign-in client does not load and the page load still happens', async () => {
    const { server, loadPage } = await start();
    vi.doMock('../lib/auth.ts', () => {
      throw new Error('Failed to fetch dynamically imported module');
    });

    await advance(IDLE + 10);

    expectOnePageLoad(loadPage);
    expect(server.count(SIGN_OUT)).toBe(0);
  });

  test('idle-sign-out/AC-39: a 500 on sign-out still gives the page load and no second sign-out', async () => {
    const { server, loadPage } = await start();
    server.on(SIGN_OUT, () => json(500, { message: 'boom' }));

    await advance(IDLE + 60);

    expectOnePageLoad(loadPage);
    expect(server.count(SIGN_OUT)).toBe(1);
  });

  test('idle-sign-out/AC-40: without an answer the page load happens after 5 s', async () => {
    const { server, loadPage } = await start();
    server.on(SIGN_OUT, held().reply);
    await advanceUntil(() => server.count(SIGN_OUT) > 0, IDLE + 10);
    expect(server.count(SIGN_OUT)).toBe(1);

    await advance(3);
    expect(loadPage).not.toHaveBeenCalled();
    await advance(3);

    expectOnePageLoad(loadPage);
  });

  test('idle-sign-out/AC-61: offline at the end nothing goes out; after online one sign-out and one page load', async () => {
    const { server, loadPage } = await start();
    await advance(IDLE - 10);
    const onLine = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    await emit(window, new Event('offline'));

    await advance(60);

    expect(heading()).not.toBeNull();
    expect(server.count(SIGN_OUT)).toBe(0);
    expect(loadPage).not.toHaveBeenCalled();

    onLine.mockReturnValue(true);
    await emit(window, new Event('online'));
    await advance(10);

    expect(server.count(SIGN_OUT)).toBe(1);
    expectOnePageLoad(loadPage);
  });

  test('idle-sign-out/AC-58: the component unmounts while the sign-out waits and the page load still happens once', async () => {
    const { server, loadPage, leaveScreens } = await start();
    const signOut = held();
    server.on(SIGN_OUT, signOut.reply);
    await advanceUntil(() => server.count(SIGN_OUT) > 0, IDLE + 10);
    expect(server.count(SIGN_OUT)).toBe(1);

    leaveScreens();
    await advance(0);
    signOut.answer(200, { success: true });
    await advance(20);

    expectOnePageLoad(loadPage);
  });

  test('idle-sign-out/AC-59: the key goes while the sign-in client loads: no sign-out, still the page load', async () => {
    const { server, loadPage } = await start();
    let loaded = false;
    vi.doMock('../lib/auth.ts', async (importOriginal) => {
      localStorage.removeItem(KEY);
      loaded = true;
      return await importOriginal();
    });

    await advance(IDLE + 10);

    expect(loaded).toBe(true);
    expect(server.count(SIGN_OUT)).toBe(0);
    expectOnePageLoad(loadPage);
  });

  test('idle-sign-out/AC-28: the key was removed by a new sign-in: a tab that ends late leaves without a sign-out', async () => {
    const { server, loadPage } = await start();
    await advance(IDLE - 60);
    localStorage.removeItem(KEY);

    await advance(90);

    expectOnePageLoad(loadPage);
    expect(server.count(SIGN_OUT)).toBe(0);
  });

  test('idle-sign-out/AC-56: a page brought back from memory after leaving loads itself again', async () => {
    const { loadPage } = await start();
    await advance(IDLE + 10);
    expect(loadPage).toHaveBeenCalledTimes(1);
    const reload = vi.fn();
    const { origin, href, pathname, search } = window.location;
    vi.stubGlobal('location', { origin, href, pathname, search, reload });

    await emit(window, new PageTransitionEvent('pageshow', { persisted: true }));
    await advance(10);

    // Either way of loading again counts: the replaceable page load or location.reload().
    expect(loadPage.mock.calls.length - 1 + reload.mock.calls.length).toBe(1);
    expect(document.body.textContent).toBe(ENDED);
  });

  test('idle-sign-out/AC-56: also after "Uitloggen" in the warning a restored page shows only the text and loads again', async () => {
    const { server, loadPage } = await start();
    await advance(IDLE - 60);
    await press(accountTexts.idleSignOut.signOut);
    await advance(1);
    expect(server.count(SIGN_OUT)).toBe(1);
    expect(loadPage).toHaveBeenCalledTimes(1);
    expect(heading()).toBeNull();
    const reload = vi.fn();
    const { origin, href, pathname, search } = window.location;
    vi.stubGlobal('location', { origin, href, pathname, search, reload });

    await emit(window, new PageTransitionEvent('pageshow', { persisted: true }));
    await advance(10);

    expect(loadPage.mock.calls.length - 1 + reload.mock.calls.length).toBe(1);
    expect(document.body.textContent).toBe(ENDED);
  });

  test('idle-sign-out/AC-65: without Promise.withResolvers the tab leaves with one sign-out and one page load', async () => {
    const { server, loadPage } = await start();
    await advance(IDLE - 1);
    const original = Object.getOwnPropertyDescriptor(Promise, 'withResolvers');
    Object.defineProperty(Promise, 'withResolvers', { value: undefined, configurable: true, writable: true });

    try {
      await advance(20);
    } finally {
      if (original !== undefined) Object.defineProperty(Promise, 'withResolvers', original);
    }

    expectOnePageLoad(loadPage);
    expect(server.count(SIGN_OUT)).toBe(1);
  });

  test('idle-sign-out/AC-66: a sign-out step that throws at once still gives the page load', async () => {
    const { loadPage } = await start();
    vi.mocked(sendSignOut).mockClear();
    vi.mocked(sendSignOut).mockImplementationOnce(() => {
      throw new Error('thrown before there is a promise');
    });

    await advance(IDLE + 10);

    expect(sendSignOut).toHaveBeenCalledTimes(1);
    expectOnePageLoad(loadPage);
  });
});

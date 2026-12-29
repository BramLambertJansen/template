import { fireEvent, screen } from '@testing-library/react';
import { describe, expect, test, vi } from 'vitest';
import { accountTexts } from '../copy/account.ts';
import {
  advance,
  createServer,
  emit,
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
  setupIdleHarness,
  type RenderOptions,
  type Server,
} from './testing.tsx';

setupIdleHarness();

// Spec stay-signed-in, "The browser clock".
const STAYING = { ...ME, staySignedIn: true };
const NORMAL = { ...ME, staySignedIn: false };
const OTHER = { ...ME, id: 'b2', name: 'Cas', email: 'cas@example.test' };
const REFUSED = { code: 'UNAUTHENTICATED', requestId: 'r1' };
const WARNING_AT = IDLE - 120;

const warning = () => screen.queryByRole('alertdialog', { name: accountTexts.idleSignOut.title });
const stored = () => localStorage.getItem(KEY);

async function show(me: typeof ME | typeof STAYING, options: RenderOptions = {}) {
  const server = createServer();
  server.on(GET_ME, () => json(200, me));
  const rendered = await renderIdle({ ...options, me });
  await advance(1);
  rendered.client.setQueryData(['files'], 'files of Bea');
  server.clear();
  return { server, ...rendered };
}

// Still signed in on the screen: no warning, no sign-out and no page load.
function expectStillThere(server: Server, rendered: Awaited<ReturnType<typeof show>>) {
  expect(rendered.loadPage, 'page loads').not.toHaveBeenCalled();
  expect(rendered.navigate).not.toHaveBeenCalled();
  expect(warning()).toBeNull();
  expect(server.count(SIGN_OUT)).toBe(0);
  expect(screen.queryByRole('heading', { level: 1, name: 'File overview' })).not.toBeNull();
}

// Another window signed out or signed in: it removes the key.
async function removeKey(): Promise<void> {
  localStorage.setItem(KEY, 'stay');
  localStorage.removeItem(KEY);
  await emit(window, new StorageEvent('storage', { key: KEY, newValue: null }));
}

async function refetchMe(rendered: Awaited<ReturnType<typeof show>>): Promise<void> {
  await rendered.client.refetchQueries({ queryKey: ['me'] });
  await advance(0);
}

describe('a tab with the choice', () => {
  test('stay-signed-in/AC-56: no input for 2 x I: no warning, no sign-out and no page load', async () => {
    const { server, ...rendered } = await show(STAYING);

    // In steps, so a warning that came and went is seen too.
    for (const seconds of [WARNING_AT + 5, 125, IDLE - 10]) {
      await advance(seconds);
      expectStillThere(server, { server, ...rendered });
    }
  });

  test('stay-signed-in/AC-57: in that time no GET /api/me goes out by itself, also not after input', async () => {
    const server = createServer();
    server.on(GET_ME, () => json(200, STAYING));
    // From the mount on: nothing is cleared before the count.
    await renderIdle({ me: STAYING });
    await advance(2 * IDLE);
    expect(server.calls(), 'without input').toStrictEqual([]);
    for (let turn = 0; turn < 4; turn += 1) {
      fireEvent.keyDown(screen.getByRole('textbox', { name: 'Field' }), { key: 'a' });
      await advance(600);
    }

    expect(server.calls()).toStrictEqual([]);

    // The same observer does see the question of another window (AC-60).
    await removeKey();
    expect(server.calls()).toStrictEqual([GET_ME]);
  });

  test('stay-signed-in/AC-60: the key is removed: it asks /me at once and drops the data of the previous user', async () => {
    const { server, ...rendered } = await show(STAYING);
    await advance(2 * IDLE);
    expectStillThere(server, { server, ...rendered });
    // Nothing observes this query, so the cache dropped it in that time.
    rendered.client.setQueryData(['files'], 'files of Bea');
    server.clear();
    server.on(GET_ME, () => json(200, OTHER));

    await removeKey();

    expect(server.calls()).toStrictEqual([GET_ME]);
    expect(rendered.client.getQueryData(['files'])).toBeUndefined();
    expect(rendered.client.getQueryData(['me'])).toStrictEqual(OTHER);
  });

  test('stay-signed-in/AC-64: a /me with false: the warning comes I - 120 s after that answer, at most 10 s later', async () => {
    localStorage.setItem(KEY, 'stay');
    const { server, ...rendered } = await show(STAYING);
    await advance(2 * IDLE);
    expectStillThere(server, { server, ...rendered });
    server.on(GET_ME, () => json(200, NORMAL));

    await refetchMe({ server, ...rendered });
    await advance(WARNING_AT - 1);

    expect(rendered.loadPage).not.toHaveBeenCalled();
    expect(warning(), 'before I - 120 s').toBeNull();
    await advance(11);
    expect(warning(), 'at I - 120 s + 10 s').not.toBeNull();
  });

  test('stay-signed-in/AC-66: signing out from the menu leaves empty caches and no key', async () => {
    const { server, ...rendered } = await show(STAYING);
    await advance(2 * IDLE);
    expectStillThere(server, { server, ...rendered });
    // As after an answer of /me with true.
    localStorage.setItem(KEY, 'stay');
    // As the app: the navigation to the sign-in screen takes the signed-in screens away.
    rendered.navigate.mockImplementation(() => {
      rendered.leaveScreens();
      return Promise.resolve();
    });
    expect(rendered.client.getQueryCache().getAll()).not.toStrictEqual([]);
    server.clear();

    await press('menu-sign-out');
    await advance(10);

    expect(server.calls()).toStrictEqual([SIGN_OUT]);
    expect(rendered.navigate).toHaveBeenCalledOnce();
    expect(rendered.client.getQueryCache().getAll()).toStrictEqual([]);
    expect(rendered.client.getMutationCache().getAll()).toStrictEqual([]);
    expect(stored()).toBeNull();
  });

  test('stay-signed-in: while `me` is gone and the screens are still there, no idle clock comes back and writes the key', async () => {
    const { client } = await show(STAYING);
    localStorage.removeItem(KEY);
    client.removeQueries({ queryKey: ['me'] });

    await advance(10);
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Field' }), { key: 'a' });

    expect(client.getQueryData(['me'])).toBeUndefined();
    expect(stored()).toBeNull();
  });
});

describe('a normal tab', () => {
  // The order of the spec: report 1 out, the key removed again and report 2 out, then the answers by hand.
  async function twoOpenReports() {
    const onUnauthenticated = vi.fn();
    const shown = await show(ME, { queryConfig: { onUnauthenticated } });
    const first = held();
    let failSecond: (error: Error) => void = () => undefined;
    const second = held();
    const unanswered = new Promise<Response>((_resolve, reject) => {
      failSecond = reject;
    });
    shown.server.on(GET_ME, first.reply);
    await removeKey();
    expect(shown.server.count(GET_ME), 'report 1 is out').toBe(1);
    return {
      onUnauthenticated,
      ...shown,
      first,
      second,
      sendSecond: async (reply: 'by hand' | 'no answer') => {
        shown.server.on(GET_ME, reply === 'by hand' ? second.reply : () => unanswered);
        await removeKey();
        expect(shown.server.count(GET_ME), 'report 2 is out').toBe(2);
      },
      failSecond: async () => {
        failSecond(new TypeError('Failed to fetch'));
        await advance(0);
      },
    };
  }

  test('stay-signed-in/AC-61: report 1 answers staying, then report 2 answers 401: /me again, and the expired session is followed', async () => {
    const tab = await twoOpenReports();
    await tab.sendSecond('by hand');

    tab.first.answer(200, STAYING);
    await advance(0);
    expect(stored(), 'the answer with true writes the key').toBe('stay');
    expect(tab.onUnauthenticated).not.toHaveBeenCalled();
    tab.server.on(GET_ME, () => json(401, REFUSED));
    tab.second.answer(401, REFUSED);
    await advance(0);

    // The two reports and the fetch of meQuery.
    expect(tab.server.count(GET_ME)).toBe(3);
    expect(tab.onUnauthenticated).toHaveBeenCalledOnce();
  });

  test('stay-signed-in/AC-62: report 2 gets no answer: it asks again at the next check, without an idle time', async () => {
    const tab = await twoOpenReports();
    await tab.sendSecond('no answer');

    tab.first.answer(200, STAYING);
    await advance(0);
    await tab.failSecond();
    expect(tab.server.count(GET_ME)).toBe(2);
    tab.server.on(GET_ME, () => json(200, STAYING));
    await advance(5);

    expect(tab.server.count(GET_ME), 'asked again at the next check').toBe(3);
    await advance(2 * IDLE);
    expectStillThere(tab.server, tab);
    expect(tab.server.count(GET_ME)).toBe(3);
  });

  test('stay-signed-in/AC-63: with the warning open a /me with true closes it within 5 s, and the tab stays', async () => {
    const { server, ...rendered } = await show(ME);
    await advance(WARNING_AT + 5);
    expect(warning(), 'the warning is open').not.toBeNull();
    server.on(GET_ME, () => json(200, STAYING));

    await refetchMe({ server, ...rendered });
    await advance(5);

    expect(warning()).toBeNull();
    await advance(2 * IDLE);
    expectStillThere(server, { server, ...rendered });
  });

  test('stay-signed-in/AC-65: it ends while the key says stay: to the sign-in screen without a sign-out request', async () => {
    const { server, loadPage } = await show(ME);
    await advance(IDLE - 60);
    // Another window signed in with the choice; this tab slept and heard nothing.
    localStorage.setItem(KEY, 'stay');

    await advance(90);

    expect(loadPage).toHaveBeenCalledOnce();
    expect(parsedHref(loadPage.mock.calls[0]?.[0])).toStrictEqual(EXPIRED);
    expect(server.count(SIGN_OUT)).toBe(0);
  });
});

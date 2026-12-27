// @vitest-environment jsdom
import { afterEach, describe, expect, test, vi } from 'vitest';
import { createIdleClock } from '../lib/idle-clock.ts';
import { createQueryClient } from '../lib/query.ts';
import { mountIdleExit } from './idle-leave.ts';
import { meQuery, sendIdleReport } from './queries.ts';

// Spec stay-signed-in, "The key": the text `stay` in app-last-input.
const KEY = 'app-last-input';
const ME = { id: 'a1', name: 'Bea', email: 'bea@example.test', role: 'user', twoFactor: false };
const STAYING = { ...ME, staySignedIn: true };

afterEach(() => {
  localStorage.clear();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function answersWith(body: unknown) {
  const server = vi.fn<(input: unknown) => Promise<Response>>(() =>
    Promise.resolve(new Response(JSON.stringify(body), { status: 200 })),
  );
  vi.stubGlobal('fetch', server);
  return server;
}

// A fresh cache each time, so the request really goes out.
async function askMe(body: unknown) {
  const server = answersWith(body);
  const me = await createQueryClient().query(meQuery);
  expect(me.id).toBe('a1');
  return server.mock.calls.length;
}

describe('an answer of /me writes the key', () => {
  test('stay-signed-in/AC-58: an answer with true writes stay, once while it is there', async () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem');

    await askMe(STAYING);
    expect(localStorage.getItem(KEY)).toBe('stay');

    await askMe(STAYING);
    expect(setItem.mock.calls).toStrictEqual([[KEY, 'stay']]);
  });

  test.each([
    ['false', { ...ME, staySignedIn: false }],
    ['without the field', ME],
  ])('stay-signed-in/AC-58: an answer %s does not write stay', async (_name, body) => {
    await askMe(body);
    expect(localStorage.getItem(KEY)).toBeNull();
    localStorage.setItem(KEY, '1000:1800');
    await askMe(body);
    expect(localStorage.getItem(KEY)).toBe('1000:1800');

    // The same observer does see the write of a true answer.
    await askMe(STAYING);
    expect(localStorage.getItem(KEY)).toBe('stay');
  });

  test('stay-signed-in/AC-58: the answer to an activity report writes stay back over the time of a normal tab', async () => {
    answersWith(STAYING);
    const client = createQueryClient();
    client.setQueryData(['me'], ME);
    const clock = createIdleClock({ idleSeconds: 1800 });
    const unmount = mountIdleExit(client, {
      clock,
      signInHref: () => '/login',
      loadPage: () => undefined,
      onLeaving: () => undefined,
    });
    expect(localStorage.getItem(KEY)).toMatch(/^\d+:1800$/);

    expect(await sendIdleReport(client, clock)).toBe(true);

    expect(localStorage.getItem(KEY)).toBe('stay');
    unmount();
  });
});

describe('the key stay and meQuery without a mounted clock', () => {
  test.each([
    ['now', 0],
    ['after more than I', 1801],
    ['after more than 2I', 3601],
    ['after 7 days', 604_801],
  ])('stay-signed-in/AC-59: with the key stay meQuery sends its request, %s', async (_name, later) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    localStorage.setItem(KEY, 'stay');
    vi.setSystemTime(Date.now() + later * 1000);

    expect(await askMe(ME)).toBe(1);
  });
});

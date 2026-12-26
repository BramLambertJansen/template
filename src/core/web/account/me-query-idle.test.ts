// @vitest-environment jsdom
import { afterEach, describe, expect, test, vi } from 'vitest';
import { createQueryClient } from '../lib/query.ts';
import { meQuery } from './queries.ts';

// Spec idle-sign-out, "After the end the browser refuses by itself": meQuery on a fresh page, without a mounted clock.
const KEY = 'app-last-input';
const ME = { id: 'a1', name: 'Bea', email: 'bea@example.test', role: 'admin', twoFactor: true };

afterEach(() => {
  localStorage.clear();
  vi.unstubAllGlobals();
});

async function askMe(stored: string | null) {
  localStorage.clear();
  if (stored !== null) localStorage.setItem(KEY, stored);
  const server = vi.fn<(input: unknown) => Promise<Response>>(() =>
    Promise.resolve(new Response(JSON.stringify(ME), { status: 200 })),
  );
  vi.stubGlobal('fetch', server);
  const outcome = await createQueryClient()
    .query(meQuery)
    .then(
      (me) => ({ id: me.id, error: null }),
      (error: unknown) => ({ id: null, error }),
    );
  return { ...outcome, requests: server.mock.calls.length };
}

const secondsAgo = (seconds: number, idle: number) => `${String(Date.now() - seconds * 1000)}:${String(idle)}`;

describe('meQuery and the key of the last input', () => {
  test('idle-sign-out/AC-29: a key between I and 2I old refuses without a request; no key, a fresh one or one older than 2I sends it', async () => {
    for (const stored of [null, secondsAgo(10, 1800), secondsAgo(1790, 1800), secondsAgo(3610, 1800)]) {
      expect(await askMe(stored), String(stored)).toStrictEqual({ id: 'a1', error: null, requests: 1 });
    }

    for (const stored of [secondsAgo(1801, 1800), secondsAgo(3590, 1800), secondsAgo(50_000, 43_200)]) {
      const outcome = await askMe(stored);

      expect(outcome.error, stored).toMatchObject({ name: 'ApiError', code: 'UNAUTHENTICATED', status: 401 });
      expect(outcome.requests, stored).toBe(0);
    }
  });
});

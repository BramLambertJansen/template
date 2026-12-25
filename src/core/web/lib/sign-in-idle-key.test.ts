// @vitest-environment jsdom
import { afterEach, describe, expect, test, vi } from 'vitest';
import { createApiClient } from './api-client.ts';
import { createAuthApi } from './auth.ts';

// Spec idle-sign-out, "After the end the browser refuses by itself": a successful way of signing in removes the key.
const KEY = 'app-last-input';
const STORED = '1800000000000:1800';

afterEach(() => {
  localStorage.clear();
  vi.unstubAllGlobals();
});

function answerWith(status: number, body: unknown): void {
  vi.stubGlobal('fetch', () =>
    Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })),
  );
}

const SIGNED_IN = { redirect: false, token: 't', user: { id: 'u1', email: 'a@example.test', name: 'A' } };
const auth = () => createAuthApi(window.location.origin);

describe('signing in and the key of the last input', () => {
  test.each([
    ['signIn', () => auth().signIn('a@example.test', 'ab-'.repeat(6))],
    ['verifyTotp', () => auth().verifyTotp('123456')],
    ['verifyBackupCode', () => auth().verifyBackupCode('abcde-fghij')],
    ['devLoginAs', () => createApiClient<readonly []>().devLoginAs('user')],
  ])('idle-sign-out/AC-30: %s removes the key on success and leaves it on an error', async (_, signIn) => {
    localStorage.setItem(KEY, STORED);
    answerWith(401, { code: 'UNAUTHENTICATED', requestId: 'r1' });
    await expect(signIn()).rejects.toThrow();
    expect(localStorage.getItem(KEY)).toBe(STORED);

    answerWith(200, SIGNED_IN);
    await signIn();

    expect(localStorage.getItem(KEY)).toBeNull();
  });

  test("idle-sign-out/AC-30: signIn with the answer 'totp' leaves the key, a session follows only after the code", async () => {
    localStorage.setItem(KEY, STORED);
    answerWith(200, { twoFactorRedirect: true });

    expect(await auth().signIn('a@example.test', 'ab-'.repeat(6))).toBe('totp');

    expect(localStorage.getItem(KEY)).toBe(STORED);
  });
});

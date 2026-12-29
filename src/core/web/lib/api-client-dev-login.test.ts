import { afterEach, expect, test, vi } from 'vitest';
import { createApiClient } from './api-client.ts';

// Spec accountbeheer, AC-63 (ADR 0116): devLoginAs sends the English key `role`, and nothing else.

afterEach(() => vi.unstubAllGlobals());

const client = createApiClient<readonly []>();

test('accounts/AC-63: devLoginAs of user sends exactly the body {"role":"user"} to /api/dev/login-as', async () => {
  const transport = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(() =>
    Promise.resolve(new Response(null, { status: 204 })),
  );
  vi.stubGlobal('fetch', transport);

  await client.devLoginAs('user');

  expect(transport).toHaveBeenCalledTimes(1);
  const [url, init] = transport.mock.calls[0] ?? [];
  expect(url).toBe('/api/dev/login-as');
  expect(init?.method).toBe('POST');
  expect(init?.body).toBe('{"role":"user"}');
});

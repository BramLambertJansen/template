import { createMemoryHistory } from '@tanstack/react-router';
import { afterEach, expect, test, vi } from 'vitest';
import { createQueryClient } from '#core/web/lib/query.ts';
import { ApiError } from '#core/web/lib/api-client.ts';
import { accountPaths } from '#shared/account.ts';
import { createAppRouter } from './lib/router.ts';
import { expireSession, meQuery } from './lib/session.ts';

afterEach(() => vi.unstubAllGlobals());

// By href, so that it compiles in an app with other paths.
const EXPIRED = `${accountPaths.login}?sessie=verlopen&redirect=${encodeURIComponent(accountPaths.account)}`;

test('een 401 wist de oude actor en accountdata vóór navigatie naar inloggen', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(() => Promise.resolve(new Response(JSON.stringify({ code: 'UNAUTHENTICATED' }), { status: 401 }))),
  );
  let navigation: Promise<void> | undefined;
  const client = createQueryClient({
    onUnauthenticated: () => {
      if (!expireSession(client)) return;
      navigation = router.navigate({ href: EXPIRED });
    },
  });
  client.setQueryData(meQuery.queryKey, {
    id: 'u',
    name: 'Review',
    email: 'review@example.test',
    role: 'user',
    twoFactor: false,
  });
  client.setQueryData(['accounts'], { private: 'previous user' });
  const router = createAppRouter(client, createMemoryHistory({ initialEntries: [accountPaths.home] }));
  await router.load();
  await expect(
    client
      .getMutationCache()
      .build(client, { mutationFn: () => Promise.reject(new ApiError('UNAUTHENTICATED', 401)) })
      .execute(undefined),
  ).rejects.toThrow();
  await navigation;
  expect(router.state.location.pathname).toBe(accountPaths.login);
  expect(router.state.location.search).toMatchObject({ sessie: 'verlopen', redirect: accountPaths.account });
  expect(client.getQueryData(['accounts'])).toBeUndefined();
  expect(client.getQueryData(meQuery.queryKey)).toBeUndefined();
  client.clear();
});

test('een 401 bij het herladen van me behoudt de verlopen-sessiemelding in de guard', async () => {
  vi.stubGlobal('fetch', () =>
    Promise.resolve(new Response(JSON.stringify({ code: 'UNAUTHENTICATED' }), { status: 401 })),
  );
  let navigation: Promise<void> | undefined;
  const client = createQueryClient({
    onUnauthenticated: () => {
      if (expireSession(client)) navigation = router.navigate({ href: EXPIRED });
    },
  });
  client.setQueryData(
    meQuery.queryKey,
    { id: 'u', name: 'Review', email: 'review@example.test', role: 'user', twoFactor: false },
    { updatedAt: Date.now() - 60000 },
  );
  const router = createAppRouter(client, createMemoryHistory({ initialEntries: [accountPaths.account] }));
  await router.load();
  await navigation;
  expect(router.state.location.pathname).toBe(accountPaths.login);
  expect(router.state.location.search).toMatchObject({ sessie: 'verlopen' });
  client.clear();
});

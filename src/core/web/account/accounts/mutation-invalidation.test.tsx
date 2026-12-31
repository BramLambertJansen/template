import { QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, renderHook } from '@testing-library/react';
import type { PropsWithChildren } from 'react';
import { afterEach, expect, test, vi } from 'vitest';
import { createQueryClient } from '../../lib/query.ts';
import { accountKeys, useBlock, useInvite } from './queries.ts';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function useInviteAction(): () => Promise<unknown> {
  const mutation = useInvite();
  return () => mutation.mutateAsync({ name: 'New', email: 'new@example.test', role: 'user' });
}

function useBlockAction(): () => Promise<unknown> {
  const mutation = useBlock();
  return () => mutation.mutateAsync('user');
}

const cases: readonly { label: string; useAction: () => () => Promise<unknown> }[] = [
  { label: 'inviting', useAction: useInviteAction },
  { label: 'blocking', useAction: useBlockAction },
];

test.each(cases)('$label refreshes the account list also on a possible error after commit', async ({ useAction }) => {
  vi.stubGlobal('fetch', () =>
    Promise.resolve(new Response(JSON.stringify({ code: 'INTERNAL_ERROR' }), { status: 500 })),
  );
  const client = createQueryClient();
  const key = [...accountKeys.all, 'list', {}];
  client.setQueryData(key, { items: [], page: 1, pageSize: 25, total: { count: 0, more: false } });
  const wrapper = ({ children }: PropsWithChildren) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const { result } = renderHook(useAction, { wrapper });
  await act(async () => {
    await expect(result.current()).rejects.toThrow('INTERNAL_ERROR');
  });
  expect(client.getQueryState(key)?.isInvalidated).toBe(true);
  client.clear();
});

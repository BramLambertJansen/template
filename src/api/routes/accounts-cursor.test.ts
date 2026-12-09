import { expect, test, vi } from 'vitest';
import { AppError } from '#core/api/errors.ts';
import { encodeCursor } from '#core/shared/cursor.ts';
import { unsafeCast } from '#core/shared/unsafe-cast.ts';
import { accountsListRoute } from './accounts.ts';

test.each(['newest', 'oldest'] as const)('an invalid date cursor for %s fails before a query', async (sort) => {
  const select = vi.fn();
  const context = unsafeCast<Parameters<typeof accountsListRoute.handler>[0]>(
    {
      input: { sort, cursor: encodeCursor([sort, 'not-a-timestamp', 'id']) },
      tx: { select },
    },
    'test: the invalid cursor must be rejected before any use of the database or the actor',
  );
  await expect(accountsListRoute.handler(context)).rejects.toEqual(new AppError('VALIDATION'));
  expect(select).not.toHaveBeenCalled();
});

import { queryOptions, type UseMutationResult, type UseQueryResult } from '@tanstack/react-query';
import type { Me } from '../../shared/account/contracts.ts';

// The logged-in user (GET /api/me) and logging out (spec accounts/AC-10).
export const meQuery = queryOptions({
  queryKey: ['me'],
  queryFn: (): Promise<Me> => {
    throw new Error('not implemented');
  },
});

export function useMe(): UseQueryResult<Me> {
  throw new Error('not implemented');
}

export function useLogout(): UseMutationResult<void, Error, void> {
  throw new Error('not implemented');
}

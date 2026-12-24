import type { QueryClient } from '@tanstack/react-query';

// After an established 401: clears the cache if there was a session in this tab and says whether there was one.
export function expireSession(queryClient: QueryClient): boolean {
  throw new Error('not implemented', { cause: queryClient });
}

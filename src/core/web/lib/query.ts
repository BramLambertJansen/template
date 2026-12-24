import { MutationCache, QueryCache, QueryClient } from '@tanstack/react-query';
import { ApiError } from './api-client.ts';

export interface QueryClientConfig {
  // A 401 from a query or mutation (framework §5: 401 → to sign-in), or MFA_REQUIRED from a query: the session is not
  // (fully) signed in, as in the guard. The app hooks up the navigation to /login here.
  readonly onUnauthenticated?: () => void;
}

const MAX_RETRIES = 2;

// The server already retries a partner error within its budget, and every retry costs a duur count (spec partnerstap OV-5).
const UPSTREAM_CODES: readonly string[] = ['UPSTREAM_INVALID', 'UPSTREAM_UNAVAILABLE', 'UPSTREAM_TIMEOUT'];

// An error of the client itself (4xx) or a partner error (UPSTREAM_*) is not retried; a network or other
// server error at most twice.
export function shouldRetry(failureCount: number, error: unknown): boolean {
  if (error instanceof ApiError && (error.status < 500 || UPSTREAM_CODES.includes(error.code))) return false;
  return failureCount < MAX_RETRIES;
}

export function createQueryClient(config: QueryClientConfig = {}): QueryClient {
  const onError = (error: unknown) => {
    if (error instanceof ApiError && error.code === 'UNAUTHENTICATED') config.onUnauthenticated?.();
  };
  // Only can() gives MFA_REQUIRED on a query: an admin role without the second step, who may see no screen. A mutation can
  // also get it from Better Auth, for a user who stays signed in; that one shows the error where it happened.
  const onQueryError = (error: unknown) => {
    if (error instanceof ApiError && error.code === 'MFA_REQUIRED') config.onUnauthenticated?.();
    else onError(error);
  };
  return new QueryClient({
    queryCache: new QueryCache({ onError: onQueryError }),
    mutationCache: new MutationCache({ onError }),
    defaultOptions: { queries: { retry: shouldRetry, staleTime: 30_000 }, mutations: { retry: false } },
  });
}

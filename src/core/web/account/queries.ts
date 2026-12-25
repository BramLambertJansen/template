import { queryOptions, useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import type { Me } from '../../shared/account/contracts.ts';
import { notBuilt } from '../../shared/not-built.ts';
import { useErrorText } from '../ui/error-texts.tsx';
import { useToast } from '../ui/toast.tsx';
import type { IdleClock } from '../lib/idle-clock.ts';
import { api } from './api.ts';
import { useAccount } from './provider.tsx';
import { SignInClientNotLoadedError } from './sign-out.ts';

// The logged-in user (GET /api/me) and logging out (spec accounts/AC-10).

// The session cookie is shared between tabs: another tab may have signed in as someone else. Then nothing of the
// previous user stays in this one: every other query (also under `me`) and every mutation goes.
function forgetPreviousUser(client: QueryClient): void {
  client.removeQueries({ predicate: ({ queryKey }) => queryKey.length !== 1 || queryKey[0] !== 'me' });
  client.getMutationCache().clear();
}

export const meQuery = queryOptions({
  queryKey: ['me'],
  queryFn: async ({ client }) => {
    const me = await api.call('GET /me', {});
    const previous = client.getQueryData<Me>(['me']);
    if (previous !== undefined && previous.id !== me.id) forgetPreviousUser(client);
    return me;
  },
  // Back on the tab: check at once, not only after the staleTime.
  refetchOnWindowFocus: 'always',
});

// The activity report of the idle clock (spec idle-sign-out); never rejects. Stub: sends nothing yet.
export function sendIdleReport(client: QueryClient, clock: IdleClock): Promise<void> {
  notBuilt(client, clock);
  return Promise.resolve();
}

// The guard has already loaded the user.
export function useMe() {
  return useQuery(meQuery);
}

// For work that outlives its screen: call at the start; the answer says later whether that user is still signed in.
export function useSameUser() {
  const queryClient = useQueryClient();
  return () => {
    const startedAs = queryClient.getQueryData(meQuery.queryKey)?.id;
    return () => queryClient.getQueryData(meQuery.queryKey)?.id === startedAs;
  };
}

// Log out (spec accounts/AC-10): session gone in the database, whole query cache emptied, to the login screen. If
// sign-out fails the session still exists: stay on the page with the cache and show the error.
export function useLogout() {
  const { paths, texts } = useAccount();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const toast = useToast();
  const errorText = useErrorText();
  return useMutation({
    mutationFn: async () => {
      // Not at the top: this file is in the entry, and the client with better-auth must stay out of it.
      const { createAuthApi } = await import('../lib/auth.ts').catch((cause: unknown) => {
        throw new SignInClientNotLoadedError('the sign-in client did not load', { cause });
      });
      await createAuthApi(window.location.origin).signOut();
    },
    onSuccess: async () => {
      queryClient.clear();
      // href instead of to: core does not know the app's typed routes.
      await navigate({ href: paths.login });
    },
    onError: (error) => {
      toast.error(error instanceof SignInClientNotLoadedError ? texts.signOut.notLoaded : errorText(error));
    },
  });
}

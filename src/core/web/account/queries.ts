import { queryOptions, useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import type { Me } from '../../shared/account/contracts.ts';
import { useErrorText } from '../ui/error-texts.tsx';
import { useToast } from '../ui/toast.tsx';
import { ApiError } from '../lib/api-client.ts';
import { clearIdleKey, writeStayKey, type IdleClock } from '../lib/idle-clock.ts';
import { api } from './api.ts';
import { isLeaving, isMountedClock, leaveSignedOut, refusesMe } from './idle-leave.ts';
import { useAccount } from './provider.tsx';
import { sendSignOut, SignInClientNotLoadedError } from './sign-out.ts';

// The logged-in user (GET /api/me) and logging out (spec accounts/AC-10).

// The session cookie is shared between tabs: another tab may have signed in as someone else. Then nothing of the
// previous user stays in this one: every other query (also under `me`) and every mutation goes.
function forgetPreviousUser(client: QueryClient): void {
  client.removeQueries({ predicate: ({ queryKey }) => queryKey.length !== 1 || queryKey[0] !== 'me' });
  client.getMutationCache().clear();
}

// Every answer of /me goes through here before it enters the cache.
function noticeUser(client: QueryClient, me: Me): Me {
  const previous = client.getQueryData<Me>(['me']);
  if (previous !== undefined && previous.id !== me.id) forgetPreviousUser(client);
  if (me.staySignedIn === true) writeStayKey();
  return me;
}

export const meQuery = queryOptions({
  queryKey: ['me'],
  queryFn: async ({ client }) => {
    // After the idle time the browser refuses by itself, also while the server session still lives.
    if (refusesMe(client)) throw new ApiError('UNAUTHENTICATED', 401);
    return noticeUser(client, await api.call('GET /me', {}));
  },
  // Back on the tab: check at once, not only after the staleTime.
  refetchOnWindowFocus: 'always',
});

const isRefusal = (error: unknown): boolean =>
  error instanceof ApiError && (error.status === 401 || error.status === 403);

// After a refused report: meQuery fetches again and the existing ways out do the rest. False if that fetch got no answer
// (other error, or paused while offline), so the old user can still be on the screen.
async function askMeQuery(client: QueryClient): Promise<boolean> {
  await client.invalidateQueries({ queryKey: ['me'], exact: true });
  const state = client.getQueryState(['me']);
  return state === undefined || !state.isInvalidated || isRefusal(state.error);
}

// The activity report of the idle clock (spec idle-sign-out): a GET /api/me of its own, because meQuery answers from the
// cache, joins a running fetch or waits while offline. It extends the session on the server. Never rejects; true if it
// was answered: a 200, or a 401 or 403 that meQuery got an answer to as well.
export async function sendIdleReport(client: QueryClient, clock: IdleClock): Promise<boolean> {
  const sentAt = clock.reportSent();
  try {
    const me = await api.call('GET /me', {});
    clock.reportAnswered(sentAt);
    // A late answer must not put a user back who signed out meanwhile.
    if (!isMountedClock(client, clock) || client.getQueryData(['me']) === undefined) return true;
    client.setQueryData<Me>(['me'], noticeUser(client, me));
    return true;
  } catch (error) {
    // Anything else than a refusal: the report did not count.
    if (!isRefusal(error)) return false;
    return isMountedClock(client, clock) ? askMeQuery(client) : true;
  }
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
    mutationFn: () => sendSignOut(),
    onSuccess: async () => {
      // The idle time is already taking this tab to the sign-in screen.
      if (isLeaving(queryClient)) return;
      // The other windows notice the removed key and ask who is signed in.
      clearIdleKey();
      queryClient.clear();
      // href instead of to: core does not know the app's typed routes.
      await navigate({ href: paths.login });
    },
    onError: (error) => {
      if (isLeaving(queryClient)) return;
      toast.error(error instanceof SignInClientNotLoadedError ? texts.signOut.notLoaded : errorText(error));
    },
  });
}

// "Uitloggen" in the warning before the automatic sign-out: the same request, then a full page load of the sign-in
// screen. No toast: the warning shows the error itself.
export function useWarningSignOut() {
  const { paths } = useAccount();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => sendSignOut(),
    // Offline it fails now; React Query would otherwise pause it and send it later, when nobody asks for it anymore.
    networkMode: 'always',
    onSuccess: () => {
      clearIdleKey();
      leaveSignedOut(queryClient, paths.login);
    },
  });
}

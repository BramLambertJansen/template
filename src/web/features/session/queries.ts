import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { useErrorText, useToast } from '#web/ui/index.ts';
import { auth } from '#web/lib/auth.ts';
import { meQuery } from '#web/lib/session.ts';

// The logged-in user (GET /api/me); the guard has already loaded it.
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

// Log out (spec accounts/AC-10): session gone in the database, whole query cache emptied, to /login. If sign-out fails
// the session still exists: stay on the page with the cache and show the error.
export function useLogout() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const toast = useToast();
  const errorText = useErrorText();
  return useMutation({
    mutationFn: () => auth.signOut(),
    onSuccess: async () => {
      queryClient.clear();
      await navigate({ to: '/login' });
    },
    onError: (error) => {
      toast.error(errorText(error));
    },
  });
}

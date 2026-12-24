import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useRouter } from '@tanstack/react-router';
import { useEffect } from 'react';
import { ApiError } from '#core/web/lib/api-client.ts';
import { useErrorText, useToast } from '#web/ui/index.ts';
import { auth } from '#web/lib/auth.ts';
import { expireSession, meQuery } from '#web/lib/session.ts';

// The logged-in user (GET /api/me); the guard has already loaded it.
export function useMe() {
  return useQuery(meQuery);
}

// Another tab signed in as an admin who has not finished the second step: /me answers MFA_REQUIRED, without an id to
// compare. The session of the user on this screen is gone, so the same way out as after a 401 (main.tsx).
export function useLeaveOnMissingSecondStep(error: Error | null) {
  const queryClient = useQueryClient();
  const router = useRouter();
  const secondStepMissing = error instanceof ApiError && error.code === 'MFA_REQUIRED';
  useEffect(() => {
    if (!secondStepMissing || !expireSession(queryClient)) return;
    const search = { redirect: router.state.location.href, sessie: 'verlopen' } as const;
    // ignoreBlocker: the warning about unsaved changes must not keep the form of the previous user on the screen.
    void router.navigate({ to: '/login', search, ignoreBlocker: true });
  }, [secondStepMissing, queryClient, router]);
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

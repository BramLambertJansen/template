import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { auth } from '#web/lib/auth.ts';
import { meQuery } from '#web/lib/session.ts';

// The logged-in user (GET /api/me); the guard has already loaded it.
export function useMe() {
  return useQuery(meQuery);
}

// Log out (spec accounts/AC-10): session gone in the database, whole query cache emptied, to /login.
export function useLogout() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  return useMutation({
    mutationFn: () => auth.signOut(),
    onSettled: async () => {
      queryClient.clear();
      await navigate({ to: '/login' });
    },
  });
}

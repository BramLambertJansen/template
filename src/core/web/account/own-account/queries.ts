import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api.ts';
import { createAuthApi } from '../../lib/auth.ts';
import { meQuery } from '../queries.ts';

// The own account (spec eigen-account). Every mutation invalidates `me` and everything under it (`me/sessions`).
export const accountKeys = {
  me: meQuery.queryKey,
};

export function useRename() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (name: string) => api.call('PATCH /me', { name }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: accountKeys.me }),
  });
}

export function useChangePassword() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ current, newPassword }: { readonly current: string; readonly newPassword: string }) =>
      createAuthApi(window.location.origin).changePassword(current, newPassword),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: accountKeys.me }),
  });
}

// New recovery codes (ADR 0113): the codes go only to the caller (state of the component), not into the query cache.
// The mutation keeps its result in the MutationCache; the caller resets it right away, and gcTime 0 cleans up a
// forgotten remainder.
export function useGenerateBackupCodes() {
  return useMutation({
    mutationFn: (password: string) => createAuthApi(window.location.origin).generateBackupCodes(password),
    gcTime: 0,
  });
}

// Own sessions (spec eigen-account): the list hangs under `me`, so every mutation that invalidates `me` refreshes it
// too.
export const sessionsQuery = queryOptions({
  queryKey: [...accountKeys.me, 'sessions'],
  queryFn: () => api.call('GET /me/sessions', {}),
});

export function useSessions() {
  return useQuery(sessionsQuery);
}

export function useRevokeSession() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.call('DELETE /me/sessions/:id', { id }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: accountKeys.me }),
  });
}

export function useRevokeOtherSessions() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api.call('POST /me/sessions/revoke-others', {}),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: accountKeys.me }),
  });
}

// Step 1 of an email change: a mail to the old address. The address only changes after both confirmations.
export function useChangeEmail() {
  return useMutation({ mutationFn: (newEmail: string) => createAuthApi(window.location.origin).changeEmail(newEmail) });
}

// Confirm step 1 or 2 with the token from the mail; after step 2 name, email and account list have changed.
export function useConfirmEmail() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (token: string) => api.call('POST /me/email/confirm', { token }),
    onSuccess: async ({ step }) => {
      if (step === 'new') {
        await queryClient.invalidateQueries({ queryKey: accountKeys.me });
        await queryClient.invalidateQueries({ queryKey: ['accounts'] });
      }
    },
  });
}

// Export of one's own data (spec privacy, part B): only on a click, once and outside the query cache (the export is
// large and should not stay in memory).
export function loadExport() {
  return api.call('GET /me/export', {});
}

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { z } from 'zod';
import type { AccountContracts } from '../../../shared/account/contracts.ts';
import { useTablePage } from '../../lib/table-page.ts';
import { api } from '../api.ts';

// Accounts (spec accountbeheer): list by page number; inviting and inviting again invalidate the list.
export const accountKeys = {
  all: ['accounts'] as const,
  list: (search: AccountsSearch) => [...accountKeys.all, 'list', search] as const,
};

export type AccountsSearch = z.output<AccountContracts['accountsSearch']['web']>;

// Search, filter values and page are in the query key; the previous rows stay until the answer is there.
export function useAccounts(search: AccountsSearch) {
  return useQuery(
    useTablePage({ search, queryKey: accountKeys.list, fetchPage: (asked) => api.call('GET /accounts', asked) }),
  );
}

export function useInvite() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: z.input<AccountContracts['inviteInput']>) => api.call('POST /accounts/invite', input),
    // An error after commit may already have created a visible account: fetch the actual list in that case too.
    onSettled: () => queryClient.invalidateQueries({ queryKey: accountKeys.all }),
  });
}

export function useReinvite() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.call('POST /accounts/:id/reinvite', { id }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: accountKeys.all }),
  });
}

// Revoke invitation (spec accountbeheer-uitbreiding): also after an error the actual list (the service may already have
// committed, or the invitee accepted in the meantime). Do not wait for the refetch: it repeats a server error with
// backoff, and the dialog must close at once after a successful revoke (the focus follows in AccountsPage once the list
// is updated).
export function useRevokeInvitation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.call('DELETE /accounts/:id/invitation', { id }),
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: accountKeys.all });
    },
  });
}

// Send reset link (spec accountbeheer-uitbreiding): like revoking, also after an error the actual list (the status may
// have changed in the meantime), without waiting for the refetch.
export function useSendResetLink() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.call('POST /accounts/:id/reset-link', { id }),
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: accountKeys.all });
    },
  });
}

// Block and unblock (spec accountbeheer-uitbreiding, ADR 0043): the status comes from the list, so invalidate.
export function useBlock() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.call('POST /accounts/:id/block', { id }),
    // Cleaning up sessions can fail after the committed block.
    onSettled: () => queryClient.invalidateQueries({ queryKey: accountKeys.all }),
  });
}

export function useUnblock() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.call('POST /accounts/:id/unblock', { id }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: accountKeys.all }),
  });
}

export function useDeactivate() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.call('POST /accounts/:id/deactivate', { id }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: accountKeys.all }),
  });
}

// Delete account (spec privacy, part C): like revoking, also after an error the actual list (the account may already be
// gone in the meantime), without waiting for the refetch; the focus follows in AccountsPage once the list is updated.
export function useDeleteAccount() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.call('DELETE /accounts/:id', { id }),
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: accountKeys.all });
    },
  });
}

export function useActivate() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.call('POST /accounts/:id/activate', { id }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: accountKeys.all }),
  });
}

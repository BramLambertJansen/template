import { keepPreviousData, useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import type { z } from 'zod';
import type { accountsSearch, inviteInput } from '#shared/contracts/accounts.ts';
import { api } from '#web/lib/api.ts';

// Accounts (spec accountbeheer): lijst per pagina met cursor; uitnodigen en opnieuw uitnodigen invalideren de lijst.
export const accountKeys = {
  all: ['accounts'] as const,
  list: (search: AccountsSearch) => [...accountKeys.all, 'list', search] as const,
};

export type AccountsSearch = z.output<typeof accountsSearch.web>;

const firstPage: string | null = null;

// Zoek- en filterwaarden zitten in de query key: elke wijziging begint bij de eerste pagina; de vorige rijen blijven staan tot het antwoord er is.
export function useAccounts(search: AccountsSearch) {
  return useInfiniteQuery({
    queryKey: accountKeys.list(search),
    queryFn: ({ pageParam }) =>
      api.call('GET /accounts', { ...search, ...(pageParam === null ? {} : { cursor: pageParam }) }),
    initialPageParam: firstPage,
    getNextPageParam: (page) => page.nextCursor,
    placeholderData: keepPreviousData,
  });
}

export function useInvite() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: z.input<typeof inviteInput>) => api.call('POST /accounts/invite', input),
    // Een fout na commit kan al een zichtbaar account hebben gemaakt: ook dan de werkelijke lijst ophalen.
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

// Uitnodiging intrekken (spec accountbeheer-uitbreiding): ook na een fout de werkelijke lijst (de service kan al gecommit hebben,
// of de genodigde accepteerde intussen). Niet wachten op de refetch: die herhaalt een serverfout met backoff, en de dialoog moet
// na een geslaagde intrekking meteen dicht (de focus volgt in AccountsPage zodra de lijst bijgewerkt is).
export function useRevokeInvitation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.call('DELETE /accounts/:id/invitation', { id }),
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: accountKeys.all });
    },
  });
}

// Resetlink sturen (spec accountbeheer-uitbreiding): zoals intrekken ook na een fout de werkelijke lijst (de status kan intussen
// veranderd zijn), zonder op de refetch te wachten.
export function useSendResetLink() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.call('POST /accounts/:id/reset-link', { id }),
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: accountKeys.all });
    },
  });
}

// Blokkeren en deblokkeren (spec accountbeheer-uitbreiding, ADR 0043): de status komt uit de lijst, dus invalideren.
export function useBlock() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.call('POST /accounts/:id/block', { id }),
    // Sessies opruimen kan na de gecommitteerde blokkade falen.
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

// Account verwijderen (spec privacy, deel C): zoals intrekken ook na een fout de werkelijke lijst (het account kan intussen al
// weg zijn), zonder op de refetch te wachten; de focus volgt in AccountsPage zodra de lijst bijgewerkt is.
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

import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import type { z } from 'zod';
import type { customerCreateInput } from '#shared/contracts/customers.ts';
import { api } from '#web/lib/api.ts';

// Customers (spec customers): list per page with cursor; every mutation then fetches the actual list.
export const customerKeys = {
  all: ['customers'] as const,
  list: () => [...customerKeys.all, 'list'] as const,
};

export type CustomerFields = z.output<typeof customerCreateInput>;

const firstPage: string | null = null;

export function useCustomers() {
  return useInfiniteQuery({
    queryKey: customerKeys.list(),
    queryFn: ({ pageParam }) => api.call('GET /customers', pageParam === null ? {} : { cursor: pageParam }),
    initialPageParam: firstPage,
    getNextPageParam: (page) => page.nextCursor,
  });
}

// After every mutation, also after an error (a customer deleted in another tab): the actual list.
export function useCreateCustomer() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (fields: CustomerFields) => api.call('POST /customers', fields),
    onSettled: () => queryClient.invalidateQueries({ queryKey: customerKeys.all }),
  });
}

export function useUpdateCustomer(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (fields: CustomerFields) => api.call('PATCH /customers/:id', { id, ...fields }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: customerKeys.all }),
  });
}

// Waits for the updated list, so the focus can then go to the table or the empty state.
export function useDeleteCustomer() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.call('DELETE /customers/:id', { id }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: customerKeys.all }),
  });
}

import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import type { z } from 'zod';
import type { customersCreateInput, customersUpdateInput } from '#shared/contracts/customers.ts';
import { api } from '#web/lib/api.ts';

// Customers (spec customers): list per page with cursor; every mutation then fetches the actual list.
export const customersKeys = {
  all: ['customers'] as const,
  list: () => [...customersKeys.all, 'list'] as const,
};

const firstPage: string | null = null;

export function useCustomers() {
  return useInfiniteQuery({
    queryKey: customersKeys.list(),
    queryFn: ({ pageParam }) => api.call('GET /customers', pageParam === null ? {} : { cursor: pageParam }),
    initialPageParam: firstPage,
    getNextPageParam: (page) => page.nextCursor,
  });
}

// Waits for the updated list, so the caller can move focus afterwards.
export function useCreateCustomer() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: z.input<typeof customersCreateInput>) => api.call('POST /customers', input),
    onSettled: () => queryClient.invalidateQueries({ queryKey: customersKeys.all }),
  });
}

export function useUpdateCustomer() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: z.input<typeof customersUpdateInput>) => api.call('PATCH /customers/:id', input),
    onSettled: () => queryClient.invalidateQueries({ queryKey: customersKeys.all }),
  });
}

export function useDeleteCustomer() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.call('DELETE /customers/:id', { id }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: customersKeys.all }),
  });
}

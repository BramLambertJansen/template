import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '#web/lib/api.ts';

// Customers (spec customers): list per page with cursor; every mutation then fetches the actual list (also after an
// error: a customer deleted in the meantime gives NOT_FOUND and the list reloads).
export const customerKeys = {
  all: ['customers'] as const,
  list: () => [...customerKeys.all, 'list'] as const,
};

const firstPage: string | null = null;

export function useCustomers() {
  return useInfiniteQuery({
    queryKey: customerKeys.list(),
    queryFn: ({ pageParam }) => api.call('GET /customers', pageParam === null ? {} : { cursor: pageParam }),
    initialPageParam: firstPage,
    getNextPageParam: (page) => page.nextCursor,
  });
}

interface CustomerValues {
  readonly name: string;
  readonly email: string | null;
  readonly note: string | null;
}

export function useCreateCustomer() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (values: CustomerValues) => api.call('POST /customers', values),
    onSettled: () => queryClient.invalidateQueries({ queryKey: customerKeys.all }),
  });
}

export function useUpdateCustomer(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (values: CustomerValues) => api.call('PATCH /customers/:id', { id, ...values }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: customerKeys.all }),
  });
}

// Delete: waits for the updated list, so the focus can then go to the table or the empty state.
export function useDeleteCustomer() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.call('DELETE /customers/:id', { id }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: customerKeys.all }),
  });
}

import { keepPreviousData, useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import type { z } from 'zod';
import type { customersCreateInput, customersSearch, customersUpdateInput } from '#shared/contracts/customers.ts';
import { api } from '#web/lib/api.ts';

// Resource customers (spec docs/specs/customers.md), made by pnpm new:resource.
// List per page with cursor (only here, not in the URL), search and sort from the search params; create, update and delete invalidate the list.
export const customersKeys = {
  all: ['customers'] as const,
  list: (search: CustomersListSearch) => [...customersKeys.all, 'list', search] as const,
};

export type CustomersListSearch = z.output<typeof customersSearch.web>;

const firstPage: string | null = null;

// Search and sort values are in the query key: every change starts at the first page; the previous rows stay until the answer is there.
export function useCustomers(search: CustomersListSearch) {
  return useInfiniteQuery({
    queryKey: customersKeys.list(search),
    queryFn: ({ pageParam }) =>
      api.call('GET /customers', { ...search, ...(pageParam === null ? {} : { cursor: pageParam }) }),
    initialPageParam: firstPage,
    getNextPageParam: (page) => page.nextCursor,
    placeholderData: keepPreviousData,
  });
}

export function useCreateCustomers() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: z.input<typeof customersCreateInput>) => api.call('POST /customers', input),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: customersKeys.all }),
  });
}

export function useUpdateCustomers() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: z.input<typeof customersUpdateInput>) => api.call('PATCH /customers/:id', input),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: customersKeys.all }),
  });
}

export function useDeleteCustomers() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.call('DELETE /customers/:id', { id }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: customersKeys.all }),
  });
}

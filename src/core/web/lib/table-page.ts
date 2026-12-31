import { hashKey, keepPreviousData, useQueryClient, type QueryKey, type UseQueryOptions } from '@tanstack/react-query';
import { useEffect } from 'react';
import type { TableAnswer } from '../../shared/table-search.ts';

// The options of the query of a paged table (spec page-buttons, design 3); useQuery itself stays in queries.ts. An
// answer can hold another page than was asked, because the asked one no longer exists. It is then also stored under its
// own page, so that the corrected address finds it, and leaves the cache again when the asked page is left.
export function useTablePage<
  Search extends { readonly page?: number | undefined },
  Answer extends TableAnswer,
>(options: {
  readonly search: Search;
  readonly queryKey: (search: Search) => QueryKey;
  readonly fetchPage: (search: Search) => Promise<Answer>;
}): UseQueryOptions<Answer> {
  const { search, queryKey, fetchPage } = options;
  const client = useQueryClient();
  const key = queryKey(search);
  const asked = search.page ?? 1;
  // The hash, not the key: the key is a new array on every render, and then the answer in use would be removed.
  const hash = hashKey(key);
  useEffect(
    () => () => {
      const cache = client.getQueryCache();
      const left = cache.get<Answer>(hash);
      if (left?.state.data !== undefined && left.state.data.page !== asked) cache.remove(left);
    },
    [client, hash, asked],
  );
  return {
    queryKey: key,
    // Reading the signal makes TanStack Query cancel the request when nobody looks at this key any more; then nothing
    // is stored, so a late answer cannot bring back a page the user has left.
    queryFn: async ({ signal }) => {
      const answer = await fetchPage(search);
      if (!signal.aborted && answer.page !== asked) {
        client.setQueryData(queryKey({ ...search, page: answer.page === 1 ? undefined : answer.page }), answer);
      }
      return answer;
    },
    placeholderData: keepPreviousData,
  };
}

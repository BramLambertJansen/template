import type { QueryKey, UseQueryOptions } from '@tanstack/react-query';
import type { TableAnswer } from '../../shared/table-search.ts';

// The options of the query of a paged table (spec page-buttons); useQuery itself stays in queries.ts.
export function useTablePage<
  Search extends { readonly page?: number | undefined },
  Answer extends TableAnswer,
>(options: {
  readonly search: Search;
  readonly queryKey: (search: Search) => QueryKey;
  readonly fetchPage: (search: Search) => Promise<Answer>;
}): UseQueryOptions<Answer> {
  const { search, queryKey, fetchPage } = options;
  return { queryKey: queryKey(search), queryFn: () => fetchPage(search) };
}

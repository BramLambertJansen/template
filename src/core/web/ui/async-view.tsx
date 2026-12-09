import type { UseInfiniteQueryResult, UseQueryResult } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { uiTexts } from '../copy/ui.ts';
import { ApiError } from '../lib/api-client.ts';
import { Button } from './button.tsx';
import { ErrorReference } from './error-reference.tsx';
import { useErrorText } from './error-texts.tsx';

interface AsyncViewProps<Data> {
  readonly query: UseQueryResult<Data> | UseInfiniteQueryResult<Data>;
  // When the data counts as empty (e.g. an empty list); emptyText then shows instead of children.
  readonly isEmpty?: (data: Data) => boolean;
  readonly emptyText?: string;
  readonly emptyContent?: ReactNode;
  readonly refresh?: { readonly refreshingLabel: string; readonly staleLabel: string };
  readonly children: (data: Data) => ReactNode;
}

// An infinite list where only the next page failed: the loaded pages are still in data (TanStack v5), so the list
// stays, with a notice below it that refetches only that page (fetchNextPage, not refetch). With refresh the stale
// notice shows the error (resource-generator/AC-6); its "Opnieuw proberen" then also fetches only that page.
function nextPageFailed<Data>(query: AsyncViewProps<Data>['query']): query is UseInfiniteQueryResult<Data> {
  return 'isFetchNextPageError' in query && query.isFetchNextPageError && query.data !== undefined;
}

function NextPageError<Data>({ query }: { readonly query: UseInfiniteQueryResult<Data> }) {
  const errorText = useErrorText();
  return (
    <div role="alert" className="flex flex-col items-start gap-2">
      <p className="text-sm text-destructive">
        {uiTexts.loadMoreFailed} {errorText(query.error)}
      </p>
      <ErrorReference error={query.error} />
      <Button variant="outline" busy={query.isFetchingNextPage} onClick={() => void query.fetchNextPage()}>
        {uiTexts.retry}
      </Button>
    </div>
  );
}

// Opt-in refreshing (prop refresh): a status while fetching and a stale notice on an error, above the data.
function RefreshStatus<Data>({
  query,
  refresh,
  failed,
  nextPage,
}: {
  readonly query: AsyncViewProps<Data>['query'];
  readonly refresh: NonNullable<AsyncViewProps<Data>['refresh']>;
  readonly failed: boolean;
  readonly nextPage: boolean;
}) {
  const errorText = useErrorText();
  return (
    <div className="flex flex-col items-start gap-2">
      <p role="status" className="text-sm text-muted-foreground">
        {query.isFetching ? refresh.refreshingLabel : ''}
      </p>
      {failed ? (
        <div role="alert" className="flex flex-col items-start gap-2">
          <p>
            {refresh.staleLabel} {errorText(query.error)}
          </p>
          <ErrorReference error={query.error} />
          <Button
            variant="outline"
            busy={query.isFetching}
            onClick={() => void (nextPage && 'fetchNextPage' in query ? query.fetchNextPage() : query.refetch())}
          >
            {uiTexts.retry}
          </Button>
        </div>
      ) : null}
    </div>
  );
}

// With refresh the data stays on a server error; a 4xx always replaces it with the error view.
function retainsData<Data>(query: AsyncViewProps<Data>['query'], refresh: AsyncViewProps<Data>['refresh']): boolean {
  return (
    refresh !== undefined && query.data !== undefined && !(query.error instanceof ApiError && query.error.status < 500)
  );
}

// Loading, error, empty and data in one place (framework §5): features never read isLoading or isError themselves.
export function AsyncView<Data>({
  query,
  isEmpty,
  emptyText = uiTexts.empty,
  emptyContent,
  refresh,
  children,
}: AsyncViewProps<Data>) {
  const errorText = useErrorText();
  if (query.isPending) {
    return (
      <p role="status" className="text-sm text-muted-foreground">
        {uiTexts.loading}
      </p>
    );
  }
  const nextPage = nextPageFailed(query);
  if (query.isError && !retainsData(query, refresh) && !nextPage) {
    return (
      <div role="alert" className="flex flex-col items-start gap-3">
        <p className="text-sm text-destructive">{errorText(query.error)}</p>
        <ErrorReference error={query.error} />
        <Button variant="outline" onClick={() => void query.refetch()}>
          {uiTexts.retry}
        </Button>
      </div>
    );
  }
  if (query.data === undefined) return null;
  return (
    <>
      {refresh === undefined ? null : (
        <RefreshStatus query={query} refresh={refresh} failed={query.isError} nextPage={nextPage} />
      )}
      {isEmpty?.(query.data) === true
        ? (emptyContent ?? <p className="text-sm text-muted-foreground">{emptyText}</p>)
        : children(query.data)}
      {nextPage && refresh === undefined ? <NextPageError query={query} /> : null}
    </>
  );
}

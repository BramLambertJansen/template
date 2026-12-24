import type { UseInfiniteQueryResult, UseQueryResult } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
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

// While a new fetch runs, TanStack keeps the old error but already gives the direction of the new fetch. The notice must
// name the action that failed, so the answer of the last settled state holds until the fetch settles.
function useFailedNextPage<Data>(query: AsyncViewProps<Data>['query']): UseInfiniteQueryResult<Data> | null {
  const current = nextPageFailed(query);
  const [settled, setSettled] = useState(current);
  if (!query.isFetching && settled !== current) setSettled(current);
  const failed = query.isFetching ? settled && query.isError && query.data !== undefined : current;
  return failed && 'fetchNextPage' in query ? query : null;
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

// A failed background refresh without the prop refresh: a notice above the content, which stays mounted.
function RefreshError<Data>({ query }: { readonly query: AsyncViewProps<Data>['query'] }) {
  const errorText = useErrorText();
  return (
    <div role="alert" className="flex flex-col items-start gap-2">
      <p className="text-sm text-destructive">
        {uiTexts.refreshFailed} {errorText(query.error)}
      </p>
      <ErrorReference error={query.error} />
      <Button variant="outline" busy={query.isFetching} onClick={() => void query.refetch()}>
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

// Loaded data stays on a server or network error and on a 429 (try again later); any other 4xx says the data may no
// longer be shown, so the error view replaces it.
function retainsData<Data>(query: AsyncViewProps<Data>['query']): boolean {
  const { error } = query;
  return query.data !== undefined && !(error instanceof ApiError && error.status < 500 && error.status !== 429);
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
  const failedPage = useFailedNextPage(query);
  const nextPage = failedPage !== null;
  if (query.isPending) {
    return (
      <p role="status" className="text-sm text-muted-foreground">
        {uiTexts.loading}
      </p>
    );
  }
  if (query.isError && !retainsData(query) && !nextPage) {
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
      {/* One child slot for both, so the content never remounts when a notice appears or goes. */}
      {refresh !== undefined ? (
        <RefreshStatus query={query} refresh={refresh} failed={query.isError} nextPage={nextPage} />
      ) : query.isError && !nextPage ? (
        <RefreshError query={query} />
      ) : null}
      {isEmpty?.(query.data) === true
        ? (emptyContent ?? <p className="text-sm text-muted-foreground">{emptyText}</p>)
        : children(query.data)}
      {failedPage !== null && refresh === undefined ? <NextPageError query={failedPage} /> : null}
    </>
  );
}

import type { UseInfiniteQueryResult, UseQueryResult } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { ApiError } from '../lib/api-client.ts';
import { Button } from './button.tsx';
import { ErrorReference } from './error-reference.tsx';
import { useErrorText } from './error-texts.tsx';
import { Skeleton } from './skeleton.tsx';
import { useUiTexts } from './ui-language.tsx';

interface AsyncViewProps<Data> {
  readonly query: UseQueryResult<Data> | UseInfiniteQueryResult<Data>;
  // When the data counts as empty (e.g. an empty list); emptyText then shows instead of children.
  readonly isEmpty?: (data: Data) => boolean;
  readonly emptyText?: string;
  readonly emptyContent?: ReactNode;
  readonly refresh?: { readonly refreshingLabel: string; readonly staleLabel: string };
  // What shows while the first load runs, by default three lines of Skeleton.
  readonly skeleton?: ReactNode;
  readonly children: (data: Data) => ReactNode;
}

// An infinite list where only the next page failed: the loaded pages are still in data (TanStack v5), so the list
// stays, with a notice below it that refetches only that page (fetchNextPage, not refetch). With refresh the stale
// notice shows the error (resource-generator/AC-6); its "Opnieuw proberen" then also fetches only that page.
// Which kind of fetch failed is read once per error: TanStack derives isFetchNextPageError from the fetch that runs now,
// so during a new fetch it would change the notice, its retry and whether the list stays.
function useNextPageFailed<Data>(query: AsyncViewProps<Data>['query']): boolean {
  const current = {
    count: query.errorUpdateCount,
    error: query.error,
    nextPage: 'isFetchNextPageError' in query && query.isFetchNextPageError,
  };
  const [seen, setSeen] = useState(current);
  const isNew = seen.count !== current.count || seen.error !== current.error;
  if (isNew) setSeen(current);
  return (isNew ? current : seen).nextPage && query.isError && query.data !== undefined;
}

function NextPageError<Data>({ query }: { readonly query: AsyncViewProps<Data>['query'] }) {
  const errorText = useErrorText();
  const uiTexts = useUiTexts();
  if (!('fetchNextPage' in query)) return null;
  return (
    <div role="alert" className="flex flex-col items-start gap-2">
      <p className="text-sm text-destructive">
        {uiTexts.loadMoreFailed} {errorText(query.error)}
      </p>
      <ErrorReference error={query.error} />
      <Button variant="outline" busy={query.isFetching} onClick={() => void query.fetchNextPage()}>
        {uiTexts.retry}
      </Button>
    </div>
  );
}

// A failed background refresh without the prop refresh: a notice above the content, which stays mounted.
function RefreshError<Data>({ query }: { readonly query: AsyncViewProps<Data>['query'] }) {
  const errorText = useErrorText();
  const uiTexts = useUiTexts();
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
  const uiTexts = useUiTexts();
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

// The first load. Delay and fade are CSS (skeleton-wait): while hidden the skeleton takes its room and the status is not
// heard.
const loadingView = (text: string, skeleton: ReactNode) => (
  <div className="skeleton-wait w-full">
    <p role="status" className="sr-only">
      {text}
    </p>
    {skeleton ?? <Skeleton />}
  </div>
);

// Loading, error, empty and data in one place (framework §5): features never read isLoading or isError themselves.
/** @purpose Handles loading, failed, empty and loaded states of a query. Also: spinner, fetch, retry, pending, request. */
export function AsyncView<Data>({ query, children, ...options }: AsyncViewProps<Data>) {
  const { isEmpty, emptyText, emptyContent, refresh, skeleton } = options;
  const errorText = useErrorText();
  const uiTexts = useUiTexts();
  const nextPage = useNextPageFailed(query);
  if (query.isPending) return loadingView(uiTexts.loading, skeleton);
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
        ? (emptyContent ?? <p className="text-sm text-muted-foreground">{emptyText ?? uiTexts.empty}</p>)
        : children(query.data)}
      {nextPage && refresh === undefined ? <NextPageError query={query} /> : null}
    </>
  );
}

import type { UseInfiniteQueryResult, UseQueryResult } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { uiTexts } from '../copy/ui.ts';
import { ApiError } from '../lib/api-client.ts';
import { Button } from './button.tsx';
import { ErrorReference } from './error-reference.tsx';
import { useErrorText } from './error-texts.tsx';

interface AsyncViewProps<Data> {
  readonly query: UseQueryResult<Data> | UseInfiniteQueryResult<Data>;
  // Wanneer de data als leeg telt (bijv. een lege lijst); dan staat emptyText er in plaats van children.
  readonly isEmpty?: (data: Data) => boolean;
  readonly emptyText?: string;
  readonly emptyContent?: ReactNode;
  readonly refresh?: { readonly refreshingLabel: string; readonly staleLabel: string };
  readonly children: (data: Data) => ReactNode;
}

// Een oneindige lijst waarvan alleen de volgende pagina faalde: de geladen pagina's staan nog in data (TanStack v5), dus
// blijft de lijst staan met eronder een melding die alleen die pagina opnieuw ophaalt (fetchNextPage, niet refetch). Met
// refresh toont de verouderd-melding de fout (resource-generator/AC-6); haar "Opnieuw proberen" haalt dan ook alleen die
// pagina op.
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

// Verversen met opt-in (prop refresh): status tijdens het ophalen en een verouderd-melding bij een fout, boven de data.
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

// Met refresh blijft de data bij een serverfout staan; een 4xx vervangt hem altijd door de foutweergave.
function retainsData<Data>(query: AsyncViewProps<Data>['query'], refresh: AsyncViewProps<Data>['refresh']): boolean {
  return (
    refresh !== undefined && query.data !== undefined && !(query.error instanceof ApiError && query.error.status < 500)
  );
}

// Laden, fout, leeg en data op één plek (framework §5): features lezen nooit zelf isLoading of isError.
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

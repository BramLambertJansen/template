import { useId, useRef } from 'react';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import { ApiError } from '#core/web/lib/api-client.ts';

// Handmatig afronden maakt refetchtoestanden bereikbaar zonder timers of netwerkmocks.
export function useRefreshExampleQuery() {
  const instance = useId();
  const release = useRef<{ resolve: (data: string[]) => void; reject: (error: Error) => void } | null>(null);
  useEffect(
    () => () => {
      release.current?.reject(new Error('Voorbeeld gesloten'));
    },
    [],
  );
  const query = useQuery({
    queryKey: ['design-system', 'refresh', instance],
    initialData: ['Bestaande gegevens'],
    staleTime: Infinity,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
    queryFn: () =>
      new Promise<string[]>((resolve, reject) => {
        release.current = { resolve, reject };
      }),
  });
  const finish = (fail: boolean) => {
    if (fail) release.current?.reject(new Error('Voorbeeldfout'));
    else release.current?.resolve(['Vernieuwde gegevens']);
    release.current = null;
  };
  return { query, finish };
}

// Spec web-kit-correctheid: een oneindige lijst waarvan de tweede pagina de eerste keer faalt; lokaal, geen API.
const NEXT_PAGE_EXAMPLE = [
  { items: ['Anna', 'Bert'], next: 1 },
  { items: ['Cor', 'Dirk'], next: null },
] as const;

export function useNextPageExampleQuery() {
  const instance = useId();
  const failed = useRef(false);
  return useInfiniteQuery({
    queryKey: ['design-system', 'next-page', instance],
    initialPageParam: 0,
    getNextPageParam: (page: (typeof NEXT_PAGE_EXAMPLE)[number]) => page.next,
    retry: false,
    refetchOnWindowFocus: false,
    staleTime: Infinity,
    gcTime: 0,
    queryFn: ({ pageParam }) => {
      if (pageParam === 1 && !failed.current) {
        failed.current = true;
        return Promise.reject(new ApiError('INTERNAL_ERROR', 500, 'voorbeeld-ref-2'));
      }
      return Promise.resolve(NEXT_PAGE_EXAMPLE[pageParam === 1 ? 1 : 0]);
    },
  });
}

// Alleen lokale voorbeelddata; deze queries doen geen API-aanroep (design-system/AC-10).
export function useEmptyExampleQuery() {
  return useQuery({ queryKey: ['design-system', 'empty'], queryFn: () => Promise.resolve<string[]>([]) });
}

// Iedere instantie/keuze heeft een eigen lokale query; laden blijft staan, de eerste fout kan met retry herstellen.
export function useStateExampleQuery(mode: string, run: number) {
  const instance = useId();
  const failedRun = useRef<number | null>(null);
  return useQuery({
    queryKey: ['design-system', 'states', instance, mode, run],
    enabled: mode !== 'loading',
    retry: false,
    retryOnMount: false,
    refetchOnWindowFocus: false,
    staleTime: Infinity,
    gcTime: 0,
    queryFn: () => {
      if (mode === 'error' && failedRun.current !== run) {
        failedRun.current = run;
        throw new Error('Voorbeeldfout');
      }
      return Promise.resolve(mode === 'empty' ? [] : ['Voorbeeld geladen.']);
    },
  });
}

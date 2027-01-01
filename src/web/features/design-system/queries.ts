import { useId, useRef } from 'react';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import { ApiError } from '#core/web/lib/api-client.ts';

// Finishing by hand makes refetch states reachable without timers or network mocks.
export function useRefreshExampleQuery() {
  const instance = useId();
  const release = useRef<{ resolve: (data: string[]) => void; reject: (error: Error) => void } | null>(null);
  useEffect(
    () => () => {
      release.current?.reject(new Error('Example closed'));
    },
    [],
  );
  const query = useQuery({
    queryKey: ['design-system', 'refresh', instance],
    initialData: ['Existing data'],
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
    if (fail) release.current?.reject(new Error('Example error'));
    else release.current?.resolve(['Refreshed data']);
    release.current = null;
  };
  return { query, finish };
}

// Spec web-kit-correctheid: an infinite list whose second page fails the first time; local, no API.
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
        return Promise.reject(new ApiError('INTERNAL_ERROR', 500, 'example-ref-2'));
      }
      return Promise.resolve(NEXT_PAGE_EXAMPLE[pageParam === 1 ? 1 : 0]);
    },
  });
}

// Spec loading-and-messages: there at once, and after each press of the button only two seconds later.
const SLOW_EXAMPLE = ['Anna', 'Bert', 'Cor'];

export function useSlowExampleQuery(run: number) {
  const instance = useId();
  return useQuery({
    queryKey: ['design-system', 'slow', instance, run],
    ...(run === 0 ? { initialData: SLOW_EXAMPLE } : {}),
    gcTime: 0,
    staleTime: Infinity,
    queryFn: () =>
      new Promise<string[]>((resolve) => {
        setTimeout(resolve, 2000, SLOW_EXAMPLE);
      }),
  });
}

// Local sample data only; these queries make no API call (design-system/AC-10).
export function useEmptyExampleQuery() {
  return useQuery({ queryKey: ['design-system', 'empty'], queryFn: () => Promise.resolve<string[]>([]) });
}

// Every instance/choice has its own local query; loading stays, the first error can recover with retry.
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
        throw new Error('Example error');
      }
      return Promise.resolve(mode === 'empty' ? [] : ['Example loaded.']);
    },
  });
}

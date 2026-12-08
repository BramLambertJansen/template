import { useQuery } from '@tanstack/react-query';
import { api } from '#web/lib/api.ts';

// Version and build of the server for the footer of the shell (spec release-versie, addendum): once per session, no
// retry. buildInfo() never throws; null means no footer.
// enabled=false (on /design-system): no call.
export function useBuildInfo(enabled: boolean) {
  return useQuery({
    enabled,
    queryKey: ['build-info'],
    queryFn: () => api.buildInfo(),
    staleTime: Infinity,
    gcTime: Infinity,
    retry: false,
    refetchOnWindowFocus: false,
  });
}

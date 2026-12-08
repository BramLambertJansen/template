import { useQuery } from '@tanstack/react-query';
import { meQuery } from '#web/lib/session.ts';

// The current role for the dev role switcher: also on /login (then 401, no new attempt; the switcher then shows no
// role).
export function useCurrentRole() {
  return useQuery({ ...meQuery, retry: false }).data?.role;
}

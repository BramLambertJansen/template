import type { QueryClient } from '@tanstack/react-query';
import type { useNavigate } from '@tanstack/react-router';
import { api } from '#web/lib/api.ts';
import { actorFromMe, homeFor } from '#web/lib/session.ts';

// Local only (ADR 0043; src/web/dev is empty in the production bundle): really log in as the seed account of the role,
// empty the cache, go to the start of that role.
export async function switchRole(
  role: string,
  queryClient: QueryClient,
  navigate: ReturnType<typeof useNavigate>,
): Promise<void> {
  await api.devLoginAs(role);
  queryClient.clear();
  await navigate({ href: homeFor(actorFromMe({ role })) });
}

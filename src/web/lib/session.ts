import { queryOptions, type QueryClient } from '@tanstack/react-query';
import { redirect } from '@tanstack/react-router';
import type { z } from 'zod';
import type { CanActor } from '#core/shared/can.ts';
import { ApiError } from '#core/web/lib/api-client.ts';
import { createGuard } from '#core/web/lib/guard.ts';
import type { meOutput } from '#shared/contracts/me.ts';
import { permissions } from '#shared/permissions.ts';
import { roles } from '#shared/roles.ts';
import { api } from './api.ts';

// The context of every route (main.tsx) and the can() guard of the app: `beforeLoad: guard('accounts:read')`.
export interface RouterContext {
  readonly queryClient: QueryClient;
}

export const LOGIN_PATH = '/login';
const REDIRECT_ORIGIN = 'https://redirect.invalid';

// The session cookie is shared between tabs: another tab may have signed in as someone else. Then nothing of the
// previous user stays in this one: every other query (also under `me`) and every mutation goes.
function forgetPreviousUser(client: QueryClient): void {
  client.removeQueries({ predicate: ({ queryKey }) => queryKey.length !== 1 || queryKey[0] !== 'me' });
  client.getMutationCache().clear();
}

export const meQuery = queryOptions({
  queryKey: ['me'],
  queryFn: async ({ client }) => {
    const me = await api.call('GET /me', {});
    const previous = client.getQueryData<z.output<typeof meOutput>>(['me']);
    if (previous !== undefined && previous.id !== me.id) forgetPreviousUser(client);
    return me;
  },
  // Back on the tab: check at once, not only after the staleTime.
  refetchOnWindowFocus: 'always',
});

// /api/me gives no session strength, but an admin role only gets /me with an MFA session (me:read; core requires MFA
// for every permission of an admin role from the registry). For another role the strength does not count in can().
export function actorFromMe(me: { readonly role: string }): CanActor {
  return { role: me.role, sessionStrength: roles.isBeheer(me.role) ? 'mfa' : 'password' };
}

// After login (spec accountbeheer, spec rollenregister): whoever may see accounts goes to /admin, the rest to /.
export function homeFor(actor: CanActor): '/' | '/admin' {
  return permissions.can(actor, 'accounts:read') ? '/admin' : '/';
}

// Only a path within the app as the return path after login; never another origin (//host) or the login page itself.
export function safeRedirect(target: string | undefined): string | null {
  if (target === undefined || !target.startsWith('/') || target.startsWith('//')) return null;
  try {
    // URL also normalises backslashes, tabs/line breaks and dot segments, like the browser.
    const normalized = target.replaceAll('\\', '/').replaceAll('\t', '').replaceAll('\r', '').replaceAll('\n', '');
    if (normalized.startsWith('//')) return null;
    const resolved = new URL(normalized, REDIRECT_ORIGIN);
    return resolved.origin !== REDIRECT_ORIGIN || resolved.pathname.startsWith(LOGIN_PATH) ? null : target;
  } catch {
    return null;
  }
}

// There was a session in this tab (the actor is in the cache): then a 401 is an expired session, not a first visit.
export function hadSession(queryClient: QueryClient): boolean {
  return queryClient.getQueryData(meQuery.queryKey) !== undefined;
}

// An established 401 must never send back into the app through a fresh actor cache. Also clear data of the previous
// account.
export function expireSession(queryClient: QueryClient): boolean {
  if (!hadSession(queryClient)) return false;
  queryClient.clear();
  return true;
}

// MFA_REQUIRED while there was a session: another tab signed in as someone who has not enrolled two-step verification
// yet (or this user just became admin). Then to sign-in without the return path, which may show the previous user's
// data. No side effect, because a preload runs this too: AppLayout clears the session.
async function loadActor({ queryClient }: RouterContext): Promise<CanActor> {
  // Remembered beforehand: AppLayout may clear the cache while /me is still on its way.
  const signedIn = hadSession(queryClient);
  try {
    return actorFromMe(await queryClient.query(meQuery));
  } catch (error) {
    if (signedIn && error instanceof ApiError && error.code === 'MFA_REQUIRED')
      redirect({ href: `${LOGIN_PATH}?sessie=verlopen`, throw: true });
    throw error;
  }
}

export const guard = createGuard({
  permissions,
  loadActor,
  loginPath: LOGIN_PATH,
  loginSearch: ({ queryClient }: RouterContext) => (hadSession(queryClient) ? { sessie: 'verlopen' } : {}),
});

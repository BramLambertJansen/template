import { queryOptions, type QueryClient } from '@tanstack/react-query';
import type { CanActor } from '#core/shared/can.ts';
import { createGuard } from '#core/web/lib/guard.ts';
import { permissions } from '#shared/permissions.ts';
import { roles } from '#shared/roles.ts';
import { api } from './api.ts';

// The context of every route (main.tsx) and the can() guard of the app: `beforeLoad: guard('accounts:read')`.
export interface RouterContext {
  readonly queryClient: QueryClient;
}

export const LOGIN_PATH = '/login';
const REDIRECT_ORIGIN = 'https://redirect.invalid';

export const meQuery = queryOptions({ queryKey: ['me'], queryFn: () => api.call('GET /me', {}) });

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

export const guard = createGuard({
  permissions,
  loadActor: async ({ queryClient }: RouterContext) => actorFromMe(await queryClient.query(meQuery)),
  loginPath: LOGIN_PATH,
  loginSearch: ({ queryClient }: RouterContext) => (hadSession(queryClient) ? { sessie: 'verlopen' } : {}),
});

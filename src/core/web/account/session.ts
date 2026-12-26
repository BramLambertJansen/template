import type { QueryClient } from '@tanstack/react-query';
import { redirect } from '@tanstack/react-router';
import type { AccountPaths } from '../../shared/account/paths.ts';
import type { CanActor, KitPermission, PermissionCheck } from '../../shared/can.ts';
import { ApiError } from '../lib/api-client.ts';
import type { GuardConfig } from '../lib/guard.ts';
import { isLeaving } from './idle-leave.ts';
import type { AccountRouterContext, AccountWeb, LoginSearch } from './types.ts';
import { meQuery } from './queries.ts';

// The session as the guard and the screens see it, with the permissions and the paths of the app.
const REDIRECT_ORIGIN = 'https://redirect.invalid';

// There was a session in this tab (the actor is in the cache): then a 401 is an expired session, not a first visit.
function hadSession(queryClient: QueryClient): boolean {
  return queryClient.getQueryData(meQuery.queryKey) !== undefined;
}

// An established 401 must never send back into the app through a fresh actor cache. Also clear data of the previous
// account. Not while the tab leaves after the idle time: then nothing else navigates.
export function expireSession(queryClient: QueryClient): boolean {
  if (isLeaving(queryClient) || !hadSession(queryClient)) return false;
  queryClient.clear();
  return true;
}

// Only a path within the app as the return path after login; never another origin (//host), the login page or a path
// below it.
function safeRedirect(target: string | undefined, loginPath: string): string | null {
  if (target === undefined || !target.startsWith('/') || target.startsWith('//')) return null;
  try {
    // URL also normalises backslashes, tabs/line breaks and dot segments, like the browser.
    const normalized = target.replaceAll('\\', '/').replaceAll('\t', '').replaceAll('\r', '').replaceAll('\n', '');
    if (normalized.startsWith('//')) return null;
    const { origin, pathname } = new URL(normalized, REDIRECT_ORIGIN);
    const onLogin = pathname === loginPath || pathname.startsWith(`${loginPath}/`);
    return origin !== REDIRECT_ORIGIN || onLogin ? null : target;
  } catch {
    return null;
  }
}

function loginHref(search: LoginSearch, loginPath: string): string {
  const given = new URLSearchParams();
  for (const [key, value] of Object.entries(search)) {
    if (value !== undefined) given.set(key, String(value));
  }
  return given.size === 0 ? loginPath : `${loginPath}?${given.toString()}`;
}

type Session = Pick<AccountWeb, 'guardConfig' | 'loginHref' | 'safeRedirect' | 'homeFor' | 'actorFromMe'>;

export function createSession(permissions: PermissionCheck<KitPermission>, paths: AccountPaths): Session {
  // /api/me gives no session strength, but an admin role only gets /me with an MFA session (me:read; core requires MFA
  // for every permission of an admin role from the registry). For another role the strength does not count in can().
  const actorFromMe = (me: { readonly role: string }): CanActor => ({
    role: me.role,
    sessionStrength: permissions.roles.isBeheer(me.role) ? 'mfa' : 'password',
  });
  // MFA_REQUIRED while there was a session: another tab signed in as someone who has not enrolled two-step verification
  // yet (or this user just became admin). Then to sign-in without the return path, which may show the previous user's
  // data. No side effect, because a preload runs this too: the layout of the app clears the session.
  const loadActor = async ({ queryClient }: AccountRouterContext): Promise<CanActor> => {
    // Remembered beforehand: the layout may clear the cache while /me is still on its way.
    const signedIn = hadSession(queryClient);
    try {
      return actorFromMe(await queryClient.query(meQuery));
    } catch (error) {
      if (signedIn && error instanceof ApiError && error.code === 'MFA_REQUIRED')
        redirect({ href: loginHref({ sessie: 'verlopen' }, paths.login), throw: true });
      throw error;
    }
  };
  const guardConfig: Omit<GuardConfig<string, AccountRouterContext>, 'permissions'> = {
    loadActor,
    loginPath: paths.login,
    loginSearch: ({ queryClient }) => (hadSession(queryClient) ? { sessie: 'verlopen' } : {}),
  };
  return {
    guardConfig,
    actorFromMe,
    // After login (spec accountbeheer, spec rollenregister): whoever may see accounts goes to the admin start, the rest
    // to the start of the app.
    homeFor: (actor) => (permissions.can(actor, 'accounts:read') ? paths.adminHome : paths.home),
    loginHref: (search) => loginHref(search, paths.login),
    safeRedirect: (target) => safeRedirect(target, paths.login),
  };
}

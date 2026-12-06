import { queryOptions, type QueryClient } from '@tanstack/react-query';
import type { CanActor } from '#core/shared/can.ts';
import { createGuard } from '#core/web/lib/guard.ts';
import { permissions } from '#shared/permissions.ts';
import { roles } from '#shared/roles.ts';
import { api } from './api.ts';

// De context van elke route (main.tsx) en de can()-guard van de app: `beforeLoad: guard('accounts:read')`.
export interface RouterContext {
  readonly queryClient: QueryClient;
}

export const LOGIN_PATH = '/login';
const REDIRECT_ORIGIN = 'https://redirect.invalid';

export const meQuery = queryOptions({ queryKey: ['me'], queryFn: () => api.call('GET /me', {}) });

// /api/me geeft geen sessiesterkte, maar een beheerrol krijgt /me alleen met een MFA-sessie (me:read; core eist MFA voor
// elke permissie van een beheerrol uit het register). Voor een andere rol telt de sterkte in can() niet.
export function actorFromMe(me: { readonly role: string }): CanActor {
  return { role: me.role, sessionStrength: roles.isBeheer(me.role) ? 'mfa' : 'password' };
}

// Na inloggen (spec accountbeheer, spec rollenregister): wie accounts mag zien naar /admin, de rest naar /.
export function homeFor(actor: CanActor): '/' | '/admin' {
  return permissions.can(actor, 'accounts:read') ? '/admin' : '/';
}

// Alleen een pad binnen de app als terugweg na inloggen; nooit een andere origin (//host) of de inlogpagina zelf.
export function safeRedirect(target: string | undefined): string | null {
  if (target === undefined || !target.startsWith('/') || target.startsWith('//')) return null;
  try {
    // URL normaliseert ook backslashes, tabs/regeleinden en dot-segmenten, zoals de browser.
    const normalized = target.replaceAll('\\', '/').replaceAll('\t', '').replaceAll('\r', '').replaceAll('\n', '');
    if (normalized.startsWith('//')) return null;
    const resolved = new URL(normalized, REDIRECT_ORIGIN);
    return resolved.origin !== REDIRECT_ORIGIN || resolved.pathname.startsWith(LOGIN_PATH) ? null : target;
  } catch {
    return null;
  }
}

// Er was een sessie in dit tabblad (de actor staat in de cache): dan is een 401 een verlopen sessie, geen eerste bezoek.
export function hadSession(queryClient: QueryClient): boolean {
  return queryClient.getQueryData(meQuery.queryKey) !== undefined;
}

// Een vastgestelde 401 mag nooit via een verse actorcache terug naar de app sturen. Wis ook data van het vorige account.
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

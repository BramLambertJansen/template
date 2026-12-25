import { redirect } from '@tanstack/react-router';
import type { CanActor, PermissionCheck } from '../../shared/can.ts';
import { ApiError } from './api-client.ts';

// The can() guard for every screen route (framework §5): `beforeLoad: guard('accounts:read')`. The same can() as the API;
// the API stays the real check. Not signed in or still without MFA → to sign-in; no permission → ForbiddenError, which the
// route's ErrorBoundary shows ("Je hebt geen toegang tot deze pagina.").

export class ForbiddenError extends Error {
  constructor() {
    super('FORBIDDEN');
    this.name = 'ForbiddenError';
  }
}

export interface GuardConfig<Permission extends string, Context> {
  readonly permissions: PermissionCheck<Permission>;
  // The actor of the current session; null or an ApiError UNAUTHENTICATED/MFA_REQUIRED = not (fully) signed in.
  readonly loadActor: (context: Context) => Promise<CanActor | null>;
  readonly loginPath: string;
  // Extra search params for the sign-in page, e.g. a notice that the session has expired.
  readonly loginSearch?: (context: Context) => Readonly<Record<string, string>>;
}

async function actorOrNull<Context>(
  loadActor: (context: Context) => Promise<CanActor | null>,
  context: Context,
): Promise<CanActor | null> {
  try {
    return await loadActor(context);
  } catch (error) {
    if (error instanceof ApiError && (error.code === 'UNAUTHENTICATED' || error.code === 'MFA_REQUIRED')) return null;
    throw error;
  }
}

interface BeforeLoad<Context> {
  readonly context: Context;
  readonly location: { readonly href: string };
}

export function createGuard<Permission extends string, Context>(config: GuardConfig<Permission, Context>) {
  return (permission: Permission) =>
    async ({ context, location }: BeforeLoad<Context>): Promise<void> => {
      // A 401 can clear the actor cache during loadActor; remember beforehand whether the session had expired.
      const loginSearch = config.loginSearch?.(context);
      const decision = config.permissions.check(await actorOrNull(config.loadActor, context), permission);
      if (decision.ok) return;
      if (decision.code === 'FORBIDDEN') throw new ForbiddenError();
      const search = new URLSearchParams({ redirect: location.href, ...loginSearch });
      // href instead of to: core does not know the app's typed routes. throw: true lets the router throw the redirect.
      redirect({ href: `${config.loginPath}?${search.toString()}`, throw: true });
    };
}

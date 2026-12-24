import type { QueryClient } from '@tanstack/react-query';
import type { AccountContracts } from '../../shared/account/contracts.ts';
import type { AccountPaths } from '../../shared/account/paths.ts';
import type { CanActor, KitPermission, PermissionCheck } from '../../shared/can.ts';
import type { accountTexts } from '../copy/account.ts';
import type { TextsOf } from '../copy/override.ts';
import type { AuthApi } from '../lib/auth.ts';
import type { createGuard, GuardConfig } from '../lib/guard.ts';

// The web side of the account module (ADR 0124): what the app registers and what the screens read. It imports no screen,
// so the router keeps splitting per screen, and it does not touch `window`.
export type AccountTexts = TextsOf<typeof accountTexts>;

export interface AccountRouterContext {
  readonly queryClient: QueryClient;
}

export type AccountScreen = 'accounts';

// The search of the login screen.
export interface LoginSearch {
  readonly redirect?: string;
  readonly ingesteld?: boolean;
  readonly gewijzigd?: boolean;
  readonly sessie?: 'verlopen';
}

type BeforeLoad = ReturnType<ReturnType<typeof createGuard<KitPermission, AccountRouterContext>>>;

// The options of the thin route file per screen: `createFileRoute(…)({ ...accountRoutes.accounts, component })`.
export interface AccountRoutes {
  readonly accounts: {
    readonly beforeLoad: BeforeLoad;
    readonly validateSearch: AccountContracts['accountsSearch']['web'];
  };
}

export interface AccountWeb {
  readonly routes: { readonly [Screen in AccountScreen]: AccountRoutes[Screen] };
  // For the app's own guard: createGuard({ permissions, ...account.guardConfig }).
  readonly guardConfig: Omit<GuardConfig<string, AccountRouterContext>, 'permissions'>;
  readonly texts: AccountTexts;
  readonly paths: AccountPaths;
  readonly contracts: AccountContracts;
  // A role without a name shows its own name.
  readonly roleLabel: (role: string) => string;
  // Made on first use.
  readonly auth: () => AuthApi;
  readonly loginHref: (search: LoginSearch) => string;
  readonly safeRedirect: (target: string | undefined) => string | null;
  readonly homeFor: (actor: CanActor) => string;
  readonly actorFromMe: (me: { readonly role: string }) => CanActor;
}

export function createAccountWeb(config: {
  readonly permissions: PermissionCheck<KitPermission>;
  readonly contracts: AccountContracts;
  readonly paths: AccountPaths;
  readonly texts: AccountTexts;
  readonly roleLabels: Readonly<Record<string, string>>;
}): AccountWeb {
  throw new Error('not implemented', { cause: config });
}

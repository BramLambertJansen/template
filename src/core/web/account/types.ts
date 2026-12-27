import type { QueryClient } from '@tanstack/react-query';
import type { z } from 'zod';
import type { AccountContracts } from '../../shared/account/contracts.ts';
import type { AccountPaths } from '../../shared/account/paths.ts';
import type { CanActor, KitPermission } from '../../shared/can.ts';
import type { accountTexts } from '../copy/account.ts';
import type { TextsOf } from '../../shared/override-texts.ts';
import type { createGuard, GuardConfig } from '../lib/guard.ts';
import type { invitationSearch } from './invitation/search.ts';
import type { loginSearch } from './login/search.ts';
import type { emailConfirmSearch } from './own-account/search.ts';

// What the app registers and what the screens read (createAccountWeb). Apart from it, so the modules that createAccountWeb
// uses can read these types without a cycle.
export type AccountTexts = TextsOf<typeof accountTexts>;

export interface AccountRouterContext {
  readonly queryClient: QueryClient;
}

export type AccountScreen = 'accounts' | 'invitation' | 'account' | 'emailConfirm' | 'login';

// The search of the login screen.
export interface LoginSearch {
  readonly redirect?: string;
  readonly ingesteld?: boolean;
  readonly gewijzigd?: boolean;
  readonly sessie?: 'verlopen';
}

type BeforeLoad = ReturnType<ReturnType<typeof createGuard<KitPermission, AccountRouterContext>>>;

// The beforeLoad of the login screen (skipSignIn). Here and not next to it, so there is no import cycle.
export type LoginBeforeLoad = (options: {
  readonly context: AccountRouterContext;
  readonly search: z.output<typeof loginSearch>;
}) => Promise<void>;

// The options of the thin route file per screen: `createFileRoute(…)({ ...accountRoutes.accounts, component })`.
export interface AccountRoutes {
  readonly accounts: {
    readonly beforeLoad: BeforeLoad;
    readonly validateSearch: AccountContracts['accountsSearch']['web'];
  };
  // No beforeLoad: public.
  readonly invitation: { readonly validateSearch: typeof invitationSearch };
  readonly account: { readonly beforeLoad: BeforeLoad };
  readonly emailConfirm: { readonly beforeLoad: BeforeLoad; readonly validateSearch: typeof emailConfirmSearch };
  // Public: no can() guard.
  readonly login: { readonly beforeLoad: LoginBeforeLoad; readonly validateSearch: typeof loginSearch };
}

export interface AccountWeb {
  readonly routes: { readonly [Screen in AccountScreen]: AccountRoutes[Screen] };
  // For the app's own guard: createGuard({ permissions, ...account.guardConfig }).
  readonly guardConfig: Omit<GuardConfig<string, AccountRouterContext>, 'permissions'>;
  readonly texts: AccountTexts;
  readonly paths: AccountPaths;
  readonly contracts: AccountContracts;
  // Whether the sign-in screen shows the box "stay signed in" (spec stay-signed-in).
  readonly staySignedIn: boolean;
  // A role without a name shows its own name.
  readonly roleLabel: (role: string) => string;
  readonly loginHref: (search: LoginSearch) => string;
  readonly safeRedirect: (target: string | undefined) => string | null;
  readonly homeFor: (actor: CanActor) => string;
  readonly actorFromMe: (me: { readonly role: string }) => CanActor;
}

import type { AccountContracts } from '../../shared/account/contracts.ts';
import type { AccountPaths } from '../../shared/account/paths.ts';
import type { KitPermission, PermissionCheck } from '../../shared/can.ts';
import { createAuthApi, type AuthApi } from '../lib/auth.ts';
import { createGuard } from '../lib/guard.ts';
import { createSession } from './session.ts';
import type { AccountRouterContext, AccountTexts, AccountWeb } from './types.ts';

export type {
  AccountRouterContext,
  AccountRoutes,
  AccountScreen,
  AccountTexts,
  AccountWeb,
  LoginSearch,
} from './types.ts';

// The web side of the account module (ADR 0124). It imports no screen, so the router keeps splitting per screen, and it
// does not touch `window`.
export function createAccountWeb(config: {
  readonly permissions: PermissionCheck<KitPermission>;
  readonly contracts: AccountContracts;
  readonly paths: AccountPaths;
  readonly texts: AccountTexts;
  readonly roleLabels: Readonly<Record<string, string>>;
}): AccountWeb {
  const { permissions, contracts, paths, texts, roleLabels } = config;
  if (contracts.roles !== permissions.roles) {
    throw new Error('createAccountWeb: the contracts were made with another role registry than the permissions');
  }
  const session = createSession(permissions, paths);
  const guard = createGuard<KitPermission, AccountRouterContext>({ permissions, ...session.guardConfig });
  let auth: AuthApi | undefined;
  return {
    ...session,
    routes: {
      accounts: { beforeLoad: guard('accounts:read'), validateSearch: contracts.accountsSearch.web },
    },
    texts,
    paths,
    contracts,
    roleLabel: (role) => roleLabels[role] ?? role,
    auth: () => (auth ??= createAuthApi(window.location.origin)),
  };
}

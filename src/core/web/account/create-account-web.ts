import type { AccountContracts } from '../../shared/account/contracts.ts';
import type { AccountPaths } from '../../shared/account/paths.ts';
import type { KitPermission, PermissionCheck } from '../../shared/can.ts';
import { createGuard } from '../lib/guard.ts';
import { invitationSearch } from './invitation/search.ts';
import { loginSearch } from './login/search.ts';
import { skipSignIn } from './login/skip-sign-in.ts';
import { emailConfirmSearch } from './own-account/search.ts';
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
  // The box "stay signed in" on the sign-in screen (spec stay-signed-in); without it not shown.
  readonly staySignedIn?: boolean;
}): AccountWeb {
  const { permissions, contracts, paths, texts, roleLabels } = config;
  if (contracts.roles !== permissions.roles) {
    throw new Error('createAccountWeb: the contracts were made with another role registry than the permissions');
  }
  const session = createSession(permissions, paths);
  const guard = createGuard<KitPermission, AccountRouterContext>({ permissions, ...session.guardConfig });
  return {
    ...session,
    routes: {
      accounts: { beforeLoad: guard('accounts:read'), validateSearch: contracts.accountsSearch.web },
      invitation: { validateSearch: invitationSearch },
      account: { beforeLoad: guard('me:update') },
      emailConfirm: { beforeLoad: guard('me:update'), validateSearch: emailConfirmSearch },
      login: { beforeLoad: skipSignIn(session), validateSearch: loginSearch },
    },
    texts,
    paths,
    contracts,
    staySignedIn: config.staySignedIn ?? false,
    roleLabel: (role) => roleLabels[role] ?? role,
  };
}

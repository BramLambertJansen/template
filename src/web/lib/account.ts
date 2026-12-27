import { createAccountWeb } from '#core/web/account/create-account-web.ts';
import { accountContracts, accountPaths, STAY_SIGNED_IN } from '#shared/account.ts';
import { permissions } from '#shared/permissions.ts';
import { copy, roleLabels } from '#web/copy/ui.ts';

// The web side of the account module of core (ADR 0124) as this app registers it: the options of its thin route files
// (accountRoutes) and what its screens read through AccountProvider.
export const account = createAccountWeb({
  permissions,
  contracts: accountContracts,
  paths: accountPaths,
  texts: copy,
  roleLabels,
  staySignedIn: STAY_SIGNED_IN,
});

export const accountRoutes = account.routes;

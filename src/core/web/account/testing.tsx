import type { ReactNode } from 'react';
import { createAccountContracts } from '../../shared/account/contracts.ts';
import { defineAccountPaths } from '../../shared/account/paths.ts';
import { definePermissions } from '../../shared/can.ts';
import { defineRoles } from '../../shared/roles.ts';
import { accountTexts } from '../copy/account.ts';
import { coreErrorTexts } from '../copy/errors.ts';
import { createAccountWeb } from './create-account-web.ts';
import { AccountProvider } from './provider.tsx';

// The account module as a component test in core registers it: base roles, default paths, kit texts. Only from tests
// (dependency-cruiser: testing-alleen-in-tests).
const roles = defineRoles({});

export const accountContracts = createAccountContracts(roles);

const account = createAccountWeb({
  permissions: definePermissions(roles, {}),
  contracts: accountContracts,
  paths: defineAccountPaths({}),
  texts: accountTexts,
  roleLabels: { user: 'Gebruiker', admin: 'Beheerder' },
});

export function TestAccountProvider({ children }: { readonly children: ReactNode }): ReactNode {
  return <AccountProvider account={account}>{children}</AccountProvider>;
}

// The account codes are still app codes (ticket 54 moves them with their texts into core). Until then these stand in for
// the app's text of the codes the list tests look for.
export const errorTexts = {
  ...coreErrorTexts,
  ALREADY_ACTIVE: 'Dit account is al actief. Een nieuwe uitnodiging is niet nodig.',
  LAST_ADMIN: 'Er moet minstens één beheerder overblijven.',
  ACCOUNT_DEACTIVATED: 'E-mailadres of wachtwoord klopt niet.',
};

import { createAccountContracts } from '#core/shared/account/contracts.ts';
import { defineAccountPaths } from '#core/shared/account/paths.ts';
import { permissions } from './permissions.ts';

// The account module of core (ADR 0124) as this app registers it: its screen paths and its contracts over the role
// registry of the permission table.
export const accountPaths = defineAccountPaths({});
export const accountContracts = createAccountContracts(permissions.roles);

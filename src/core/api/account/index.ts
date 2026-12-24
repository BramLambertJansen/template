import type { AccountContracts } from '../../shared/account/contracts.ts';
import type { KitPermission, PermissionCheck } from '../../shared/can.ts';
import type { RouteDef } from '../route/kit.ts';

// The API side of the account module (ADR 0124): GET /me and GET /accounts, as routes the app puts next to its own.
export function createAccountApi(config: {
  readonly permissions: PermissionCheck<KitPermission>;
  readonly contracts: AccountContracts;
}): readonly RouteDef[] {
  throw new Error('not implemented', { cause: config });
}

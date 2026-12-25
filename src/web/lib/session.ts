import type { AccountRouterContext } from '#core/web/account/create-account-web.ts';
import { createGuard } from '#core/web/lib/guard.ts';
import { permissions } from '#shared/permissions.ts';
import { account } from './account.ts';

// The session of the app on the account module of core: the context of every route (main.tsx) and the can() guard,
// `beforeLoad: guard('accounts:read')`.
export { meQuery } from '#core/web/account/queries.ts';
export { expireSession } from '#core/web/account/session.ts';

export type RouterContext = AccountRouterContext;

export const { actorFromMe, homeFor } = account;

export const guard = createGuard({ permissions, ...account.guardConfig });

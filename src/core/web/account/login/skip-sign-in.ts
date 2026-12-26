import type { AccountWeb, LoginBeforeLoad } from '../types.ts';

// The beforeLoad of the login screen. Stub (spec account-module, PR 6): not built, so it does nothing.
export const skipSignIn: (session: Pick<AccountWeb, 'homeFor' | 'actorFromMe'>) => LoginBeforeLoad = () => () =>
  Promise.resolve();

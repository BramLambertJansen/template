import { createContext, useContext, type ReactNode } from 'react';
import type { AccountWeb } from './types.ts';

// The screens of the account module read what the app registered from this context (ADR 0124).
const Account = createContext<AccountWeb | null>(null);

export function AccountProvider({
  account,
  children,
}: {
  readonly account: AccountWeb;
  readonly children: ReactNode;
}): ReactNode {
  return <Account.Provider value={account}>{children}</Account.Provider>;
}

// Throws without a provider.
export function useAccount(): AccountWeb {
  const account = useContext(Account);
  if (account === null) throw new Error('useAccount: there is no AccountProvider above this screen');
  return account;
}

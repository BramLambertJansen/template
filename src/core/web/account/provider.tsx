import type { ReactNode } from 'react';
import type { AccountWeb } from './create-account-web.ts';

// The screens of the account module read what the app registered from this context (ADR 0124).
export function AccountProvider(props: { readonly account: AccountWeb; readonly children: ReactNode }): ReactNode {
  throw new Error('not implemented', { cause: props });
}

// Throws without a provider.
export function useAccount(): AccountWeb {
  throw new Error('not implemented');
}

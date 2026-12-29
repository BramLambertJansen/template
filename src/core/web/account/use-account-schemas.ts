import { useMemo } from 'react';
import { createAccountSchemas } from '../../shared/account/schemas.ts';
import { useAccount } from './provider.tsx';

// The form schemas of the account screens, with the messages of the registered contracts (spec ui-language). Made in
// the chunk of the screen, so schemas.ts stays out of the entry; the same objects on every render.
export function useAccountSchemas(): ReturnType<typeof createAccountSchemas> {
  const { contracts } = useAccount();
  return useMemo(() => createAccountSchemas(contracts.validationTexts), [contracts.validationTexts]);
}

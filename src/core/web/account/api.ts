import type { AccountContracts } from '../../shared/account/contracts.ts';
import { createApiClient } from '../lib/api-client.ts';

// The module has its own client: the app's client is typed on the app's contracts, which core does not know.
export const api = createApiClient<AccountContracts['all']>();

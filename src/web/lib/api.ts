import { createApiClient } from '#core/web/lib/api-client.ts';

// File upload to a signed URL (spec bestandsopslag): the only fetch is in the API client of core.
export { uploadFile } from '#core/web/lib/api-client.ts';
import type { Contracts } from '#shared/contracts/index.ts';

export const api = createApiClient<Contracts>();

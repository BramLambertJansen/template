import { createApiClient } from '#core/web/lib/api-client.ts';

// Bestandsupload naar een signed URL (spec bestandsopslag): de enige fetch staat in de API-client van core.
export { uploadFile } from '#core/web/lib/api-client.ts';
import type { Contracts } from '#shared/contracts/index.ts';

export const api = createApiClient<Contracts>();

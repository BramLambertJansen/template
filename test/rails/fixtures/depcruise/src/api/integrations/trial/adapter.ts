import type { TrialPort } from './port.ts';
import { schema } from './schemas.ts';
export const adapter = (port: TrialPort | null) => [port, schema];

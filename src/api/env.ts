import { z } from 'zod';
import { readEnv } from '#core/api/env.ts';

// Environment of the app (ADR 0040, R-LAYER-08): only via readEnv from core. FILES_LOCAL_DIR is the directory of the
// local storage adapter (spec bestandsopslag, OV-8); optional, only used with APP_ENV=local or test, never a directory
// in src/.
const appEnvSchema = z.object({
  FILES_LOCAL_DIR: z.string().min(1).optional(),
});

export type AppEnv = z.infer<typeof appEnvSchema>;

export function appEnv(): AppEnv {
  return readEnv(appEnvSchema);
}

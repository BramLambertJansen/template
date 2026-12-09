import { createAuth } from './auth/index.ts';
import { checkJobsDatabase, closeDatabase, pingDatabase, purgeAppTables, withJob, withUser } from './db/index.ts';
import { env } from './env.ts';
import { startServer } from './http/serve.ts';
import { createSmtpMailer } from './mail/smtp.ts';
import { composeServer, type ServerConfig } from './server/compose.ts';

export type { ServerAppDeps, ServerConfig } from './server/compose.ts';

// The entry of the server (spec create-server, ADR 0040): the app calls runServer from src/api/server.ts with what is
// its own; the wiring itself is in server/compose.ts. This is the only place outside src/core/api/db that uses
// pingDatabase and closeDatabase (and withJob and checkJobsDatabase) (R-LAYER-06).
export async function runServer<Services, Name extends string>(config: ServerConfig<Services, Name>): Promise<void> {
  // env() checks the whole environment at startup (framework §6) and fails with all errors at once.
  const server = composeServer(config, env(), {
    withUser,
    pingDatabase,
    closeDatabase,
    withJob,
    checkJobsDatabase,
    purgeAppTables,
    createAuth,
    createMailer: createSmtpMailer,
    startServer,
  });
  await server.start();
}

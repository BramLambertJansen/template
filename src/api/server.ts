import { mailTextSets } from '#core/api/mail/texts.ts';
import { invitationMailTextSets } from '#core/shared/account/mail-texts.ts';
import { runServer } from '#core/api/server.ts';
import { accountMailTexts, accountPaths, STAY_SIGNED_IN } from '#shared/account.ts';
import { APP_LANGUAGE, APP_NAME } from '#shared/app.ts';
import { FILE_LIMITS, IDLE_SIGN_OUT_SECONDS } from '#shared/limits.ts';
import { roles } from '#shared/roles.ts';
import { buildApp } from './app.ts';
import { appEnv } from './env.ts';
import { appJobs } from './jobs/index.ts';
import { SEED_ACCOUNTS } from './dev/seed-accounts.ts';
import { createServices } from './services.ts';

// The entry point of the app (spec create-server, ADR 0040): only what belongs to the app. The wiring between the core
// parts (environment, mail, auth, readiness, dev login, the SPA, starting and stopping) is done by runServer in core.
// Files (spec bestandsopslag): without storage, APP_ENV=local or test uses the local adapter on FILES_LOCAL_DIR; a
// production adapter (defineFileStorage, an ADR per app) comes here as `storage`.
const { FILES_LOCAL_DIR } = appEnv();
await runServer({
  appName: APP_NAME,
  devLogin: { roles, seedAccounts: SEED_ACCOUNTS },
  account: { paths: accountPaths, mailTexts: accountMailTexts },
  mailLanguage: {
    texts: mailTextSets[APP_LANGUAGE],
    invitationTexts: invitationMailTextSets[APP_LANGUAGE],
    locale: APP_LANGUAGE,
  },
  createServices,
  buildApp,
  sessionIdleSeconds: IDLE_SIGN_OUT_SECONDS,
  staySignedIn: STAY_SIGNED_IN,
  // Background jobs of the app (src/api/jobs): files.delete-blobs only with an available storage
  // (spec bestandsopslag, part C).
  jobs: ({ files }) => appJobs({ files }),
  files: { limits: FILE_LIMITS, ...(FILES_LOCAL_DIR === undefined ? {} : { localDir: FILES_LOCAL_DIR }) },
});

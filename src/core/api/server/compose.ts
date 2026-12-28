import { tmpdir } from 'node:os';
import path from 'node:path';
import { createInvitationMail } from '../account/invitation-mail.ts';
import { createLoginPolicy } from '../account/login-policy.ts';
import { requireKitAccountServices } from '../account/services.ts';
import { authGateway, sendCoreMail, type Auth, type AuthGateway, type CreateAuthConfig } from '../auth/index.ts';
import type { WithJob, WithUser } from '../db/types.ts';
import { createDevLogin, devAuthSteps, type DevLoginConfig } from '../dev/login-as.ts';
import type { Env } from '../env.ts';
import type { App, DevLogin, FilesConfig } from '../http/create-app.ts';
import { createReadiness, type Readiness } from '../http/readiness.ts';
import { logUnexpectedError } from '../http/safe-error-log.ts';
import type { RunningServer, ServeOptions } from '../http/serve.ts';
import { createWebApp } from '../http/web.ts';
import {
  coreJobs,
  errorClass,
  startJobs,
  validateJobs,
  type JobDefinition,
  type JobsConfig,
  type JobsRunner,
} from '../jobs/index.ts';
import type { AccountMailTexts } from '../../shared/account/mail-texts.ts';
import type { AccountPaths } from '../../shared/account/paths.ts';
import { assert } from '../../shared/assert.ts';
import type { Roles } from '../../shared/roles.ts';
import { unsafeCast } from '../../shared/unsafe-cast.ts';
import { senderAddress } from '../mail/sender.ts';
import type { SendMail, SmtpMailerOptions } from '../mail/smtp.ts';
import type { MailLanguage } from '../mail/texts.ts';
import { writeJsonLine, type RequestLog } from '../obs/request-log.ts';
import { guardWithUser } from '../outbound/index.ts';
import {
  isValidSessionIdle,
  SESSION_IDLE_MIN_SECONDS,
  SESSION_IDLE_SECONDS,
  type FileLimits,
} from '../../shared/limits.ts';
import { createLocalFileStorage } from '../storage/local.ts';
import type { FileStorage } from '../storage/port.ts';
import { createFileService, type FileService } from '../storage/service.ts';

// The wiring between the core parts of the server (spec create-server, ADR 0040): environment, mail, auth, readiness,
// dev login, the SPA, starting and stopping. The app passes only what is its own (ServerConfig); the parts with a
// database connection or a port come in as parts (runServer in ../server.ts fills them), so this module can be tested
// without an environment and without a database. So it does not import the database module, only its types.

// Readiness (GET /api/ready): a probe waits at most 2 s; within 1 s the next probe gets the same outcome.
const READY_TIMEOUT_MS = 2000;
const READY_CACHE_MS = 1000;

// What buildApp gets from the app.
export interface ServerAppDeps<Services> {
  readonly appOrigin: string;
  readonly auth: AuthGateway;
  // Guarded (guardWithUser): the outbound client refuses inside the transaction, also outside a route.
  readonly withUser: WithUser;
  readonly services: Services;
  readonly log: RequestLog;
  readonly ready: Readiness;
  // Only with APP_ENV=local (ADR 0043); in every other environment the key is missing and the route does not exist.
  readonly devLogin?: DevLogin;
  // The build SHA from BUILD_SHA (spec release-versie); without that variable the key is missing.
  readonly build?: string;
  // File storage (spec bestandsopslag): service, limits and, only with APP_ENV=local or test, the dev route. Missing
  // when the app passes no files.
  readonly files?: FilesConfig;
}

// The storage of the app (spec bestandsopslag): the limits from src/shared/limits.ts, an adapter from
// defineFileStorage (an ADR per app) and the directory of the local adapter (FILES_LOCAL_DIR). Without storage,
// APP_ENV=local or test uses the local adapter with the dev route; elsewhere there is then no adapter
// (STORAGE_UNAVAILABLE) and no dev route.
export interface ServerFilesConfig {
  readonly limits: FileLimits;
  readonly storage?: FileStorage;
  readonly localDir?: string;
}

// What the function form of ServerConfig.jobs gets.
export interface ServerJobsDeps {
  readonly files?: FileService;
}

// What is the app's own (R-LAYER-02: as an argument, core imports nothing from the app).
export interface ServerConfig<Services, Name extends string> {
  readonly appName: string;
  // Idle time of a session in seconds (spec idle-sign-out). Required: an app that forgets it would run the server at
  // another time than the browser.
  readonly sessionIdleSeconds: number;
  // The switch of "stay signed in on this device" (spec stay-signed-in). Required: an app that updates has to choose.
  readonly staySignedIn: boolean;
  // One field, so TypeScript enforces that every role of the registry has a seed account.
  readonly devLogin: DevLoginConfig<Name>;
  // The account module as the app registers it; {} as mailTexts gives the kit texts.
  readonly account: {
    readonly paths: AccountPaths;
    readonly mailTexts: AccountMailTexts;
  };
  // Without a language choice the mailers use their default texts and HTML language.
  readonly mailLanguage?: MailLanguage;
  // deps.files: the file service from config.files (spec create-server, AC-12); without config.files the key is absent.
  readonly createServices: (auth: Auth, deps: { readonly files?: FileService }) => Services;
  readonly buildApp: (deps: ServerAppDeps<Services>) => App;
  // Background jobs of the app (spec achtergrondtaken, ADR 0050): numbers from 100; they run next to the core jobs.
  // As a function it gets the FileService of composeFiles (the same as buildApp), or none without files
  // (spec bestandsopslag, deel C).
  readonly jobs?: readonly JobDefinition[] | ((deps: ServerJobsDeps) => readonly JobDefinition[]);
  readonly files?: ServerFilesConfig;
}

// The parts with a connection or a port; a test fakes them.
export interface ServerParts {
  // The signature of WithUser without the generic T (the outcome of work is unknown here): so a faked withUser
  // (vi.fn<WithUser>), which cannot carry the T, fits too. composeServer restores the type.
  readonly withUser: (...args: Parameters<WithUser>) => ReturnType<WithUser>;
  readonly pingDatabase: () => Promise<void>;
  readonly closeDatabase: () => Promise<void>;
  // One batch as app_jobs (ADR 0050 point 2), and the startup check of that connection (ADR 0049 point 3). Without the
  // generic T, just like withUser above.
  readonly withJob: (...args: Parameters<WithJob>) => ReturnType<WithJob>;
  readonly checkJobsDatabase: () => Promise<void>;
  // The job core.purge (src/core/api/db/purge-app.ts): the SQL stays in the database module.
  readonly purgeAppTables: (withJob: WithJob, signal?: AbortSignal) => Promise<unknown>;
  readonly createAuth: (config: CreateAuthConfig) => Auth;
  readonly createMailer: (smtpUrl: string, from: string, options: SmtpMailerOptions) => SendMail;
  readonly startServer: (app: App, options: ServeOptions) => Promise<RunningServer>;
}

export interface ComposedServer {
  // The API without the SPA; with WEB_DIR, start() puts the SPA in front of it.
  readonly app: App;
  readonly start: () => Promise<RunningServer>;
}

// The stop message of a failed startup check: only the error class (R-SEC-02), not the message of pg, which can name
// host, port or role name; the top-level await in src/api/server.ts prints it.
function jobsStartupError(error: unknown): Error {
  return new Error(
    `startup check: no connection as app_jobs (${errorClass(error)}); check JOBS_DATABASE_URL and the role (docs/operations/rollen.md)`,
  );
}

// The local adapter is never in src/ (OV-8): by default <os.tmpdir()>/app-files-local.
function composeFiles(files: ServerFilesConfig, env: Env): FilesConfig {
  const { limits, storage } = files;
  if (storage !== undefined) return { service: createFileService(storage), limits };
  if (env.appEnv !== 'local' && env.appEnv !== 'test') return { service: createFileService(undefined), limits };
  const local = createLocalFileStorage({
    dir: files.localDir ?? path.join(tmpdir(), 'app-files-local'),
    appOrigin: env.appOrigin,
  });
  return { service: createFileService(local), limits, devRoute: local.devRoute };
}

function appJobDefinitions(
  jobs: ServerConfig<unknown, string>['jobs'],
  files: FilesConfig | undefined,
): readonly JobDefinition[] {
  if (typeof jobs !== 'function') return jobs ?? [];
  return jobs(files === undefined ? {} : { files: files.service });
}

// The services of the app, with the same file service in ctx.services.files (spec create-server, AC-12). An own service
// under the name of an account service of the kit stops the start (spec account-module, OV-5).
function createAppServices<Services>(
  create: ServerConfig<Services, string>['createServices'],
  auth: Auth,
  files: FilesConfig | undefined,
): Services {
  return requireKitAccountServices(create(auth, files === undefined ? {} : { files: files.service }));
}

// With WEB_DIR (the container image) the same server serves the SPA on the same origin (ADR 0049); locally Vite does
// that. Before the server: the startup check as app_jobs (ADR 0049 point 3); if it fails, the server does not start.
// After the server: the runner. On stop the runner (onStopping: the running batch finishes its transaction) runs
// together with the drain, then the pools close (onStopped); all within one SHUTDOWN_TIMEOUT_MS
// (spec achtergrondtaken, part C "Stopping").
interface StartDeps {
  readonly parts: ServerParts;
  readonly env: Env;
  readonly auth: Auth;
}

async function closeAfterFailedStart(close: () => Promise<void>, label: string): Promise<void> {
  try {
    await close();
  } catch (error) {
    logUnexpectedError({ label }, error);
  }
}

function createStart({ parts, env, auth }: StartDeps, webApp: App, jobs: JobsConfig): () => Promise<RunningServer> {
  return async () => {
    const runner: { jobs?: JobsRunner } = {};
    let server: RunningServer;
    try {
      await parts.checkJobsDatabase().catch((error: unknown) => {
        throw jobsStartupError(error);
      });
      server = await parts.startServer(webApp, {
        host: env.apiHost,
        port: env.apiPort,
        shutdownTimeoutMs: env.shutdownTimeoutMs,
        // Read runner.jobs only on stop: the runner starts after startServer.
        onStopping: async () => {
          await runner.jobs?.stop();
        },
        onStopped: async () => {
          await Promise.all([parts.closeDatabase(), auth.closePool()]);
        },
      });
    } catch (error) {
      await Promise.all([
        closeAfterFailedStart(() => parts.closeDatabase(), 'startup: closing database pools failed'),
        closeAfterFailedStart(() => auth.closePool(), 'startup: closing auth pool failed'),
      ]);
      throw error;
    }
    runner.jobs = startJobs(jobs);
    return server;
  };
}

// Outside local and test the mail server must offer TLS (spec create-server, "Start-up checks for mail and
// environment"). The env schema already refuses an unusable MAIL_FROM.
function createSendMail(env: Env, parts: ServerParts): SendMail {
  const from = senderAddress(env.appOrigin, env.mailFrom);
  assert(from !== null, 'MAIL_FROM is not a plain email address');
  const requireTls = env.appEnv !== 'local' && env.appEnv !== 'test';
  return parts.createMailer(env.smtpUrl, from, { requireTls });
}

function createMailOptions(
  config: Pick<ServerConfig<unknown, string>, 'account' | 'appName' | 'mailLanguage'>,
  env: Env,
  parts: ServerParts,
): Pick<CreateAuthConfig, 'sendMail' | 'sendInvitation' | 'mailLanguage'> {
  // Validate the app's wording before creating the mailer or auth.
  const invitationMail = createInvitationMail({
    appName: config.appName,
    texts: config.account.mailTexts,
    language: config.mailLanguage,
  });
  const sendMail = createSendMail(env, parts);
  return {
    sendInvitation: (invitation) => sendMail(invitationMail(invitation)),
    sendMail,
    ...(config.mailLanguage === undefined ? {} : { mailLanguage: config.mailLanguage }),
  };
}

// The login policy reads the registry of devLogin and the routes that of the app, so an app with another one or none
// does not start (spec account-module, AC-31).
function assertSameRegistry(app: App, roles: Roles): void {
  if (app.roles === roles) return;
  throw new Error(
    'composeServer: the app has another role registry than devLogin; pass the same `roles` to createApp and devLogin',
  );
}

// connect-src of the SPA: 'self' plus the uploadOrigin of the adapter (AC-5); the local adapter has none.
function withSpa(app: App, webDir: string, files: FilesConfig | undefined): App {
  return createWebApp(app, webDir, { uploadOrigin: files?.service.uploadOrigin ?? null });
}

export function composeServer<Services, Name extends string>(
  config: ServerConfig<Services, Name>,
  env: Env,
  parts: ServerParts,
): ComposedServer {
  // Before anything is created (spec idle-sign-out): a server at another idle time than the app meant does not start.
  assert(
    isValidSessionIdle(config.sessionIdleSeconds),
    `sessionIdleSeconds must be a whole number from ${String(SESSION_IDLE_MIN_SECONDS)} to ${String(SESSION_IDLE_SECONDS)}`,
  );
  // Also outside a route (the login policy) the outbound client refuses inside withUser (spec uitgaande-client).
  const withUser = guardWithUser(
    unsafeCast<WithUser>(
      parts.withUser,
      'withUser returns what work returns; the type of parts only lacks the generic T',
    ),
  );
  const withJob = unsafeCast<WithJob>(
    parts.withJob,
    'withJob returns what work returns; the type of parts only lacks the generic T',
  );
  // One instance for services, gateway, dev login and closing the pool.
  const auth = parts.createAuth({
    origin: env.authBaseUrl,
    secret: env.authSecret,
    databaseUrl: env.authDatabaseUrl,
    clientIpHeader: env.clientIpHeader,
    paths: config.account.paths,
    ...createMailOptions(config, env, parts),
    appName: config.appName,
    loginRequiresMfa: createLoginPolicy(config.devLogin.roles, withUser),
    sessionIdleSeconds: config.sessionIdleSeconds,
    staySignedIn: config.staySignedIn,
  });

  // One FileService for createServices (ctx.services.files), buildApp (limits and dev route) and the jobs of the app.
  const files = config.files === undefined ? undefined : composeFiles(config.files, env);
  // The job registry fails at startup, before the server (spec achtergrondtaken, AC-24).
  const jobDefinitions = {
    core: coreJobs({
      purgeExpired: auth.purgeExpired,
      purgeAppTables: parts.purgeAppTables,
      // The worker of the mail outbox sends with the same auth (spec mail-outbox, deel B).
      sendCoreMail: (mail) => sendCoreMail(auth, mail),
    }),
    app: appJobDefinitions(config.jobs, files),
  };
  validateJobs(jobDefinitions);

  const services = createAppServices(config.createServices, auth, files);
  const app = config.buildApp({
    appOrigin: env.appOrigin,
    auth: authGateway(auth),
    withUser,
    services,
    log: writeJsonLine,
    ready: createReadiness(parts.pingDatabase, { timeoutMs: READY_TIMEOUT_MS, cacheMs: READY_CACHE_MS }),
    // Dev login only locally (ADR 0043); in every other environment the route does not exist.
    ...(env.appEnv === 'local' ? { devLogin: createDevLogin(devAuthSteps(auth), config.devLogin) } : {}),
    // GET /api/health shows the build only when the image was given one (spec release-versie).
    ...(env.buildSha === undefined ? {} : { build: env.buildSha }),
    ...(files === undefined ? {} : { files }),
  });
  assertSameRegistry(app, config.devLogin.roles);
  const webApp = env.webDir === undefined ? app : withSpa(app, env.webDir, files);
  return { app, start: createStart({ parts, env, auth }, webApp, { ...jobDefinitions, withJob }) };
}

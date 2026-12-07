import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  authGateway,
  sendCoreMail,
  type Auth,
  type AuthGateway,
  type CreateAuthConfig,
  type Invitation,
} from '../auth/index.ts';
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
import { unsafeCast } from '../../shared/unsafe-cast.ts';
import type { Mail, SendMail } from '../mail/smtp.ts';
import { writeJsonLine, type RequestLog } from '../obs/request-log.ts';
import { guardWithUser } from '../outbound/index.ts';
import type { FileLimits } from '../../shared/limits.ts';
import { createLocalFileStorage } from '../storage/local.ts';
import type { FileStorage } from '../storage/port.ts';
import { createFileService, type FileService } from '../storage/service.ts';

// De koppeling tussen de core-onderdelen van de server (spec create-server, ADR 0040): omgeving, mail, auth, readiness,
// dev-login, de SPA, starten en stoppen. De app geeft alleen mee wat van haar is (ServerConfig); de onderdelen met een
// databaseverbinding of een poort komen als parts binnen (runServer in ../server.ts vult ze), zodat deze module zonder
// omgeving en zonder database te testen is. Importeert daarom de databasemodule niet, alleen haar typen.

// Readiness (GET /api/ready): een probe wacht hooguit 2 s; binnen 1 s krijgt de volgende probe dezelfde uitkomst.
const READY_TIMEOUT_MS = 2000;
const READY_CACHE_MS = 1000;

// Wat buildApp van de app krijgt.
export interface ServerAppDeps<Services> {
  readonly appOrigin: string;
  readonly auth: AuthGateway;
  // Bewaakt (guardWithUser): de uitgaande client weigert binnen de transactie, ook buiten een route.
  readonly withUser: WithUser;
  readonly services: Services;
  readonly log: RequestLog;
  readonly ready: Readiness;
  // Alleen bij APP_ENV=local (ADR 0043); in elke andere omgeving ontbreekt de sleutel en bestaat de route niet.
  readonly devLogin?: DevLogin;
  // De build-SHA uit BUILD_SHA (spec release-versie); zonder die variabele ontbreekt de sleutel.
  readonly build?: string;
  // Bestandsopslag (spec bestandsopslag): service, grenzen en, alleen bij APP_ENV=local of test, de dev-route. Ontbreekt
  // als de app geen files meegeeft.
  readonly files?: FilesConfig;
}

// De opslag van de app (spec bestandsopslag): de grenzen uit src/shared/limits.ts, een adapter uit defineFileStorage (per
// app een ADR) en de map van de lokale adapter (FILES_LOCAL_DIR). Zonder storage gebruikt APP_ENV=local of test de lokale
// adapter met de dev-route; elders is er dan geen adapter (STORAGE_UNAVAILABLE) en geen dev-route.
export interface ServerFilesConfig {
  readonly limits: FileLimits;
  readonly storage?: FileStorage;
  readonly localDir?: string;
}

// Wat de functievorm van ServerConfig.jobs krijgt.
export interface ServerJobsDeps {
  readonly files?: FileService;
}

// Wat van de app is (R-LAYER-02: als argument, core importeert niets uit de app).
export interface ServerConfig<Services, Name extends string> {
  readonly appName: string;
  // Eén veld, zodat TypeScript afdwingt dat elke rol van het register een seed-account heeft.
  readonly devLogin: DevLoginConfig<Name>;
  readonly invitationMail: (invitation: Invitation) => Mail;
  // De login-policy van de app; krijgt de bewaakte withUser.
  readonly loginRequiresMfa: (withUser: WithUser) => (userId: string) => Promise<boolean>;
  // deps.files: de bestandsservice uit config.files (spec create-server, AC-12); zonder config.files ontbreekt de sleutel.
  readonly createServices: (auth: Auth, deps: { readonly files?: FileService }) => Services;
  readonly buildApp: (deps: ServerAppDeps<Services>) => App;
  // Achtergrondtaken van de app (spec achtergrondtaken, ADR 0050): nummers vanaf 100; ze draaien naast de core-taken. Als
  // functie krijgt hij de FileService van composeFiles (dezelfde als buildApp), of geen zonder files (spec bestandsopslag, deel C).
  readonly jobs?: readonly JobDefinition[] | ((deps: ServerJobsDeps) => readonly JobDefinition[]);
  readonly files?: ServerFilesConfig;
}

// De onderdelen met een verbinding of een poort; een test bootst ze na.
export interface ServerParts {
  // De signatuur van WithUser zonder de generieke T (de uitkomst van work is hier unknown): zo past ook een nagebootste
  // withUser (vi.fn<WithUser>), die de T niet kan dragen. composeServer zet het type terug.
  readonly withUser: (...args: Parameters<WithUser>) => ReturnType<WithUser>;
  readonly pingDatabase: () => Promise<void>;
  readonly closeDatabase: () => Promise<void>;
  // Eén batch als app_jobs (ADR 0050 punt 2), en de opstartcontrole van die verbinding (ADR 0049 punt 3). Zonder de generieke T,
  // net als withUser hierboven.
  readonly withJob: (...args: Parameters<WithJob>) => ReturnType<WithJob>;
  readonly checkJobsDatabase: () => Promise<void>;
  // De taak core.purge (src/core/api/db/purge-app.ts): de SQL blijft in de databasemodule.
  readonly purgeAppTables: (withJob: WithJob, signal?: AbortSignal) => Promise<unknown>;
  readonly createAuth: (config: CreateAuthConfig) => Auth;
  readonly createMailer: (smtpUrl: string, from: string) => SendMail;
  readonly startServer: (app: App, options: ServeOptions) => Promise<RunningServer>;
}

export interface ComposedServer {
  // De API zonder de SPA; start() zet er met WEB_DIR de SPA voor.
  readonly app: App;
  readonly start: () => Promise<RunningServer>;
}

// De stopmelding van een mislukte opstartcontrole: alleen de foutklasse (R-SEC-02), niet de melding van pg, die host, poort of
// rolnaam kan noemen; de top-level await in src/api/server.ts print hem.
function jobsStartupError(error: unknown): Error {
  return new Error(
    `opstartcontrole: geen verbinding als app_jobs (${errorClass(error)}); controleer JOBS_DATABASE_URL en de rol (docs/operations/rollen.md)`,
  );
}

// De lokale adapter staat nooit in src/ (OV-8): standaard <os.tmpdir()>/app-files-local.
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

// Met WEB_DIR (de containerimage) serveert dezelfde server de SPA op dezelfde origin (ADR 0049); lokaal doet Vite dat.
// Vóór de server: de opstartcontrole als app_jobs (ADR 0049 punt 3); faalt die, dan start de server niet. Na de server: de
// runner. Bij het stoppen loopt de runner (onStopping: de lopende batch maakt zijn transactie af) tegelijk met de drain, daarna
// sluiten de pools (onStopped); alles binnen één SHUTDOWN_TIMEOUT_MS (spec achtergrondtaken, part C "Stopping").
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
        // runner.jobs pas bij het stoppen lezen: de runner start na startServer.
        onStopping: async () => {
          await runner.jobs?.stop();
        },
        onStopped: async () => {
          await Promise.all([parts.closeDatabase(), auth.closePool()]);
        },
      });
    } catch (error) {
      await Promise.all([
        closeAfterFailedStart(() => parts.closeDatabase(), 'opstart: sluiten databasepools mislukt'),
        closeAfterFailedStart(() => auth.closePool(), 'opstart: sluiten auth-pool mislukt'),
      ]);
      throw error;
    }
    runner.jobs = startJobs(jobs);
    return server;
  };
}

export function composeServer<Services, Name extends string>(
  config: ServerConfig<Services, Name>,
  env: Env,
  parts: ServerParts,
): ComposedServer {
  // Ook buiten een route (de login-policy) weigert de uitgaande client binnen withUser (spec uitgaande-client).
  const withUser = guardWithUser(
    unsafeCast<WithUser>(
      parts.withUser,
      'withUser geeft terug wat work teruggeeft; het type van parts mist alleen de generieke T',
    ),
  );
  const withJob = unsafeCast<WithJob>(
    parts.withJob,
    'withJob geeft terug wat work teruggeeft; het type van parts mist alleen de generieke T',
  );
  const sendMail = parts.createMailer(env.smtpUrl, `no-reply@${new URL(env.appOrigin).hostname}`);
  // Eén instantie voor services, gateway, dev-login en het sluiten van de pool.
  const auth = parts.createAuth({
    origin: env.authBaseUrl,
    secret: env.authSecret,
    databaseUrl: env.authDatabaseUrl,
    clientIpHeader: env.clientIpHeader,
    sendInvitation: (invitation) => sendMail(config.invitationMail(invitation)),
    // De mails van een e-mailwijziging (spec eigen-account).
    sendMail,
    appName: config.appName,
    loginRequiresMfa: config.loginRequiresMfa(withUser),
  });

  // Eén FileService voor createServices (ctx.services.files), buildApp (grenzen en dev-route) en de taken van de app.
  const files = config.files === undefined ? undefined : composeFiles(config.files, env);
  // Het register van taken faalt bij opstart, vóór de server (spec achtergrondtaken, AC-24).
  const jobDefinitions = {
    core: coreJobs({
      purgeExpired: auth.purgeExpired,
      purgeAppTables: parts.purgeAppTables,
      // De worker van de mail-outbox verstuurt met dezelfde auth (spec mail-outbox, deel B).
      sendCoreMail: (mail) => sendCoreMail(auth, mail),
    }),
    app: appJobDefinitions(config.jobs, files),
  };
  validateJobs(jobDefinitions);

  // Dezelfde bestandsservice in ctx.services.files (spec create-server, AC-12).
  const services = config.createServices(auth, files === undefined ? {} : { files: files.service });
  const app = config.buildApp({
    appOrigin: env.appOrigin,
    auth: authGateway(auth),
    withUser,
    services,
    log: writeJsonLine,
    ready: createReadiness(parts.pingDatabase, { timeoutMs: READY_TIMEOUT_MS, cacheMs: READY_CACHE_MS }),
    // Dev-login alleen lokaal (ADR 0043); in elke andere omgeving bestaat de route niet.
    ...(env.appEnv === 'local' ? { devLogin: createDevLogin(devAuthSteps(auth), config.devLogin) } : {}),
    // GET /api/health toont de build alleen als de image hem meekreeg (spec release-versie).
    ...(env.buildSha === undefined ? {} : { build: env.buildSha }),
    ...(files === undefined ? {} : { files }),
  });
  // connect-src van de SPA: 'self' plus de uploadOrigin van de adapter (AC-5); de lokale adapter heeft er geen.
  const uploadOrigin = files?.service.uploadOrigin ?? null;

  const webApp = env.webDir === undefined ? app : createWebApp(app, env.webDir, { uploadOrigin });
  const start = createStart({ parts, env, auth }, webApp, { ...jobDefinitions, withJob });
  return { app, start };
}

import type { AuthGateway } from '#core/api/auth/index.ts';
import type { WithUser } from '#core/api/db/types.ts';
import { createApp, type DevLogin, type FilesConfig } from '#core/api/http/create-app.ts';
import type { Readiness } from '#core/api/http/readiness.ts';
import type { RequestLog } from '#core/api/obs/request-log.ts';
import type { PrivacyConfig } from '#core/api/privacy/index.ts';
import type { RateLimits } from '#core/shared/limits.ts';
import { errors } from '#shared/errors.ts';
import { RATE_LIMITS } from '#shared/limits.ts';
import { roles } from '#shared/roles.ts';
import { integrations } from './integrations/index.ts';
import { privacy } from './privacy.ts';
import {
  accountsListRoute,
  activateRoute,
  blockRoute,
  deactivateRoute,
  deleteAccountRoute,
  inviteRoute,
  reinviteRoute,
  resetLinkRoute,
  revokeInvitationRoute,
  unblockRoute,
} from './routes/accounts.ts';
import {
  confirmEmailRoute,
  exportRoute,
  meRoute,
  renameRoute,
  revokeOtherSessionsRoute,
  revokeSessionRoute,
  sessionsListRoute,
} from './routes/me.ts';
import {
  completeFileRoute,
  deleteFileRoute,
  downloadFileRoute,
  filesListRoute,
  startFileRoute,
} from './routes/files.ts';
import type { AppServices } from './services.ts';

// Compositie-root van de app (ADR 0040): routes, rollenregister, foutcodes en wat server.ts aanlevert (auth, withUser, services, devLogin).
export const routes = [
  meRoute,
  renameRoute,
  sessionsListRoute,
  revokeSessionRoute,
  revokeOtherSessionsRoute,
  confirmEmailRoute,
  exportRoute,
  accountsListRoute,
  inviteRoute,
  reinviteRoute,
  revokeInvitationRoute,
  resetLinkRoute,
  blockRoute,
  unblockRoute,
  deactivateRoute,
  activateRoute,
  deleteAccountRoute,
  startFileRoute,
  completeFileRoute,
  filesListRoute,
  downloadFileRoute,
  deleteFileRoute,
] as const;

export interface BuildAppConfig {
  readonly appOrigin: string;
  readonly auth: AuthGateway;
  readonly withUser: WithUser;
  readonly services: AppServices;
  // Alleen bij APP_ENV=local (server.ts); anders bestaat /api/dev/login-as niet.
  readonly devLogin?: DevLogin;
  // Eén regel per request; server.ts geeft writeJsonLine mee, tests laten hem weg.
  readonly log?: RequestLog;
  // GET /api/ready; server.ts geeft hem mee, tests laten hem weg.
  readonly ready?: Readiness;
  // Alleen in integratietests: een lagere rate limit dan die van de app (spec rate-limit); server.ts laat hem weg.
  readonly rateLimits?: RateLimits;
  // De build-SHA voor GET /api/health (spec release-versie); runServer geeft hem mee als BUILD_SHA gezet is. Een app die
  // haar config uitpakt in plaats van doorgeeft (`...config`), geeft `build` zelf door aan createApp.
  readonly build?: string;
  // Bestandsopslag (spec bestandsopslag): runServer geeft service, grenzen en (alleen local en test) de dev-route mee;
  // tests zonder bestanden laten hem weg. Met files is ctx.services.files de service daaruit; zonder blijft die van services
  // (createServices: zonder adapter, dus STORAGE_UNAVAILABLE).
  readonly files?: FilesConfig;
  // Exporters en verwijderaars (spec privacy). Zonder: die van de template (`src/api/privacy.ts`, exporter `bestanden`);
  // tests geven een eigen lijst mee.
  readonly privacy?: PrivacyConfig;
}

export function buildApp(config: BuildAppConfig) {
  return createApp<AppServices>({
    ...config,
    services: config.files === undefined ? config.services : { ...config.services, files: config.files.service },
    routes,
    roles,
    errors,
    integrations,
    rateLimits: config.rateLimits ?? RATE_LIMITS,
    privacy: config.privacy ?? privacy,
  });
}

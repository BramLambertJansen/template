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
  customersCreateRoute,
  customersDeleteRoute,
  customersListRoute,
  customersUpdateRoute,
} from './routes/customers.ts';
import {
  completeFileRoute,
  deleteFileRoute,
  downloadFileRoute,
  filesListRoute,
  startFileRoute,
} from './routes/files.ts';
import type { AppServices } from './services.ts';

// Composition root of the app (ADR 0040): routes, role registry, error codes and what server.ts supplies (auth,
// withUser, services, devLogin).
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
  customersListRoute,
  customersCreateRoute,
  customersUpdateRoute,
  customersDeleteRoute,
] as const;

export interface BuildAppConfig {
  readonly appOrigin: string;
  readonly auth: AuthGateway;
  readonly withUser: WithUser;
  readonly services: AppServices;
  // Only with APP_ENV=local (server.ts); otherwise /api/dev/login-as does not exist.
  readonly devLogin?: DevLogin;
  // One line per request; server.ts passes writeJsonLine, tests leave it out.
  readonly log?: RequestLog;
  // GET /api/ready; server.ts passes it, tests leave it out.
  readonly ready?: Readiness;
  // Only in integration tests: a lower rate limit than the app's (spec rate-limit); server.ts leaves it out.
  readonly rateLimits?: RateLimits;
  // The build SHA for GET /api/health (spec release-versie); runServer passes it when BUILD_SHA is set. An app that
  // unpacks its config instead of passing it on (`...config`) passes `build` to createApp itself.
  readonly build?: string;
  // File storage (spec bestandsopslag): runServer passes service, limits and (only local and test) the dev route; tests
  // without files leave it out. Here only limits and dev route: ctx.services.files comes from services, and runServer
  // puts the same service there via createServices(auth, { files }) (spec create-server, AC-13).
  readonly files?: FilesConfig;
  // Exporters and erasers (spec privacy). Without: those of the template (`src/api/privacy.ts`, exporter `bestanden`);
  // tests pass their own list.
  readonly privacy?: PrivacyConfig;
}

export function buildApp(config: BuildAppConfig) {
  return createApp<AppServices>({
    ...config,
    routes,
    roles,
    errors,
    integrations,
    rateLimits: config.rateLimits ?? RATE_LIMITS,
    privacy: config.privacy ?? privacy,
  });
}

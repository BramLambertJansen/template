import { betterAuth } from 'better-auth';
import pg from 'pg';
import { UserId } from '../../shared/ids.ts';
import { SESSION_IDLE_SECONDS, sessionRefreshSeconds } from '../../shared/limits.ts';
import { logUnexpectedError } from '../http/safe-error-log.ts';
import { MailSendError, runWithMailOutcome } from './mail-outcome.ts';
import { createMailing } from './mailing.ts';
import { createPurgeExpired } from './purge.ts';
import { createEndOpenAccess } from './end-open-access.ts';
import { createClaimOnce } from './one-time-use.ts';
import { createRevokeInvitation } from './revoke-invitation.ts';
import { AUTH_BASE_PATH, type AuthConfig, createAuthOptions, DISABLED_PREFIXES } from './options.ts';
import { isMarked, sessionRejection } from './session-policy.ts';
import { stripTokens } from './strip-token.ts';

export interface CreateAuthConfig extends AuthConfig {
  // AUTH_DATABASE_URL: the role auth_service (framework §3, exception to "only src/core/api/db touches pg").
  readonly databaseUrl: string;
}

const AUTH_POOL_SIZE = 3;
// Same as the pool of withUser() (src/core/api/db/pool.ts).
const AUTH_CONNECT_TIMEOUT_MS = 10_000;

// accounts/AC-28: the transaction already holds an auth connection when it calls the guard.
export function createInviteePool(databaseUrl: string) {
  // pg gives URL parameters precedence over pool settings. Keep the guard bound local to this pool.
  const guardUrl = new URL(databaseUrl);
  guardUrl.searchParams.delete('statement_timeout');
  const pool = new pg.Pool({
    connectionString: guardUrl.href,
    max: 2,
    connectionTimeoutMillis: 1000,
    statement_timeout: 2000,
    application_name: 'auth-invitee',
  });
  pool.on('error', (error) => {
    logUnexpectedError({ label: 'auth-invitee: idle connection lost' }, error, console.warn.bind(console));
  });
  return pool;
}

export function createAuth(config: CreateAuthConfig) {
  const pool = new pg.Pool({
    connectionString: config.databaseUrl,
    max: AUTH_POOL_SIZE,
    connectionTimeoutMillis: AUTH_CONNECT_TIMEOUT_MS,
    keepAlive: true,
    // Without this value pg uses the OS default (Linux: only after 2 hours).
    keepAliveInitialDelayMillis: 10_000,
    application_name: 'auth',
  });
  // As in src/core/api/db/pool.ts: a dropped idle connection may not stop the process.
  pool.on('error', (error) => {
    logUnexpectedError({ label: 'auth-database: idle connection lost' }, error, console.warn.bind(console));
  });
  const guardPool = createInviteePool(config.databaseUrl);
  // closePool: only when the process stops (composeServer, src/core/api/server/compose.ts), after the last request.
  // mailing: the mails of an email change, also for the service that notifies the old address after step 2 (null
  // without sendMail).
  return Object.assign(betterAuth(createAuthOptions(config, pool, guardPool)), {
    closePool: async () => {
      await Promise.all([pool.end(), guardPool.end()]);
    },
    mailing: createMailing(config),
    // One-time use of an email link (ADR 0075); the TOTP claim is in the hooks of createAuthOptions.
    claimOnce: createClaimOnce(pool),
    // Revoke an invitation in one transaction on this pool (spec accountbeheer-uitbreiding); via revokeInvitation in
    // invitations.ts.
    revokeInvitation: createRevokeInvitation(pool),
    // End what was open after a change of the account (spec eigen-account); for confirmEmail in profile.ts. The changes
    // under /api/auth/* use it in the hooks of createAuthOptions.
    endOpenAccess: createEndOpenAccess(pool),
    // Cleanup of expired sessions, verifications and rate-limit rows (ADR 0050 point 3); only for the job
    // core.purge_auth.
    purgeExpired: createPurgeExpired(pool, config.sessionIdleSeconds, config.staySignedIn === true),
    // Spec stay-signed-in: the switch, and the refresh time R for "last active" of a long session.
    longSessions: {
      enabled: config.staySignedIn === true,
      refreshSeconds: sessionRefreshSeconds(config.sessionIdleSeconds ?? SESSION_IDLE_SECONDS),
    },
  });
}

export type Auth = ReturnType<typeof createAuth>;

export interface SessionInfo {
  readonly userId: UserId;
  // The ID of the session (not the token): this way a route knows which session is "this one".
  readonly sessionId: string;
  readonly sessionStrength: 'password' | 'mfa';
  readonly name: string;
  readonly email: string;
  // twoFactorEnabled of the user (spec accountbeheer-uitbreiding, AC-27). Optional: a gateway without a second
  // factor (testkit, stubs) leaves it out and that counts as false.
  readonly twoFactorEnabled?: boolean;
  // The mark of the session (spec stay-signed-in); absent is false.
  readonly staySignedIn?: boolean;
}

export interface SessionLookup {
  readonly session: SessionInfo | null;
  // Better Auth extends the session (the idle time of the app); without this Set-Cookie it still expires in the browser.
  readonly setCookie: readonly string[];
}

// What createApp needs from auth (ADR 0041, 0043): the handler for /api/auth/* and the session per request.
export interface AuthGateway {
  readonly handler: (request: Request) => Promise<Response>;
  readonly getSession: (headers: Headers) => Promise<SessionLookup>;
}

// Only an extension moves updatedAt, so a long session would stand still for days in the list of sessions (spec
// stay-signed-in, "last active"). A failure does not fail the request.
async function touchLongSession(auth: Auth, session: { token: string; updatedAt: Date }, now: number): Promise<void> {
  if (now - session.updatedAt.getTime() <= auth.longSessions.refreshSeconds * 1000) return;
  const context = await auth.$context;
  try {
    await context.internalAdapter.updateSession(session.token, { updatedAt: new Date(now) });
  } catch (error) {
    logUnexpectedError({ label: 'auth: writing last activity failed' }, error, console.warn.bind(console));
  }
}

export function authGateway(auth: Auth, now: () => number = Date.now): AuthGateway {
  return {
    handler: async (request) => {
      const path = new URL(request.url).pathname.slice(AUTH_BASE_PATH.length);
      if (DISABLED_PREFIXES.some((prefix) => path.startsWith(prefix)))
        return new Response('Not Found', { status: 404 });
      // Every path, so no spelling of one falls outside it. A mail that failed replaces the answer by an error
      // (spec eigen-account); an open endpoint that sends a mail must be allowed to show that failure.
      const { value, failed } = await runWithMailOutcome(() => auth.handler(request));
      if (failed) throw new MailSendError();
      return stripTokens(value);
    },
    getSession: async (headers) => {
      const { headers: responseHeaders, response } = await auth.api.getSession({ headers, returnHeaders: true });
      const setCookie = responseHeaders.getSetCookie();
      if (response === null) return { session: null, setCookie };
      const { session, user } = response;
      // longSessions is only read for a session with the mark.
      const long = isMarked(session) && auth.longSessions.enabled;
      const rejection = sessionRejection(response, now(), long);
      // Absolute 7 days after login (ADR 0041), also when the session stayed active: revoke and treat as logged out.
      if (rejection === 'expired' || rejection === 'revoked') {
        await (await auth.$context).internalAdapter.deleteSession(session.token).catch(() => undefined);
        return { session: null, setCookie };
      }
      // ADR 0043: a blocked account has no session, not even one that came into being after the block (AC-22).
      if (rejection === 'blocked' || rejection === 'deactivated') {
        await (await auth.$context).internalAdapter.deleteUserSessions(user.id).catch(() => undefined);
        return { session: null, setCookie };
      }
      const strength = session.sessionStrength;
      if (strength !== 'password' && strength !== 'mfa') return { session: null, setCookie };
      if (long) await touchLongSession(auth, session, now());
      return {
        session: {
          userId: UserId.parse(user.id),
          sessionId: session.id,
          sessionStrength: strength,
          name: user.name,
          email: user.email,
          twoFactorEnabled: user.twoFactorEnabled === true,
          staySignedIn: long,
        },
        setCookie,
      };
    },
  };
}

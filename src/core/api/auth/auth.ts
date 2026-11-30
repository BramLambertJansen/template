import { betterAuth } from 'better-auth';
import pg from 'pg';
import { UserId } from '../../shared/ids.ts';
import { logUnexpectedError } from '../http/safe-error-log.ts';
import { createMailing } from './mailing.ts';
import { createPurgeExpired } from './purge.ts';
import { createClaimOnce } from './one-time-use.ts';
import { createRevokeInvitation } from './revoke-invitation.ts';
import { AUTH_BASE_PATH, type AuthConfig, createAuthOptions, DISABLED_PREFIXES } from './options.ts';
import { sessionRejection } from './session-policy.ts';
import { stripTokens } from './strip-token.ts';

export interface CreateAuthConfig extends AuthConfig {
  // AUTH_DATABASE_URL: de rol auth_service (framework §3, uitzondering op "alleen src/core/api/db raakt pg").
  readonly databaseUrl: string;
}

const AUTH_POOL_SIZE = 3;
// Gelijk aan de pool van withUser() (src/core/api/db/pool.ts).
const AUTH_CONNECT_TIMEOUT_MS = 10_000;

export function createAuth(config: CreateAuthConfig) {
  const pool = new pg.Pool({
    connectionString: config.databaseUrl,
    max: AUTH_POOL_SIZE,
    connectionTimeoutMillis: AUTH_CONNECT_TIMEOUT_MS,
    keepAlive: true,
    // Zonder deze waarde gebruikt pg de OS-standaard (Linux: pas na 2 uur).
    keepAliveInitialDelayMillis: 10_000,
    application_name: 'auth',
  });
  // Zoals in src/core/api/db/pool.ts: een weggevallen idle verbinding mag het proces niet stoppen.
  pool.on('error', (error) => {
    logUnexpectedError({ label: 'auth-database: idle verbinding verbroken' }, error, console.warn.bind(console));
  });
  // closePool: alleen bij het stoppen van het proces (composeServer, src/core/api/server/compose.ts), na de laatste request.
  // mailing: de mails van een e-mailwijziging, ook voor de service die na stap 2 het oude adres meldt (null zonder sendMail).
  return Object.assign(betterAuth(createAuthOptions(config, pool)), {
    closePool: () => pool.end(),
    mailing: createMailing(config),
    // Eenmalig gebruik van een e-maillink (ADR 0075); de TOTP-claim zit in de hooks van createAuthOptions.
    claimOnce: createClaimOnce(pool),
    // Uitnodiging intrekken in één transactie op deze pool (spec accountbeheer-uitbreiding); via revokeInvitation in invitations.ts.
    revokeInvitation: createRevokeInvitation(pool),
    // Opruimen van verlopen sessies, verificaties en rate-limit-rijen (ADR 0050 punt 3); alleen voor de taak core.purge_auth.
    purgeExpired: createPurgeExpired(pool),
  });
}

export type Auth = ReturnType<typeof createAuth>;

export interface SessionInfo {
  readonly userId: UserId;
  // Het ID van de sessie (niet het token): zo weet een route welke sessie "deze" is.
  readonly sessionId: string;
  readonly sessionStrength: 'password' | 'mfa';
  readonly name: string;
  readonly email: string;
  // twoFactorEnabled van de gebruiker (spec accountbeheer-uitbreiding, AC-27). Optioneel: een gateway zonder tweede
  // factor (testkit, stubs) laat het weg en dat telt als false.
  readonly twoFactorEnabled?: boolean;
}

export interface SessionLookup {
  readonly session: SessionInfo | null;
  // Better Auth verlengt de sessie (idle 12 uur); zonder deze Set-Cookie verloopt hij in de browser alsnog.
  readonly setCookie: readonly string[];
}

// Wat createApp van auth nodig heeft (ADR 0041, 0043): de handler voor /api/auth/* en de sessie per request.
export interface AuthGateway {
  readonly handler: (request: Request) => Promise<Response>;
  readonly getSession: (headers: Headers) => Promise<SessionLookup>;
}

export function authGateway(auth: Auth, now: () => number = Date.now): AuthGateway {
  return {
    handler: async (request) => {
      const path = new URL(request.url).pathname.slice(AUTH_BASE_PATH.length);
      if (DISABLED_PREFIXES.some((prefix) => path.startsWith(prefix)))
        return new Response('Not Found', { status: 404 });
      return stripTokens(await auth.handler(request));
    },
    getSession: async (headers) => {
      const { headers: responseHeaders, response } = await auth.api.getSession({ headers, returnHeaders: true });
      const setCookie = responseHeaders.getSetCookie();
      if (response === null) return { session: null, setCookie };
      const { session, user } = response;
      const rejection = sessionRejection(response, now());
      // Absoluut 7 dagen na inloggen (ADR 0041), ook als de sessie actief bleef: intrekken en als uitgelogd behandelen.
      if (rejection === 'expired' || rejection === 'revoked') {
        await (await auth.$context).internalAdapter.deleteSession(session.token).catch(() => undefined);
        return { session: null, setCookie };
      }
      // ADR 0043: een geblokkeerd account heeft geen sessie, ook niet een die na het blokkeren ontstond (AC-22).
      if (rejection === 'blocked' || rejection === 'deactivated') {
        await (await auth.$context).internalAdapter.deleteUserSessions(user.id).catch(() => undefined);
        return { session: null, setCookie };
      }
      const strength = session.sessionStrength;
      if (strength !== 'password' && strength !== 'mfa') return { session: null, setCookie };
      return {
        session: {
          userId: UserId.parse(user.id),
          sessionId: session.id,
          sessionStrength: strength,
          name: user.name,
          email: user.email,
          twoFactorEnabled: user.twoFactorEnabled === true,
        },
        setCookie,
      };
    },
  };
}

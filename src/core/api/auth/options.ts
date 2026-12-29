import type { BetterAuthOptions } from 'better-auth';
import { twoFactor } from 'better-auth/plugins/two-factor';
import type { Pool } from 'pg';
import type { SendMail } from '../mail/smtp.ts';
import { createHooks } from './hooks.ts';
import { captureMailError } from './mail-outcome.ts';
import { createAccountLifecycle, type AccountLifecycle } from './account-lifecycle.ts';
import type { CoreMailLanguage } from '../mail/texts.ts';
import { createMailing, type Mailing } from './mailing.ts';
import { createClaimOnce } from './one-time-use.ts';
import { createResetOwner, createSendResetPassword } from './reset-password.ts';
import { createEndOpenAccess } from './end-open-access.ts';
import type { TestPasswordHashing } from './password-hashing.ts';
import { createInviteeGuard } from './revoke-invitation.ts';
import type { AccountPaths } from '../../shared/account/paths.ts';
import {
  AUTH_RATE_LIMIT_WINDOW_SECONDS,
  EMAIL_CHANGE_TTL_SECONDS,
  INVITATION_TTL_SECONDS,
  MAX_PASSWORD_LENGTH,
  MIN_PASSWORD_LENGTH,
  SESSION_FRESH_SECONDS,
  SESSION_IDLE_SECONDS,
  sessionRefreshSeconds,
} from '../../shared/limits.ts';

export interface Invitation {
  readonly email: string;
  readonly name: string;
  // Link to the screen "Wachtwoord instellen" of the SPA, with the one-time token.
  readonly url: string;
}

export interface AuthConfig {
  // Exactly APP_ORIGIN (framework §6: AUTH_BASE_URL = APP_ORIGIN); Better Auth sits under /api/auth.
  readonly origin: string;
  readonly secret: string;
  // The screen paths of the account module, for the links in the mails.
  readonly paths: AccountPaths;
  readonly sendInvitation: (invitation: Invitation) => Promise<void>;
  // Without it: no header at all is trusted (no spoofable x-forwarded-for); locally Better Auth falls back to
  // 127.0.0.1.
  readonly clientIpHeader?: string | undefined;
  // The mails of an email change (spec eigen-account). Without it changeEmail is off.
  readonly sendMail?: SendMail | undefined;
  readonly mailLanguage?: CoreMailLanguage;
  // Name in those mails; without it the host name of the origin (core does not know the name of the app).
  readonly appName?: string | undefined;
  readonly loginRequiresMfa: (userId: string) => Promise<boolean>;
  // Idle time of a session in seconds (spec idle-sign-out); without it SESSION_IDLE_SECONDS. The cookie follows:
  // Better Auth sets its Max-Age to the same value.
  readonly sessionIdleSeconds?: number;
  // The switch of "stay signed in on this device" (spec stay-signed-in); without it off.
  readonly staySignedIn?: boolean;
  // Spec test-password-hashing: only tests pass this (the test module of this folder); without it Better Auth's default
  // scrypt applies.
  readonly passwordHashing?: TestPasswordHashing | undefined;
}

const NO_TRUSTED_IP_HEADER = 'x-template-no-ip-header';

export const AUTH_BASE_PATH = '/api/auth';

// Link to the invitation screen; a reset link gets `&soort=reset` (spec accountbeheer-uitbreiding: title and error code
// follow soort).
function invitationLink({ origin, paths }: AuthConfig, token: string, soort: 'uitnodiging' | 'reset'): string {
  const base = `${origin}${paths.invitation}?token=${encodeURIComponent(token)}`;
  return soort === 'reset' ? `${base}&soort=reset` : base;
}

// Publicly closed (ADR 0043): 404 in the router; internal calls via auth.api.* keep working. disabledPaths compares
// literally, so a path with a parameter is listed separately in DISABLED_PREFIXES (caught in authHandler).
// '/callback/' is the return of OAuth: no social login (R-AUTH-01).
export const DISABLED_PREFIXES: readonly string[] = ['/reset-password/', '/callback/'];
export const DISABLED_PATHS: readonly string[] = [
  '/sign-up/email',
  '/request-password-reset',
  '/two-factor/send-otp',
  '/two-factor/verify-otp',
  // ADR 0113: verify-backup-code and generate-backup-codes are open; reading the codes stays closed. better-auth 1.7.31
  // registers it without a path (server-only); listed so that a path in an update is closed at once.
  '/two-factor/view-backup-codes',
  // Spec eigen-account: name, sessions and email confirmation via own routes (zod, limits.ts, no tokens to the
  // browser).
  '/update-user',
  '/update-session',
  '/list-sessions',
  '/revoke-session',
  '/revoke-sessions',
  '/revoke-other-sessions',
  // Deleting your own account stays out of scope (spec eigen-account); deleting is an admin action (ADR 0051).
  '/delete-user',
  // Anonymous; would mail every account with emailVerified = false (every invitation) as soon as sendVerificationEmail
  // exists.
  '/send-verification-email',
  // GET; confirming goes via the own POST route (framework §6: a GET link confirms with a POST).
  '/verify-email',
  // Social login and OAuth accounts: not a login method of the template (R-AUTH-01).
  '/sign-in/social',
  '/link-social',
  '/unlink-account',
  '/list-accounts',
  '/account-info',
  '/refresh-token',
  '/get-access-token',
  // Would let a session guess its own password without the rules of /change-password.
  '/verify-password',
  // Belongs to delete-user, closed above.
  '/delete-user/callback',
  // Unused: the health check is GET /api/health, and only closed endpoints redirect to /error.
  '/ok',
  '/error',
];

// Every registered endpoint is here or closed above (spec eigen-account, AC-31): an update of Better Auth that adds one
// makes endpoints.test.ts red.
export interface AuthEndpoint {
  readonly method: 'GET' | 'POST';
  readonly path: string;
}
export const OPEN_ENDPOINTS: readonly AuthEndpoint[] = [
  { method: 'GET', path: '/get-session' },
  { method: 'POST', path: '/get-session' },
  { method: 'POST', path: '/sign-out' },
  { method: 'POST', path: '/sign-in/email' },
  { method: 'POST', path: '/reset-password' },
  { method: 'POST', path: '/change-email' },
  { method: 'POST', path: '/change-password' },
  { method: 'POST', path: '/two-factor/enable' },
  { method: 'POST', path: '/two-factor/disable' },
  { method: 'POST', path: '/two-factor/get-totp-uri' },
  { method: 'POST', path: '/two-factor/verify-totp' },
  { method: 'POST', path: '/two-factor/verify-backup-code' },
  { method: 'POST', path: '/two-factor/generate-backup-codes' },
];

// __Host-: only Secure, Path=/ and without Domain (ADR 0041). Better Auth would itself put __Secure- in front; so
// useSecureCookies is off and every cookie sets `secure: true` itself.
const HOST_COOKIES = ['session_token', 'session_data', 'dont_remember', 'two_factor'] as const;
const cookies = Object.fromEntries(
  HOST_COOKIES.map((name) => [name, { name: `__Host-auth.${name}`, attributes: { secure: true, path: '/' } }]),
);

interface AccountHookContext {
  readonly context: {
    readonly internalAdapter: { updateUser: (userId: string, data: { emailVerified: boolean }) => Promise<unknown> };
  };
}

// ADR 0043: blockedAt = time of blocking. Only app.set_account_blocked writes the column; Better Auth reads it along.
const USER_FIELDS = {
  blockedAt: { type: 'date', required: false, input: false, fieldName: 'blocked_at' },
  deactivatedAt: { type: 'date', required: false, input: false, fieldName: 'deactivated_at' },
  lastLoginAt: { type: 'date', required: false, input: false, returned: false, fieldName: 'last_login_at' },
  sessionVersion: { type: 'number', required: true, input: false, defaultValue: 0, fieldName: 'session_version' },
} as const;

// Step 1 goes to the old address, step 2 to the new one (user.email is then the new address); the links point to the
// SPA. captureMailError: Better Auth never sees an error of the mail server (mail-outcome.ts).
function emailChangeOptions(mailing: Mailing | null) {
  if (mailing === null) return { user: { additionalFields: USER_FIELDS } };
  return {
    user: {
      additionalFields: USER_FIELDS,
      changeEmail: {
        enabled: true,
        sendChangeEmailConfirmation: ({ user, newEmail, token }: ChangeConfirmation) =>
          captureMailError(() => mailing.confirmOld(user, newEmail, token)),
      },
    },
    emailVerification: {
      expiresIn: EMAIL_CHANGE_TTL_SECONDS,
      sendVerificationEmail: ({ user, token }: { user: MailUser; token: string }) =>
        captureMailError(() => mailing.verifyNew(user, token)),
    },
  };
}

interface MailUser {
  readonly name: string;
  readonly email: string;
}

interface ChangeConfirmation {
  readonly user: MailUser;
  readonly newEmail: string;
  readonly token: string;
}

// Inviting and the reset link use the reset flow (ADR 0043): the mail goes to the screen in the SPA, not to the
// GET redirect. With a credential the reset mail (1 hour), otherwise the invitation (reset-password.ts).
function emailAndPasswordOptions(config: AuthConfig, database: Pool, mailing: Mailing | null) {
  const hashing = config.passwordHashing;
  return {
    // Without passwordHashing there is no `password` key, so Better Auth's default applies (spec test-password-hashing).
    ...(hashing === undefined ? {} : { password: { hash: hashing.hash, verify: hashing.verify } }),
    enabled: true,
    minPasswordLength: MIN_PASSWORD_LENGTH,
    maxPasswordLength: MAX_PASSWORD_LENGTH,
    resetPasswordTokenExpiresIn: INVITATION_TTL_SECONDS,
    revokeSessionsOnPasswordReset: true,
    sendResetPassword: createSendResetPassword({
      database,
      mailing,
      linkFor: (token, soort) => invitationLink(config, token, soort),
      sendInvitation: config.sendInvitation,
    }),
  } satisfies BetterAuthOptions['emailAndPassword'];
}

// database: a pg pool as auth_service (search_path better_auth, only DML on that schema, ADR 0041).
export function createAuthOptions(config: AuthConfig, database: Pool, guardPool: Pool) {
  const mailing = createMailing(config);
  const lifecycle = createAccountLifecycle(database, config.loginRequiresMfa);
  const idleSeconds = config.sessionIdleSeconds ?? SESSION_IDLE_SECONDS;
  return {
    ...emailChangeOptions(mailing),
    baseURL: config.origin,
    basePath: AUTH_BASE_PATH,
    secret: config.secret,
    database,
    trustedOrigins: [config.origin],
    disabledPaths: [...DISABLED_PATHS],
    emailAndPassword: emailAndPasswordOptions(config, database, mailing),
    session: {
      expiresIn: idleSeconds,
      updateAge: sessionRefreshSeconds(idleSeconds),
      freshAge: SESSION_FRESH_SECONDS,
      cookieCache: { enabled: false },
      additionalFields: {
        sessionVersion: {
          type: 'number',
          input: false,
          required: true,
          defaultValue: 0,
          fieldName: 'session_version',
        },
        sessionStrength: {
          type: 'string',
          input: false,
          required: true,
          defaultValue: 'password',
          fieldName: 'session_strength',
        },
        // The mark of a long session (spec stay-signed-in). Better Auth puts the default on every session it makes, so
        // the mark never carries over by itself.
        staySignedIn: {
          type: 'boolean',
          input: false,
          required: true,
          defaultValue: false,
          fieldName: 'kit_stay_signed_in',
        },
      },
    },
    // The default window made explicit (spec achtergrondtaken, OV-A4): the cleanup period AUTH_RATE_LIMIT_KEEP_SECONDS
    // depends on it.
    rateLimit: { enabled: true, storage: 'database', window: AUTH_RATE_LIMIT_WINDOW_SECONDS },
    advanced: {
      useSecureCookies: false,
      cookies,
      ipAddress: { ipAddressHeaders: [config.clientIpHeader ?? NO_TRUSTED_IP_HEADER] },
    },
    hooks: createHooks(mailing, Date.now, {
      lifecycle,
      claimOnce: createClaimOnce(database),
      resetOwner: createResetOwner(database),
      endOpenAccess: createEndOpenAccess(database),
      longSessions: { enabled: config.staySignedIn === true, loginRequiresMfa: config.loginRequiresMfa },
    }),
    databaseHooks: createDatabaseHooks(lifecycle, createInviteeGuard(guardPool)),
    plugins: [twoFactor({ issuer: new URL(config.origin).hostname })],
    telemetry: { enabled: false },
  } satisfies BetterAuthOptions;
}

function createDatabaseHooks(
  lifecycle: AccountLifecycle,
  inviteeGuard: (account: { providerId: string; userId: string }) => Promise<void>,
) {
  return {
    session: { create: { before: lifecycle.beforeSession } },
    verification: {
      create: {
        before: async (verification, ctx) => {
          if (!ctx) return;
          await lifecycle.bindChallenge(verification, ctx.context, (data) =>
            ctx.context.internalAdapter.createVerificationValue(data),
          );
        },
      },
    },
    // An invited user has no credential account; it only comes into being when they set their password via the link.
    // That proves the email address (ADR 0043).
    account: {
      create: {
        // Spec accountbeheer-uitbreiding: a revoked invitation gives INVALID_TOKEN, not 23503 (revoke-invitation.ts).
        before: async (account) => {
          await inviteeGuard(account);
        },
        // Outside a request (seed, admin:create) Better Auth 1.7.7 passes `undefined` here, despite the type `| null`.
        after: async (account, ctx: AccountHookContext | null | undefined) => {
          if (account.providerId !== 'credential' || ctx === null || ctx === undefined) return;
          await ctx.context.internalAdapter.updateUser(account.userId, { emailVerified: true });
        },
      },
    },
  } satisfies NonNullable<BetterAuthOptions['databaseHooks']>;
}

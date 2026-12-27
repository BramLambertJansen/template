import { twoFactorClient } from 'better-auth/client/plugins';
import { createAuthClient } from 'better-auth/react';
import { ApiError } from './api-client.ts';
import { clearIdleKey } from './idle-clock.ts';

// The only place with better-auth/react (framework §2, ADR 0043): sign in, TOTP, set and change password, sign out. Errors from
// Better Auth become error codes from the registry (ApiError), so Form and AsyncView show the same texts as for the API.
// Same-origin with cookie; the CSRF check (ADR 0041) sees the headers the browser sends itself.

interface AuthFailure {
  readonly status: number;
  readonly code?: string | undefined;
}

type Step =
  | 'signIn'
  | 'verifyTotp'
  | 'verifyBackupCode'
  | 'enableTotp'
  | 'generateBackupCodes'
  | 'setPassword'
  | 'resetPassword'
  | 'signOut'
  | 'changePassword'
  | 'changeEmail';

// Per step: which error code a 4xx means. Sign-in always gives the same message (no distinction between an unknown
// email address and a wrong password); an invitation link gives one message for expired, used or unknown.
export function authErrorCode(step: Step, failure: AuthFailure): string {
  if (failure.status === 429) return 'RATE_LIMITED';
  if (failure.status >= 500) return serverErrorCode(step, failure);
  // Refused before Better Auth (other origin, ADR 0041): never disguise it as "wachtwoord klopt niet".
  if (failure.code === 'CSRF_REJECTED') return 'CSRF_REJECTED';
  if (step === 'verifyTotp' || step === 'verifyBackupCode') return codeStepCode(step, failure);
  if (step === 'generateBackupCodes') return changePasswordCode(failure);
  if (step === 'setPassword' || step === 'resetPassword') return passwordLinkCode(step, failure);
  if (step === 'signIn') return 'INVALID_CREDENTIALS';
  if (step === 'enableTotp') return enrolmentCode(failure);
  if (step === 'changePassword') return changePasswordCode(failure);
  if (step === 'changeEmail') return changeEmailCode(failure);
  return 'INTERNAL_ERROR';
}

// A code at sign-in, TOTP or recovery code (ADR 0113).
function codeStepCode(step: 'verifyTotp' | 'verifyBackupCode', failure: AuthFailure): string {
  // Better Auth's own limit on the attempts of one pending sign-in.
  if (failure.code === 'TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE') return 'RATE_LIMITED';
  if (failure.code === 'INVALID_TWO_FACTOR_COOKIE') return 'UNAUTHENTICATED';
  if (step === 'verifyTotp') return failure.code === 'UNAUTHENTICATED' ? 'UNAUTHENTICATED' : 'INVALID_TOTP';
  // Not for a recovery code: the server also answers UNAUTHENTICATED when session_version rose, and that stays "klopt
  // niet of al gebruikt", like ACCOUNT_BLOCKED and every other error (ADR 0113, "Consequences").
  return 'INVALID_BACKUP_CODE';
}

// Starting TOTP enrolment follows a password that was just accepted: only Better Auth's own refusal of it is "wrong".
function enrolmentCode(failure: AuthFailure): string {
  if (failure.code === 'INVALID_PASSWORD') return 'INVALID_CREDENTIALS';
  return failure.status === 401 ? 'UNAUTHENTICATED' : 'INTERNAL_ERROR';
}

// Spec eigen-account: wrong current password, invalid new password, MFA requirement of the before hook, expired session.
// Generating new recovery codes (ADR 0113) needs the same: password and an mfa session.
// A Map, not an object: Betterleaks (generic-password) reads `INVALID_PASSWORD: '…'` as a secret.
const CHANGE_PASSWORD_CODES: ReadonlyMap<string, string> = new Map([
  ['INVALID_PASSWORD', 'WRONG_PASSWORD'],
  ['PASSWORD_TOO_SHORT', 'VALIDATION'],
  ['PASSWORD_TOO_LONG', 'VALIDATION'],
  ['VALIDATION', 'VALIDATION'],
  ['MFA_REQUIRED', 'MFA_REQUIRED'],
]);

function changePasswordCode(failure: AuthFailure): string {
  if (failure.status === 401) return 'UNAUTHENTICATED';
  return CHANGE_PASSWORD_CODES.get(failure.code ?? '') ?? 'INTERNAL_ERROR';
}

const PASSWORD_LENGTH_CODES: ReadonlySet<string> = new Set(['PASSWORD_TOO_SHORT', 'PASSWORD_TOO_LONG']);

// Setting a password via a link: the invitation (INVITATION_INVALID) or the reset link from an admin (spec
// accountbeheer-uitbreiding: same call, its own error code RESET_LINK_INVALID).
function passwordLinkCode(step: 'setPassword' | 'resetPassword', failure: AuthFailure): string {
  if (step === 'setPassword') return failure.code === 'PASSWORD_TOO_SHORT' ? 'VALIDATION' : 'INVITATION_INVALID';
  return PASSWORD_LENGTH_CODES.has(failure.code ?? '') ? 'VALIDATION' : 'RESET_LINK_INVALID';
}

// Spec eigen-account: a session older than 10 minutes, the MFA requirement of the before hook, an invalid or equal address, expired session.
const CHANGE_EMAIL_CODES: ReadonlyMap<string, string> = new Map([
  ['SESSION_NOT_FRESH', 'SESSION_NOT_FRESH'],
  ['MFA_REQUIRED', 'MFA_REQUIRED'],
]);

function changeEmailCode(failure: AuthFailure): string {
  if (failure.status === 401) return 'UNAUTHENTICATED';
  if (failure.status === 400) return 'VALIDATION';
  return CHANGE_EMAIL_CODES.get(failure.code ?? '') ?? 'INTERNAL_ERROR';
}

function fail(step: Step, failure: AuthFailure): never {
  throw new ApiError(authErrorCode(step, failure), failure.status);
}

// Setting a password via a link: the invitation or the reset link from an admin (other error code). One line per kind, so
// the secret scan (generic-password) does not read two step names on one line as a password.
const stepBySoort: Readonly<Record<'uitnodiging' | 'reset', Step>> = {
  uitnodiging: 'setPassword',
  reset: 'resetPassword',
};

export type SignInResult = 'totp' | 'signed-in';

// The choice "stay signed in on this device" (spec stay-signed-in): only sent when made.
const choice = (staySignedIn: boolean | undefined) => (staySignedIn === true ? { staySignedIn } : {});

export function createAuthApi(baseURL: string) {
  // One client per call: it captures `fetch` on creation, and we keep no session state in the client (the app uses only
  // these methods, no hooks). That way a test that stubs fetch per test always sees the current stub.
  const getClient = () => createAuthClient({ baseURL, basePath: '/api/auth', plugins: [twoFactorClient()] });

  return {
    // 'totp': the admin has TOTP and must give the code first (no session yet). 'signed-in': session with strength password.
    async signIn(email: string, password: string, staySignedIn?: boolean): Promise<SignInResult> {
      const { data, error } = await getClient().signIn.email({ email, password, ...choice(staySignedIn) });
      if (error !== null) fail('signIn', error);
      if ('twoFactorRedirect' in data && data.twoFactorRedirect === true) return 'totp';
      // A new session starts with a new idle time (spec idle-sign-out).
      clearIdleKey();
      return 'signed-in';
    },
    async verifyTotp(code: string, staySignedIn?: boolean): Promise<void> {
      const { error } = await getClient().twoFactor.verifyTotp({ code, ...choice(staySignedIn) });
      if (error !== null) fail('verifyTotp', error);
      clearIdleKey();
    },
    // Sign in with a recovery code instead of TOTP (ADR 0113): without trustDevice and disableSession (the server refuses those).
    async verifyBackupCode(code: string, staySignedIn?: boolean): Promise<void> {
      const { error } = await getClient().twoFactor.verifyBackupCode({ code, ...choice(staySignedIn) });
      if (error !== null) fail('verifyBackupCode', error);
      clearIdleKey();
    },
    // New recovery codes (ADR 0113 point 5): password and an mfa session; the old ones expire. The codes only go back to
    // the caller, which keeps them in the component's state.
    async generateBackupCodes(password: string): Promise<readonly string[]> {
      const { data, error } = await getClient().twoFactor.generateBackupCodes({ password });
      if (error !== null) fail('generateBackupCodes', error);
      return data.backupCodes;
    },
    // Enrol TOTP (spec: admin without TOTP). Active only after verifyTotp with a code from the app.
    async enableTotp(password: string): Promise<{ totpURI: string; backupCodes: readonly string[] }> {
      const { data, error } = await getClient().twoFactor.enable({ password });
      if (error !== null) fail('enableTotp', error);
      // The server has only TOTP (no email OTP); any other response is a configuration error.
      if (data.method !== 'totp') throw new ApiError('INTERNAL_ERROR', 500);
      return { totpURI: data.totpURI, backupCodes: data.backupCodes };
    },
    // kind 'reset': the reset link from an admin (other error code, RESET_LINK_INVALID); otherwise the invitation.
    async setPassword(
      token: string,
      newPassword: string,
      soort: 'uitnodiging' | 'reset' = 'uitnodiging',
    ): Promise<void> {
      const { error } = await getClient().resetPassword({ token, newPassword });
      if (error !== null) fail(stepBySoort[soort], error);
    },
    // Spec eigen-account: revoking other sessions is mandatory (otherwise the server refuses with VALIDATION).
    async changePassword(currentPassword: string, newPassword: string): Promise<void> {
      const { error } = await getClient().changePassword({ currentPassword, newPassword, revokeOtherSessions: true });
      if (error !== null) fail('changePassword', error);
    },
    // Spec eigen-account: step 1 goes to the old address; the server answers the same for a free and a taken address.
    async changeEmail(newEmail: string): Promise<void> {
      const { error } = await getClient().changeEmail({ newEmail });
      if (error !== null) fail('changeEmail', error);
    },
    async signOut(): Promise<void> {
      const { error } = await getClient().signOut();
      if (error !== null) fail('signOut', error);
    },
  };
}

function serverErrorCode(step: Step, failure: AuthFailure): string {
  if (failure.status === 503 && failure.code === 'AUTH_BUSY' && (step === 'setPassword' || step === 'resetPassword'))
    return 'AUTH_BUSY';
  return 'INTERNAL_ERROR';
}

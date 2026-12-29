import { APIError } from 'better-auth/api';
import { z } from 'zod';
import { EMAIL_CHANGE_TTL_SECONDS } from '../../shared/limits.ts';
import { logUnexpectedError } from '../http/safe-error-log.ts';
import type { Auth } from './auth.ts';
import { MailSendError, runWithMailOutcome } from './mail-outcome.ts';
import { emailLinkKey, signedPart } from './one-time-use.ts';
import { describeDevice } from './user-agent.ts';
import { isMarked, sessionRejection } from './session-policy.ts';

// The own account (spec eigen-account): changing the name outside /update-user (that endpoint is closed: it also
// accepts `image` and does not know the limits of the app), own sessions without tokens to the browser (/list-sessions
// is closed) and confirming an email change via the own POST route (/verify-email is closed). The route validates the
// input; the user and the session come from ctx.actor, never from the input.
export async function renameUser(auth: Auth, userId: string, name: string): Promise<void> {
  const context = await auth.$context;
  await context.internalAdapter.updateUser(userId, { name });
}

// Who asks: the user and their current session, from ctx.actor.
export interface SessionOwner {
  readonly userId: string;
  readonly sessionId: string;
}

export interface OwnSession {
  readonly id: string;
  readonly device: string | null;
  readonly createdAt: string;
  readonly lastActiveAt: string;
  readonly current: boolean;
}

// A session that is not this user's or does not exist (same error: no enumeration).
export class SessionNotFoundError extends Error {}
// You end your own current session by logging out, not here.
export class CurrentSessionError extends Error {}
// Expired, forged, already used or from another account.
export class EmailLinkInvalidError extends Error {
  constructor(options?: ErrorOptions) {
    super('EMAIL_LINK_INVALID', options);
  }
}

// Newest first. authGateway.getSession already refuses sessions older than the absolute lifetime, so they are not in
// it.
export async function listOwnSessions(auth: Auth, who: SessionOwner, now: number = Date.now()): Promise<OwnSession[]> {
  const { internalAdapter } = await auth.$context;
  const user = await internalAdapter.findUserById(who.userId);
  if (user === null) return [];
  const sessions = await internalAdapter.listSessions(who.userId, { onlyActiveSessions: true });
  return sessions
    .filter((session) => {
      const long = isMarked(session) && auth.longSessions.enabled;
      return session.expiresAt.getTime() > now && sessionRejection({ session, user }, now, long) === null;
    })
    .toSorted((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
    .map((session) => ({
      id: session.id,
      device: describeDevice(session.userAgent),
      createdAt: session.createdAt.toISOString(),
      lastActiveAt: session.updatedAt.toISOString(),
      current: session.id === who.sessionId,
    }));
}

export async function revokeOwnSession(auth: Auth, who: SessionOwner, id: string): Promise<void> {
  const { internalAdapter } = await auth.$context;
  const target = (await internalAdapter.listSessions(who.userId)).find((session) => session.id === id);
  if (target === undefined) throw new SessionNotFoundError();
  if (target.id === who.sessionId) throw new CurrentSessionError();
  await internalAdapter.deleteSession(target.token);
}

export async function revokeOtherSessions(auth: Auth, who: SessionOwner): Promise<void> {
  const { internalAdapter } = await auth.$context;
  const others = (await internalAdapter.listSessions(who.userId)).filter((session) => session.id !== who.sessionId);
  if (others.length > 0) await internalAdapter.deleteSessions(others.map((session) => session.token));
}

// The two kinds of link of an email change; the route confirms only these steps (not a plain verification link).
const STEPS: ReadonlyMap<string, 'oud' | 'nieuw'> = new Map([
  ['change-email-confirmation', 'oud'],
  ['change-email-verification', 'nieuw'],
]);

const tokenPayload = z.object({
  email: z.string(),
  updateTo: z.string(),
  requestType: z.string(),
  exp: z.number().int(),
});

// The token is a JWT; Better Auth checks the signature itself in verifyEmail. Here only what we need.
interface TokenFacts {
  readonly step: 'oud' | 'nieuw';
  readonly oldEmail: string;
  readonly newEmail: string;
  readonly expiresAt: number;
}

function readToken(token: string): TokenFacts {
  try {
    const [, payload = ''] = token.split('.');
    const parsed = tokenPayload.parse(JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')));
    const step = STEPS.get(parsed.requestType);
    if (step === undefined) throw new EmailLinkInvalidError();
    return { step, oldEmail: parsed.email, newEmail: parsed.updateTo, expiresAt: parsed.exp };
  } catch (error) {
    throw error instanceof EmailLinkInvalidError ? error : new EmailLinkInvalidError();
  }
}

function isUniqueViolation(error: unknown): boolean {
  for (let current = error, depth = 0; depth < 3 && typeof current === 'object' && current !== null; depth += 1) {
    if ('code' in current && current.code === '23505') return true;
    current = 'cause' in current ? current.cause : null;
  }
  return false;
}

export interface ConfirmEmailInput extends SessionOwner {
  readonly name: string;
  readonly token: string;
  // The headers of the request: Better Auth checks that the link belongs to the logged-in user (INVALID_USER).
  readonly headers: Headers;
}

// A link works once (ADR 0075, spec inloggat-dichten): first what can be checked without a secret (shape, validity, and
// that the link belongs to the account of the actor, with the comparison of Better Auth, otherwise a link burns in the
// wrong account), then the claim; only after that verifyEmail checks the signature. Every refusal:
// EmailLinkInvalidError.
async function claimLink(auth: Auth, input: ConfirmEmailInput, now: number = Date.now()): Promise<TokenFacts> {
  const signed = signedPart(input.token);
  if (signed === null) throw new EmailLinkInvalidError();
  const facts = readToken(input.token);
  const ttlSeconds = facts.expiresAt - Math.floor(now / 1000);
  if (ttlSeconds < 1 || ttlSeconds > EMAIL_CHANGE_TTL_SECONDS) throw new EmailLinkInvalidError();
  const user = await (await auth.$context).internalAdapter.findUserById(input.userId);
  if (user === null || user.email !== facts.oldEmail) throw new EmailLinkInvalidError();
  if (!(await auth.claimOnce(emailLinkKey(input.userId, signed), ttlSeconds))) throw new EmailLinkInvalidError();
  return facts;
}

// Step 1 (old address) sends the link to the new address; step 2 changes the address, ends what was open (other
// sessions, waiting logins, reset links; end-open-access.ts) and notifies the old address (OV-7). Every error of Better
// Auth (expired, forged, other user, unknown account) and an address that got taken in between (23505) is one error:
// EmailLinkInvalidError. A mail of step 1 that cannot be sent is a MailSendError; the link is then used up.
export async function confirmEmail(auth: Auth, input: ConfirmEmailInput): Promise<'oud' | 'nieuw'> {
  const { step, oldEmail, newEmail } = await claimLink(auth, input);
  let mailFailed: boolean;
  try {
    const verify = () => auth.api.verifyEmail({ query: { token: input.token }, headers: input.headers });
    ({ failed: mailFailed } = await runWithMailOutcome(verify));
  } catch (error) {
    if (error instanceof APIError || isUniqueViolation(error)) throw new EmailLinkInvalidError({ cause: error });
    throw error;
  }
  if (mailFailed) throw new MailSendError();
  if (step === 'nieuw') {
    // Outside the try above: an error here reaches the caller and no notice goes out.
    await auth.endOpenAccess(input.userId, input.sessionId);
    // A failed notice does not undo the change: the address has already changed.
    try {
      await auth.mailing?.changed({ name: input.name, email: oldEmail }, newEmail);
    } catch (error) {
      logUnexpectedError(
        { label: 'email change: notice to the old address failed' },
        error,
        console.warn.bind(console),
      );
    }
  }
  return step;
}

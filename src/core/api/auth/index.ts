// Better Auth in the API (ADR 0041, 0043). Entry for the app; the options themselves are in options.ts.
export {
  authGateway,
  createAuth,
  type Auth,
  type AuthGateway,
  type CreateAuthConfig,
  type SessionInfo,
} from './auth.ts';
export {
  AccountAlreadyActiveError,
  AccountExistsError,
  AccountNotFoundError,
  inviteUser,
  reinviteUser,
  revokeInvitation,
  sendResetLink,
  type InvitationLifecycle,
} from './invitations.ts';
export { sendCoreMail, type CoreMail } from './core-mail.ts';
export { MailSendError } from './mail-outcome.ts';
export type { Invitation } from './options.ts';
export type { PurgeReport } from './purge.ts';
export {
  confirmEmail,
  CurrentSessionError,
  EmailLinkInvalidError,
  listOwnSessions,
  renameUser,
  revokeOtherSessions,
  revokeOwnSession,
  SessionNotFoundError,
  type OwnSession,
  type SessionOwner,
} from './profile.ts';

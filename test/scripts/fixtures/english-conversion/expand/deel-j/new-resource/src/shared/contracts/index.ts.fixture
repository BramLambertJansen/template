import {
  accountsListContract,
  activateContract,
  blockContract,
  deactivateContract,
  deleteAccountContract,
  inviteContract,
  reinviteContract,
  resetLinkContract,
  revokeInvitationContract,
  unblockContract,
} from './accounts.ts';
import {
  completeFileContract,
  deleteFileContract,
  downloadFileContract,
  filesListContract,
  startFileContract,
} from './files.ts';
import {
  confirmEmailContract,
  exportContract,
  meContract,
  renameContract,
  revokeOtherSessionsContract,
  revokeSessionContract,
  sessionsListContract,
} from './me.ts';

// Alle route-contracten van de app; de web-client is hierop getypt (src/web/lib/api.ts).
export const contracts = [
  meContract,
  renameContract,
  sessionsListContract,
  revokeSessionContract,
  revokeOtherSessionsContract,
  confirmEmailContract,
  exportContract,
  accountsListContract,
  inviteContract,
  reinviteContract,
  revokeInvitationContract,
  resetLinkContract,
  blockContract,
  unblockContract,
  deactivateContract,
  activateContract,
  deleteAccountContract,
  startFileContract,
  completeFileContract,
  filesListContract,
  downloadFileContract,
  deleteFileContract,
] as const;
export type Contracts = typeof contracts;

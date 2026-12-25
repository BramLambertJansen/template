import { accountContracts } from '../account.ts';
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
  renameContract,
  revokeOtherSessionsContract,
  revokeSessionContract,
  sessionsListContract,
} from './me.ts';

// All route contracts of the app; the web client is typed on them (src/web/lib/api.ts).
export const contracts = [
  ...accountContracts.all,
  renameContract,
  sessionsListContract,
  revokeSessionContract,
  revokeOtherSessionsContract,
  confirmEmailContract,
  exportContract,
  startFileContract,
  completeFileContract,
  filesListContract,
  downloadFileContract,
  deleteFileContract,
] as const;
export type Contracts = typeof contracts;

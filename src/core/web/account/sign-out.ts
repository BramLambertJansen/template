// The sign-out request (spec idle-sign-out). Its own file, because queries.ts imports idle-leave.ts and a cycle would
// follow. Stub (test plan of that spec): sendSignOut sends nothing yet; useLogout still does it itself.

// Apart from the errors of the sign-out itself: nothing was sent, and the text tells the user to reload.
import { notBuilt } from '../../shared/not-built.ts';

export class SignInClientNotLoadedError extends Error {}

// stillNeeded is asked after the client has loaded.
export function sendSignOut(stillNeeded?: () => boolean): Promise<void> {
  notBuilt(stillNeeded);
  return Promise.resolve();
}

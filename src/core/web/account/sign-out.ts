// The sign-out request (spec idle-sign-out). Its own file, because queries.ts imports idle-leave.ts and a cycle would
// follow.

// Apart from the errors of the sign-out itself: nothing was sent, and the text tells the user to reload.
export class SignInClientNotLoadedError extends Error {}

// stillNeeded is asked after the client has loaded.
export async function sendSignOut(stillNeeded?: () => boolean): Promise<void> {
  // Not at the top: this file is in the entry, and the client with better-auth must stay out of it.
  const { createAuthApi } = await import('../lib/auth.ts').catch((cause: unknown) => {
    throw new SignInClientNotLoadedError('the sign-in client did not load', { cause });
  });
  if (stillNeeded?.() === false) return;
  await createAuthApi(window.location.origin).signOut();
}

import { AsyncLocalStorage } from 'node:async_hooks';

// The outcome of a core mail (spec mail-outbox, part B, OV-1 a and OV-13). Better Auth catches every error from
// sendResetPassword and logs it in full (better-auth/dist/context/create-context.mjs:215); an SMTP rejection often
// carries the address. So captureMailError catches the error itself: inside runWithMailOutcome it only records that
// there was an error and resolves; outside it throws a new MailSendError without cause and without text. The original
// error never leaves this module.

export class MailSendError extends Error {
  constructor() {
    super('Mail kon niet worden verstuurd');
    this.name = 'MailSendError';
  }
}

// The mail the caller expects: the invitation (account without a credential) or the reset mail (with a credential).
export type ExpectedMail = 'invitation' | 'reset';

interface MailOutcomeState {
  readonly expected: ExpectedMail;
  failed: boolean;
  skipped: boolean;
}

const outcomes = new AsyncLocalStorage<MailOutcomeState>();

export interface MailOutcome<T> {
  readonly value: T;
  readonly failed: boolean;
  // The callback chose a different mail than expected (the account changed between check and send) and sent nothing.
  readonly skipped: boolean;
}

// Runs work in its own context; failed is true when one send in work failed. An error of work itself passes on
// unchanged.
export async function runWithMailOutcome<T>(
  work: () => T | Promise<T>,
  expected: ExpectedMail,
): Promise<MailOutcome<T>> {
  const state: MailOutcomeState = { expected, failed: false, skipped: false };
  const value = await outcomes.run(state, work);
  return { value, failed: state.failed, skipped: state.skipped };
}

// Inside a context: if the chosen mail does not match the expected one, false and skipped. Outside a context always
// true.
export function mailMatchesExpectation(chosen: ExpectedMail): boolean {
  const state = outcomes.getStore();
  if (state === undefined || state.expected === chosen) return true;
  state.skipped = true;
  return false;
}

export async function captureMailError(send: () => Promise<void>): Promise<void> {
  let failed = false;
  try {
    await send();
  } catch {
    failed = true;
  }
  if (!failed) return;
  const state = outcomes.getStore();
  if (state === undefined) throw new MailSendError();
  state.failed = true;
}

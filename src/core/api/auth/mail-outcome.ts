import { AsyncLocalStorage } from 'node:async_hooks';

// De uitkomst van een core-mail (spec mail-outbox, deel B, OV-1 a en OV-13). Better Auth vangt elke fout uit sendResetPassword
// en logt hem volledig (better-auth/dist/context/create-context.mjs:215); een SMTP-afwijzing draagt vaak het adres. Daarom vangt
// captureMailError de fout zelf af: binnen runWithMailOutcome legt hij alleen vast dát er een fout was en lost op; daarbuiten
// gooit hij een nieuwe MailSendError zonder cause en zonder tekst. De oorspronkelijke fout verlaat deze module nooit.

export class MailSendError extends Error {
  constructor() {
    super('Mail kon niet worden verstuurd');
    this.name = 'MailSendError';
  }
}

// De mail die de aanroeper verwacht: de uitnodiging (account zonder credential) of de resetmail (met credential).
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
  // De callback koos een andere mail dan verwacht (het account veranderde tussen controle en verzenden) en verstuurde niets.
  readonly skipped: boolean;
}

// Draait work in een eigen context; failed is true als één verzending in work faalde. Een fout van work zelf gaat ongewijzigd door.
export async function runWithMailOutcome<T>(
  work: () => T | Promise<T>,
  expected: ExpectedMail,
): Promise<MailOutcome<T>> {
  const state: MailOutcomeState = { expected, failed: false, skipped: false };
  const value = await outcomes.run(state, work);
  return { value, failed: state.failed, skipped: state.skipped };
}

// Binnen een context: past de gekozen mail niet bij de verwachte, dan false en skipped. Buiten een context altijd true.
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

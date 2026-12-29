import { renderMail } from './layout.ts';
import type { Mail } from './smtp.ts';
import { mailTexts, type CoreMailLanguage } from './texts.ts';

// The four mails of an email change (spec eigen-account, table "All visible text verbatim"), in the layout of core.
interface Base {
  readonly appName: string;
  readonly name: string;
  // The address the mail goes to.
  readonly to: string;
}

// Step 1: to the old address.
export function confirmOldAddressMail(
  input: Base & { readonly newEmail: string; readonly url: string },
  language?: CoreMailLanguage,
): Mail {
  const { appName, name, to, newEmail, url } = input;
  const { greeting, confirmOld: copy } = language?.texts ?? mailTexts;
  return {
    to,
    subject: copy.subject,
    ...renderMail(
      {
        appName,
        greeting: greeting(name),
        paragraphs: [copy.intro(appName, newEmail)],
        action: { label: copy.action, url, labelInText: true },
      },
      language,
    ),
  };
}

// Step 2: to the new address.
export function verifyNewAddressMail(input: Base & { readonly url: string }, language?: CoreMailLanguage): Mail {
  const { appName, name, to, url } = input;
  const { greeting, verifyNew: copy } = language?.texts ?? mailTexts;
  return {
    to,
    subject: copy.subject,
    ...renderMail(
      {
        appName,
        greeting: greeting(name),
        paragraphs: [copy.intro(appName)],
        action: { label: copy.action, url, labelInText: true },
      },
      language,
    ),
  };
}

// The requested address already belongs to another account: a neutral mail to the old address, without a link (OV-9).
export function addressTakenMail(input: Base & { readonly newEmail: string }, language?: CoreMailLanguage): Mail {
  const { appName, name, to, newEmail } = input;
  const { greeting, addressTaken: copy } = language?.texts ?? mailTexts;
  return {
    to,
    subject: copy.subject,
    ...renderMail(
      {
        appName,
        greeting: greeting(name),
        paragraphs: [copy.intro(appName, newEmail)],
      },
      language,
    ),
  };
}

// After step 2: to the old address (OV-7).
export function emailChangedMail(input: Base & { readonly newEmail: string }, language?: CoreMailLanguage): Mail {
  const { appName, name, to, newEmail } = input;
  const { greeting, emailChanged: copy } = language?.texts ?? mailTexts;
  return {
    to,
    subject: copy.subject,
    ...renderMail(
      {
        appName,
        greeting: greeting(name),
        paragraphs: [copy.intro(appName, newEmail)],
      },
      language,
    ),
  };
}

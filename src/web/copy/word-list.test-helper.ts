// What the word-list tests of both languages share (framework §7, .claude/rules/web.md): read every text of a set and
// report the ones that use a label or a word from the avoid list of that language.

export type Entry = readonly [path: string, text: string];

export interface WordList {
  /** A whole text that reads exactly so (buttons and menu items), and what it must say instead. */
  readonly labels: Readonly<Record<string, string>>;
  /** A word that may appear nowhere (case-insensitive, whole word), and what it must say instead. */
  readonly words: readonly (readonly [word: string, instead: string])[];
}

// Spec ui-language, "English words": labels are imperative verbs, "Sign in"/"Sign out", "Email address" as a label and
// "email" in a sentence, "Password", "Two-step verification", and sentence case. A new word belongs in this list, with
// the right alternative. Here and not in its test: the mail sets are checked outside src, because web may not import them.
export const ENGLISH: WordList = {
  labels: {
    Cancellation: 'Cancel',
    Saving: 'Save',
    Deletion: 'Delete',
    Sending: 'Send',
    Submit: 'Send',
    Closing: 'Close',
    Editing: 'Edit',
    Confirmation: 'Confirm',
    Email: 'Email address',
  },
  words: [
    ['login', 'sign in'],
    ['logout', 'sign out'],
    ['log in', 'sign in'],
    ['log out', 'sign out'],
    ['logged in', 'signed in'],
    ['logged out', 'signed out'],
    ['e-mail', 'email'],
    ['username', 'email address'],
    ['passcode', 'password'],
    ['two-factor', 'two-step verification'],
    ['2fa', 'two-step verification'],
  ],
};

// Names keep their own capital when a sentence or label mentions them ("Go to My account"). An app adds its own: a
// product, a company, a day of the week.
const NAMES = ['My account'];

/** A capitalised word after the first one, in the same sentence: Title Case instead of sentence case. */
function titleCase(entries: readonly Entry[]): string[] {
  return entries.flatMap(([path, text]) => {
    const plain = NAMES.reduce((rest, name) => rest.replaceAll(` ${name}`, ''), text);
    const words = plain.split(/[.?!:·]\s+/).flatMap((sentence) => sentence.trim().split(/\s+/).slice(1));
    const found = words.filter((word) => /^\p{Lu}\p{Ll}/u.test(word));
    return found.map(
      (word) => `${path}: "${word}" in "${text}" → sentence case, or a name for NAMES in word-list.test-helper.ts`,
    );
  });
}

export const englishViolations = (entries: readonly Entry[]): string[] => [
  ...violations(entries, ENGLISH),
  ...titleCase(entries),
];

/** All texts in a copy object, with their path; functions (texts with a value) are called with a sample value. */
export function texts(value: unknown, path: string): Entry[] {
  if (typeof value === 'string') return [[path, value]];
  if (typeof value === 'function') {
    const result: unknown = Reflect.apply(value, undefined, ['sample@template.test']);
    return texts(result, `${path}()`);
  }
  if (typeof value === 'object' && value !== null)
    return Object.entries(value).flatMap(([key, child]) => texts(child, `${path}.${key}`));
  return [];
}

export function violations(entries: readonly Entry[], { labels, words }: WordList): string[] {
  return entries.flatMap(([path, text]) => {
    const label = labels[text.trim()];
    const found = label === undefined ? [] : [`${path}: "${text}" → "${label}"`];
    for (const [word, instead] of words) {
      if (new RegExp(`\\b${word}\\b`, 'i').test(text)) found.push(`${path}: "${word}" in "${text}" → ${instead}`);
    }
    return found;
  });
}

import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { expectAbsent } from '../support/absence.ts';

// Spec mail-outbox (namespace outbox), outbox/AC-28: docs/operations/mail-outbox.md describes how to find a failed
// invitation, how to repair it, that a mail can go out twice (at-least-once, only the newest link works) and the difference
// between the two final codes: SMTP_ERROR (the server refused or was unreachable) and INTERNAL_ERROR (no outcome; the mail may
// still have arrived, so first have the mailbox checked, then invite again).
//
// Assumption about the shape of the runbook: headings (`#`), paragraphs, list items and table rows are each one unit; a claim
// must sit within one unit (the explanation of a code sits with the code, not three paragraphs further). The spec leaves the
// headings open; the test searches for word parts (find, repair, at-least-once).
// CHANGED (english-conversion-docs/AC-17): the comments of this file are English, as the runbook now is.
const PATH = 'docs/operations/mail-outbox.md';

function load(): string {
  expect(existsSync(PATH), `${PATH} does not exist`).toBe(true);
  return readFileSync(PATH, 'utf8');
}

// Units: each heading, table row and list item is one unit; a paragraph runs to the next empty line.
function units(text: string): string[] {
  const result: string[] = [];
  let current: string[] = [];
  const flush = () => {
    if (current.length > 0) result.push(current.join(' ').replace(/\s+/g, ' ').trim());
    current = [];
  };
  for (const line of text.split('\n')) {
    if (line.trim() === '') flush();
    else if (/^\s*(#{1,6}\s|\||[-*]\s|\d+\.\s)/.test(line)) {
      flush();
      current.push(line);
      if (/^\s*(#{1,6}\s|\|)/.test(line)) flush();
    } else current.push(line);
  }
  flush();
  return result;
}

const headings = (text: string): string[] =>
  text
    .split('\n')
    .filter((line) => /^#{1,6}\s/.test(line))
    .map((line) => line.replace(/^#+\s*/, ''));

const unitWith = (all: readonly string[], ...patterns: RegExp[]): string | undefined =>
  all.find((unit) => patterns.every((pattern) => pattern.test(unit)));

describe('docs/operations/mail-outbox.md (outbox/AC-28)', () => {
  test('outbox/AC-28: the runbook exists and has headings for find, repair and at-least-once', () => {
    const found = headings(load());

    // CHANGED (english-conversion-docs/AC-17): the headings are English; was /vind/i and /herstel/i.
    expect(found.some((heading) => /\bfind/i.test(heading)), `headings: ${found.join(' | ')}`).toBe(true);
    expect(found.some((heading) => /repair/i.test(heading)), `headings: ${found.join(' | ')}`).toBe(true);
    expect(found.some((heading) => /at-least-once/i.test(heading)), `headings: ${found.join(' | ')}`).toBe(true);
  });

  test('outbox/AC-28: find: a failed invitation shows as "failed" in the account list', () => {
    const all = units(load());

    // CHANGED (english-conversion-docs/AC-17): English key words; was /accountlijst|lijst met accounts/i and /mislukt/i.
    expect(unitWith(all, /account list/i, /failed/i)).toBeDefined();
  });

  test('outbox/AC-28: repair: "Opnieuw uitnodigen" in the action menu of the row', () => {
    const all = units(load());

    // CHANGED (english-conversion-docs/AC-17): the UI string stays Dutch, the menu is English; was /actiemenu|menu/i.
    expect(unitWith(all, /Opnieuw uitnodigen/, /action menu/i)).toBeDefined();
  });

  test('outbox/AC-28: SMTP outage: what the worker does (new attempts, then failed) and that restoring SMTP is enough to keep trying', () => {
    const all = units(load());

    // CHANGED (english-conversion-docs/AC-17): English key word; was /pogingen|opnieuw proberen/i.
    expect(unitWith(all, /SMTP/i, /attempts/i)).toBeDefined();
  });

  test('outbox/AC-28: at-least-once: a mail can go out twice and only the newest link works', () => {
    const all = units(load());

    // CHANGED (english-conversion-docs/AC-17): English key words; was /twee keer|dubbel/i and /nieuwste link/i.
    expect(unitWith(all, /at-least-once/i, /twice/i)).toBeDefined();
    expect(unitWith(all, /newest link/i)).toBeDefined();
  });

  test('outbox/AC-28: SMTP_ERROR: the mail server refused or was unreachable', () => {
    const all = units(load());

    // CHANGED (english-conversion-docs/AC-17): English key words; was /weiger|onbereikbaar/i.
    const smtp = unitWith(all, /SMTP_ERROR/, /refused|unreachable/i);

    expect(smtp, 'no unit that explains SMTP_ERROR (refused or unreachable)').toBeDefined();
    expectAbsent(smtp ?? '', /INTERNAL_ERROR/, { recognizes: ['INTERNAL_ERROR'] });
  });

  test('outbox/AC-28: INTERNAL_ERROR: no outcome, the mail may still have arrived; first have the mailbox checked, then invite again', () => {
    const all = units(load());

    // CHANGED (english-conversion-docs/AC-17): English key words; was /opnieuw uitnodigen/i, /nakijk|controleer|controle/i
    // and /aangekomen|ontvangen|bezorgd/i.
    const internal = unitWith(all, /INTERNAL_ERROR/, /mailbox/i, /invite again/i);

    expect(internal, 'no unit that explains INTERNAL_ERROR with the mailbox and inviting again').toBeDefined();
    expect(internal).toMatch(/checked|check/i);
    expect(internal).toMatch(/arrived|received|delivered/i);
    expectAbsent(internal ?? '', /SMTP_ERROR/, { recognizes: ['SMTP_ERROR'] });
    // The order: first the mailbox, then invite again.
    expect(internal?.search(/mailbox/i) ?? -1).toBeLessThan(internal?.search(/invite again/i) ?? -1);
  });

  test('outbox/AC-28: the two codes each sit in their own unit (the difference is explained, not only named)', () => {
    const all = units(load());

    const smtp = all.findIndex((unit) => /SMTP_ERROR/.test(unit));
    const internal = all.findIndex((unit) => /INTERNAL_ERROR/.test(unit));

    expect(smtp).toBeGreaterThanOrEqual(0);
    expect(internal).toBeGreaterThanOrEqual(0);
    expect(smtp).not.toBe(internal);
  });
});

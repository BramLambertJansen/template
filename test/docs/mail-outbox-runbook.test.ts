import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { expectAbsent } from '../support/absence.ts';

// Spec mail-outbox (namespace outbox), outbox/AC-28: docs/operations/mail-outbox.md beschrijft hoe je een mislukte uitnodiging
// vindt, hoe je herstelt, dat een mail twee keer kan gaan (at-least-once, alleen de nieuwste link werkt) en het verschil tussen de
// twee eindcodes: SMTP_ERROR (server weigerde of onbereikbaar) en INTERNAL_ERROR (geen uitkomst; de mail kan wel zijn aangekomen,
// eerst de mailbox laten nakijken, dan opnieuw uitnodigen).
//
// Aanname over de vorm van het runbook: koppen (`#`), alinea's, lijstitems en tabelrijen zijn elk een eenheid; een bewering moet
// binnen één eenheid staan (de uitleg van een code staat bij de code, niet drie alinea's verder). De spec laat de koppen vrij;
// de test zoekt op woorddelen (vind, herstel, at-least-once).
const PATH = 'docs/operations/mail-outbox.md';

function load(): string {
  expect(existsSync(PATH), `${PATH} bestaat niet`).toBe(true);
  return readFileSync(PATH, 'utf8');
}

// Eenheden: elke kop, tabelrij en lijstitem is een eenheid; een alinea loopt tot de volgende lege regel.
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
  test('outbox/AC-28: het runbook bestaat en heeft koppen voor vinden, herstellen en at-least-once', () => {
    const found = headings(load());

    // CHANGED (english-conversion-docs/AC-17): the headings are English; was /vind/i and /herstel/i.
    expect(found.some((heading) => /\bfind/i.test(heading)), `koppen: ${found.join(' | ')}`).toBe(true);
    expect(found.some((heading) => /repair/i.test(heading)), `koppen: ${found.join(' | ')}`).toBe(true);
    expect(found.some((heading) => /at-least-once/i.test(heading)), `koppen: ${found.join(' | ')}`).toBe(true);
  });

  test('outbox/AC-28: vinden: een mislukte uitnodiging staat als "mislukt" in de accountlijst', () => {
    const all = units(load());

    // CHANGED (english-conversion-docs/AC-17): English key words; was /accountlijst|lijst met accounts/i and /mislukt/i.
    expect(unitWith(all, /account list/i, /failed/i)).toBeDefined();
  });

  test('outbox/AC-28: herstellen: "Opnieuw uitnodigen" in het actiemenu van de rij', () => {
    const all = units(load());

    // CHANGED (english-conversion-docs/AC-17): the UI string stays Dutch, the menu is English; was /actiemenu|menu/i.
    expect(unitWith(all, /Opnieuw uitnodigen/, /action menu/i)).toBeDefined();
  });

  test('outbox/AC-28: SMTP-storing: wat de worker doet (nieuwe pogingen, daarna mislukt) en dat herstel van SMTP genoeg is om te blijven proberen', () => {
    const all = units(load());

    // CHANGED (english-conversion-docs/AC-17): English key word; was /pogingen|opnieuw proberen/i.
    expect(unitWith(all, /SMTP/i, /attempts/i)).toBeDefined();
  });

  test('outbox/AC-28: at-least-once: een mail kan twee keer gaan en alleen de nieuwste link werkt', () => {
    const all = units(load());

    // CHANGED (english-conversion-docs/AC-17): English key words; was /twee keer|dubbel/i and /nieuwste link/i.
    expect(unitWith(all, /at-least-once/i, /twice/i)).toBeDefined();
    expect(unitWith(all, /newest link/i)).toBeDefined();
  });

  test('outbox/AC-28: SMTP_ERROR: de mailserver weigerde of was onbereikbaar', () => {
    const all = units(load());

    // CHANGED (english-conversion-docs/AC-17): English key words; was /weiger|onbereikbaar/i.
    const smtp = unitWith(all, /SMTP_ERROR/, /refused|unreachable/i);

    expect(smtp, 'geen eenheid die SMTP_ERROR uitlegt (weigerde of onbereikbaar)').toBeDefined();
    expectAbsent(smtp ?? '', /INTERNAL_ERROR/, { recognizes: ['INTERNAL_ERROR'] });
  });

  test('outbox/AC-28: INTERNAL_ERROR: geen uitkomst, de mail kan wel zijn aangekomen; eerst de mailbox laten nakijken, dan opnieuw uitnodigen', () => {
    const all = units(load());

    // CHANGED (english-conversion-docs/AC-17): English key words; was /opnieuw uitnodigen/i, /nakijk|controleer|controle/i
    // and /aangekomen|ontvangen|bezorgd/i.
    const internal = unitWith(all, /INTERNAL_ERROR/, /mailbox/i, /invite again/i);

    expect(internal, 'geen eenheid die INTERNAL_ERROR uitlegt met de mailbox en opnieuw uitnodigen').toBeDefined();
    expect(internal).toMatch(/checked|check/i);
    expect(internal).toMatch(/arrived|received|delivered/i);
    expectAbsent(internal ?? '', /SMTP_ERROR/, { recognizes: ['SMTP_ERROR'] });
    // De volgorde: eerst de mailbox, dan opnieuw uitnodigen.
    expect(internal?.search(/mailbox/i) ?? -1).toBeLessThan(internal?.search(/invite again/i) ?? -1);
  });

  test('outbox/AC-28: de twee codes staan elk in een eigen eenheid (het verschil is uitgelegd, niet alleen genoemd)', () => {
    const all = units(load());

    const smtp = all.findIndex((unit) => /SMTP_ERROR/.test(unit));
    const internal = all.findIndex((unit) => /INTERNAL_ERROR/.test(unit));

    expect(smtp).toBeGreaterThanOrEqual(0);
    expect(internal).toBeGreaterThanOrEqual(0);
    expect(smtp).not.toBe(internal);
  });
});

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { acItem, acTekstViolations, VRIJSTELLING } from '../../scripts/kit/ac-tekst.mjs';
import { isDutch, isEnglish, readParserKeywords } from '../../scripts/kit/language-detector.mjs';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';

// Leerpunt #940, check-docs regel 20: een nieuwe GEWIJZIGD-regel voor een AC in een testbestand, terwijl het lijstitem van
// dat AC in de spec gelijk is aan dat op de basis (origin/main), is een overtreding. De bomen staan in het geheugen; de
// koppeling aan de merge-base zit in `docsKrimp` (scripts/kit/check-docs.mjs) en is dezelfde als voor regel 6.
type Boom = { bestanden: string[]; lees: (pad: string) => string | null };

const boom = (bestanden: Record<string, string>): Boom => ({
  bestanden: Object.keys(bestanden),
  lees: (pad) => bestanden[pad] ?? null,
});

const SPEC = 'docs/template/specs/x.md';
const TEST = 'test/x.test.ts';

const spec = (ac1: string) =>
  [
    '---',
    'status: goedgekeurd',
    'namespace: xn',
    '---',
    '',
    '## Acceptatiecriteria',
    '',
    `- **xn/AC-1** — ${ac1}`,
    '  met een vervolgregel.',
    '- **xn/AC-2** — Iets anders.',
    '',
  ].join('\n');

const testTekst = (...regels: string[]) => [...regels, "test('xn/AC-1: doet iets', () => {});", ''].join('\n');

const basis = boom({ [SPEC]: spec('Alleen aanmaken.'), [TEST]: testTekst() });
const sleutels = (nu: Boom, hernoemd: Record<string, string> = {}) =>
  acTekstViolations({ basis, nu, hernoemd }).map((violation) => violation.key);

describe('check-docs regel 20: AC-tekst na een testwijziging (leerpunt #940)', () => {
  test('nieuwe GEWIJZIGD-regel voor een AC met ongewijzigde AC-tekst is een overtreding', () => {
    const nu = boom({ [SPEC]: spec('Alleen aanmaken.'), [TEST]: testTekst('// GEWIJZIGD (xn/AC-1): ook bijwerken.') });
    expect(sleutels(nu)).toEqual(['docs:ac-tekst:x:AC-1']);
  });

  test('bijgewerkte AC-tekst in dezelfde wijziging: groen', () => {
    const nu = boom({
      [SPEC]: spec('Aanmaken en bijwerken.'),
      [TEST]: testTekst('// GEWIJZIGD (xn/AC-1): ook bijwerken.'),
    });
    expect(sleutels(nu)).toEqual([]);
  });

  test(`"${VRIJSTELLING}" in het commentaar, ook op een vervolgregel: groen`, () => {
    const opRegel = testTekst(`// GEWIJZIGD (xn/AC-1): alleen de testnaam; ${VRIJSTELLING}.`);
    const opVervolg = testTekst('// GEWIJZIGD (xn/AC-1): alleen de testnaam', `// ${VRIJSTELLING}.`);
    expect(sleutels(boom({ [SPEC]: spec('Alleen aanmaken.'), [TEST]: opRegel }))).toEqual([]);
    expect(sleutels(boom({ [SPEC]: spec('Alleen aanmaken.'), [TEST]: opVervolg }))).toEqual([]);
  });

  test('een GEWIJZIGD-regel die al op de basis stond, ook in een verhuisd testbestand: groen', () => {
    const regel = '// GEWIJZIGD (xn/AC-1): ook bijwerken.';
    const oud = boom({ [SPEC]: spec('Alleen aanmaken.'), [TEST]: testTekst(regel) });
    const nu = boom({ [SPEC]: spec('Alleen aanmaken.'), 'test/y.test.ts': testTekst(regel) });
    expect(acTekstViolations({ basis: oud, nu, hernoemd: {} })).toEqual([]);
  });

  test('een GEWIJZIGD-regel zonder AC-id met voorvoegsel, of voor een onbekende spec: groen', () => {
    const zonderId = testTekst('// GEWIJZIGD (spec x, PR-3): AC-1 kreeg een testnaam.');
    const onbekend = testTekst('// GEWIJZIGD (ander/AC-1): iets.');
    expect(sleutels(boom({ [SPEC]: spec('Alleen aanmaken.'), [TEST]: zonderId }))).toEqual([]);
    expect(sleutels(boom({ [SPEC]: spec('Alleen aanmaken.'), [TEST]: onbekend }))).toEqual([]);
  });

  test('een spec of AC die op de basis niet bestond: groen', () => {
    const regel = testTekst('// GEWIJZIGD (xn/AC-1): ook bijwerken.');
    const nieuweSpec = acTekstViolations({
      basis: boom({ [TEST]: testTekst() }),
      nu: boom({ [SPEC]: spec('Alleen aanmaken.'), [TEST]: regel }),
      hernoemd: {},
    });
    expect(nieuweSpec).toEqual([]);
  });

  test('een AC dat op de basis nog niet gebouwd was (de bouw-PR noemt het als reden): groen', () => {
    const ongebouwd = boom({ [SPEC]: spec('Alleen aanmaken.'), [TEST]: "test('iets', () => {});\n" });
    const nu = boom({
      [SPEC]: spec('Alleen aanmaken.'),
      [TEST]: testTekst('// GEWIJZIGD (xn/AC-1): nu volgens de spec.'),
    });
    expect(acTekstViolations({ basis: ongebouwd, nu, hernoemd: {} })).toEqual([]);
  });

  test('CRLF-regeleinden en een pgTAP-commentaar met de vrijstelling op de vervolgregel', () => {
    const crlf = testTekst('// GEWIJZIGD (xn/AC-1): ook bijwerken.').replaceAll('\n', '\r\n');
    expect(sleutels(boom({ [SPEC]: spec('Alleen aanmaken.'), [TEST]: crlf }))).toEqual(['docs:ac-tekst:x:AC-1']);
    const pgtap = testTekst('-- GEWIJZIGD (xn/AC-1): alleen de opzet', `-- ${VRIJSTELLING}.`);
    expect(sleutels(boom({ [SPEC]: spec('Alleen aanmaken.'), [TEST]: pgtap }))).toEqual([]);
  });

  test('de regel noemt de specnaam terwijl het lijstitem onder de namespace staat: toch een overtreding', () => {
    const nu = boom({ [SPEC]: spec('Alleen aanmaken.'), [TEST]: testTekst('// GEWIJZIGD (x/AC-1): ook bijwerken.') });
    expect(sleutels(nu)).toEqual(['docs:ac-tekst:x:AC-1']);
  });

  test('een hernoemde spec vergelijkt met haar oude pad; de sleutel draagt de nieuwe naam', () => {
    const nieuw = 'docs/template/specs/y.md';
    const nu = boom({ [nieuw]: spec('Alleen aanmaken.'), [TEST]: testTekst('// GEWIJZIGD (xn/AC-1): ook bijwerken.') });
    expect(sleutels(nu, { [nieuw]: SPEC })).toEqual(['docs:ac-tekst:y:AC-1']);
  });

  test('acItem neemt de ingesprongen vervolgregels mee en stopt bij het volgende lijstitem', () => {
    expect(acItem(spec('Alleen aanmaken.'), 'xn/AC-1')).toBe(
      '- **xn/AC-1** — Alleen aanmaken.\n  met een vervolgregel.',
    );
    expect(acItem(spec('Alleen aanmaken.'), 'xn/AC-9')).toBeNull();
  });
});

// Spec english-conversion-comments, AC-6 ("Check rules" rule 5, D13): a marker line whose Dutch reason is translated to
// English, with the same AC ids and the marker word in either language, is the same marker as on the base. The reasons
// live in test/scripts/fixtures/english-conversion/ac-tekst/markers.json.
interface Reasons {
  dutch: string;
  dutchOther: string;
  english: string;
  englishOther: string;
}
const reasons = unsafeCast<Reasons>(
  JSON.parse(
    readFileSync(
      path.resolve(import.meta.dirname, '../scripts/fixtures/english-conversion/ac-tekst/markers.json'),
      'utf8',
    ),
  ),
  'fixture shape',
);
/** The spec of the base tree, and the violation key of an AC (one literal each, so no Dutch unit repeats). */
const specText = basis.lees(SPEC) ?? '';
const key = (n: number) => `docs:ac-tekst:x:AC-${String(n)}`;
/** A test file that builds AC-1 and AC-2, with the given marker line on top. */
const markerFile = (line: string) =>
  [line, "test('xn/AC-1: does something', () => {});", "test('xn/AC-2: does more', () => {});", ''].join('\n');
const translatedKeys = (baseLine: string, headLine: string) =>
  acTekstViolations({
    basis: boom({ [SPEC]: specText, [TEST]: markerFile(baseLine) }),
    nu: boom({ [SPEC]: specText, [TEST]: markerFile(headLine) }),
    hernoemd: {},
  }).map((violation) => violation.key);

describe('english-conversion-comments/AC-6: a translated change-marker line is the same marker', () => {
  test('english-conversion-comments/AC-6: the fixture reasons are Dutch and English for the detector (precondition)', () => {
    for (const keywords of [[], readParserKeywords(path.resolve(import.meta.dirname, '../..'))]) {
      expect(isDutch(reasons.dutch, keywords), reasons.dutch).toBe(true);
      expect(isDutch(reasons.dutchOther, keywords), reasons.dutchOther).toBe(true);
      expect(isEnglish(reasons.english, keywords), reasons.english).toBe(true);
      expect(isEnglish(reasons.englishOther, keywords), reasons.englishOther).toBe(true);
    }
  });

  test('english-conversion-comments/AC-6: GEWIJZIGD with a Dutch reason rewritten as CHANGED with an English reason is no new marker', () => {
    const keys = translatedKeys(`// GEWIJZIGD (xn/AC-1): ${reasons.dutch}`, `// CHANGED (xn/AC-1): ${reasons.english}`);
    expect(keys).toEqual([]);
  });

  test('english-conversion-comments/AC-6: GEWIJZIGD kept with the English reason is no new marker', () => {
    const keys = translatedKeys(
      `// GEWIJZIGD (xn/AC-1): ${reasons.dutch}`,
      `// GEWIJZIGD (xn/AC-1): ${reasons.english}`,
    );
    expect(keys).toEqual([]);
  });

  test('english-conversion-comments/AC-6: a pgTAP marker translated the same way is no new marker', () => {
    const keys = translatedKeys(`-- GEWIJZIGD (xn/AC-1): ${reasons.dutch}`, `-- CHANGED (xn/AC-1): ${reasons.english}`);
    expect(keys).toEqual([]);
  });

  test('english-conversion-comments/AC-6: a translated marker that names another AC id is a new marker', () => {
    const keys = translatedKeys(`// GEWIJZIGD (xn/AC-1): ${reasons.dutch}`, `// CHANGED (xn/AC-2): ${reasons.english}`);
    expect(keys).toEqual([key(2)]);
  });

  test('english-conversion-comments/AC-6: a translated marker that names an extra AC id is a new marker', () => {
    const keys = translatedKeys(
      `// GEWIJZIGD (xn/AC-1): ${reasons.dutch}`,
      `// CHANGED (xn/AC-1, xn/AC-2): ${reasons.english}`,
    );
    expect(keys).toEqual([key(1), key(2)]);
  });

  test('english-conversion-comments/AC-6: a Dutch reason rewritten into another Dutch reason is a new marker', () => {
    const keys = translatedKeys(
      `// GEWIJZIGD (xn/AC-1): ${reasons.dutch}`,
      `// GEWIJZIGD (xn/AC-1): ${reasons.dutchOther}`,
    );
    expect(keys).toEqual([key(1)]);
  });

  test('english-conversion-comments/AC-6: an English reason rewritten is a new marker', () => {
    const keys = translatedKeys(
      `// CHANGED (xn/AC-1): ${reasons.english}`,
      `// CHANGED (xn/AC-1): ${reasons.englishOther}`,
    );
    expect(keys).toEqual([key(1)]);
  });

  test('english-conversion-comments/AC-6: one Dutch base marker covers one translation only, a second English marker is new', () => {
    const head = [`// CHANGED (xn/AC-1): ${reasons.english}`, `// CHANGED (xn/AC-1): ${reasons.englishOther}`];
    const keys = acTekstViolations({
      basis: boom({ [SPEC]: specText, [TEST]: markerFile(`// GEWIJZIGD (xn/AC-1): ${reasons.dutch}`) }),
      nu: boom({ [SPEC]: specText, [TEST]: markerFile(head.join('\n')) }),
      hernoemd: {},
    }).map((violation) => violation.key);
    expect(keys).toEqual([key(1)]);
  });

  test.each([
    ['after', false],
    ['before', true],
  ])(
    'english-conversion-comments/AC-6: the Dutch base marker kept and an English one added %s it is a new marker',
    (_order, englishFirst) => {
      const dutchLine = `// GEWIJZIGD (xn/AC-1): ${reasons.dutch}`;
      const englishLine = `// CHANGED (xn/AC-1): ${reasons.english}`;
      const head = englishFirst ? [englishLine, dutchLine] : [dutchLine, englishLine];
      const keys = acTekstViolations({
        basis: boom({ [SPEC]: specText, [TEST]: markerFile(dutchLine) }),
        nu: boom({ [SPEC]: specText, [TEST]: markerFile(head.join('\n')) }),
        hernoemd: {},
      }).map((violation) => violation.key);
      expect(keys).toEqual([key(1)]);
    },
  );

  test('english-conversion-comments/AC-6: an English reason turned Dutch is a new marker', () => {
    const keys = translatedKeys(`// CHANGED (xn/AC-1): ${reasons.english}`, `// GEWIJZIGD (xn/AC-1): ${reasons.dutch}`);
    expect(keys).toEqual([key(1)]);
  });
});

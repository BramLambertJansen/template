import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { acItem, acTekstViolations, VRIJSTELLING } from '../../scripts/kit/ac-tekst.mjs';
import { isDutch, isEnglish, readParserKeywords } from '../../scripts/kit/language-detector.mjs';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';

// Lesson #940, check-docs rule 20: a new GEWIJZIGD line for an AC in a test file, while the list item of that AC in the
// spec equals the one on the base (origin/main), is a violation. The trees are in memory; the link to the merge base is
// in `docsKrimp` (scripts/kit/check-docs.mjs) and is the same as for rule 6.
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
    '  with a continuation line.',
    '- **xn/AC-2** — Something else.',
    '',
  ].join('\n');

const testTekst = (...regels: string[]) => [...regels, "test('xn/AC-1: does something', () => {});", ''].join('\n');

const basis = boom({ [SPEC]: spec('Only create.'), [TEST]: testTekst() });
const sleutels = (nu: Boom, hernoemd: Record<string, string> = {}) =>
  acTekstViolations({ basis, nu, hernoemd }).map((violation) => violation.key);

describe('check-docs rule 20: AC text after a test change (lesson #940)', () => {
  test('a new GEWIJZIGD line for an AC with unchanged AC text is a violation', () => {
    const nu = boom({ [SPEC]: spec('Only create.'), [TEST]: testTekst('// GEWIJZIGD (xn/AC-1): also update.') });
    expect(sleutels(nu)).toEqual(['docs:ac-tekst:x:AC-1']);
  });

  test('updated AC text in the same change: green', () => {
    const nu = boom({
      [SPEC]: spec('Create and update.'),
      [TEST]: testTekst('// GEWIJZIGD (xn/AC-1): also update.'),
    });
    expect(sleutels(nu)).toEqual([]);
  });

  test(`"${VRIJSTELLING}" in the comment, also on a continuation line: green`, () => {
    const opRegel = testTekst(`// GEWIJZIGD (xn/AC-1): only the test name; ${VRIJSTELLING}.`);
    const opVervolg = testTekst('// GEWIJZIGD (xn/AC-1): only the test name', `// ${VRIJSTELLING}.`);
    expect(sleutels(boom({ [SPEC]: spec('Only create.'), [TEST]: opRegel }))).toEqual([]);
    expect(sleutels(boom({ [SPEC]: spec('Only create.'), [TEST]: opVervolg }))).toEqual([]);
  });

  test('a GEWIJZIGD line that was already on the base, also in a moved test file: green', () => {
    const regel = '// GEWIJZIGD (xn/AC-1): also update.';
    const oud = boom({ [SPEC]: spec('Only create.'), [TEST]: testTekst(regel) });
    const nu = boom({ [SPEC]: spec('Only create.'), 'test/y.test.ts': testTekst(regel) });
    expect(acTekstViolations({ basis: oud, nu, hernoemd: {} })).toEqual([]);
  });

  test('a GEWIJZIGD line without a prefixed AC id, or for an unknown spec: green', () => {
    const zonderId = testTekst('// GEWIJZIGD (spec x, PR-3): AC-1 got a test name.');
    const onbekend = testTekst('// GEWIJZIGD (ander/AC-1): something.');
    expect(sleutels(boom({ [SPEC]: spec('Only create.'), [TEST]: zonderId }))).toEqual([]);
    expect(sleutels(boom({ [SPEC]: spec('Only create.'), [TEST]: onbekend }))).toEqual([]);
  });

  test('a spec or AC that did not exist on the base: green', () => {
    const regel = testTekst('// GEWIJZIGD (xn/AC-1): also update.');
    const nieuweSpec = acTekstViolations({
      basis: boom({ [TEST]: testTekst() }),
      nu: boom({ [SPEC]: spec('Only create.'), [TEST]: regel }),
      hernoemd: {},
    });
    expect(nieuweSpec).toEqual([]);
  });

  test('an AC that was not yet built on the base (the build PR names it as the reason): green', () => {
    const ongebouwd = boom({ [SPEC]: spec('Only create.'), [TEST]: "test('something', () => {});\n" });
    const nu = boom({
      [SPEC]: spec('Only create.'),
      [TEST]: testTekst('// GEWIJZIGD (xn/AC-1): now as the spec says.'),
    });
    expect(acTekstViolations({ basis: ongebouwd, nu, hernoemd: {} })).toEqual([]);
  });

  test('CRLF line endings and a pgTAP comment with the exemption on the continuation line', () => {
    const crlf = testTekst('// GEWIJZIGD (xn/AC-1): also update.').replaceAll('\n', '\r\n');
    expect(sleutels(boom({ [SPEC]: spec('Only create.'), [TEST]: crlf }))).toEqual(['docs:ac-tekst:x:AC-1']);
    const pgtap = testTekst('-- GEWIJZIGD (xn/AC-1): only the setup', `-- ${VRIJSTELLING}.`);
    expect(sleutels(boom({ [SPEC]: spec('Only create.'), [TEST]: pgtap }))).toEqual([]);
  });

  test('the line names the spec name while the list item is under the namespace: still a violation', () => {
    const nu = boom({ [SPEC]: spec('Only create.'), [TEST]: testTekst('// GEWIJZIGD (x/AC-1): also update.') });
    expect(sleutels(nu)).toEqual(['docs:ac-tekst:x:AC-1']);
  });

  test('a renamed spec compares with its old path; the key carries the new name', () => {
    const nieuw = 'docs/template/specs/y.md';
    const nu = boom({ [nieuw]: spec('Only create.'), [TEST]: testTekst('// GEWIJZIGD (xn/AC-1): also update.') });
    expect(sleutels(nu, { [nieuw]: SPEC })).toEqual(['docs:ac-tekst:y:AC-1']);
  });

  test('acItem takes the indented continuation lines along and stops at the next list item', () => {
    expect(acItem(spec('Only create.'), 'xn/AC-1')).toBe('- **xn/AC-1** — Only create.\n  with a continuation line.');
    expect(acItem(spec('Only create.'), 'xn/AC-9')).toBeNull();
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

  test('english-conversion-comments/AC-6: the Dutch marker word with a Dutch reason rewritten as CHANGED with an English reason is no new marker', () => {
    const keys = translatedKeys(`// GEWIJZIGD (xn/AC-1): ${reasons.dutch}`, `// CHANGED (xn/AC-1): ${reasons.english}`);
    expect(keys).toEqual([]);
  });

  test('english-conversion-comments/AC-6: the Dutch marker word kept with the English reason is no new marker', () => {
    const keys = translatedKeys(
      `// GEWIJZIGD (xn/AC-1): ${reasons.dutch}`,
      `// GEWIJZIGD (xn/AC-1): ${reasons.english}`,
    );
    expect(keys).toEqual([]);
  });

  test('a translated reason permits new prose beside the same id but preserves a mid-line prefix', () => {
    const base = `// Note. CHANGED (xn/AC-1, owner): ${reasons.dutch}`;
    const head = `CHANGED (xn/AC-1, owner decision): ${reasons.english}`;
    expect(translatedKeys(base, `// Note. ${head}`)).toEqual([]);
    expect(translatedKeys(base, `// Revised note. ${head}`)).toEqual([key(1)]);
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

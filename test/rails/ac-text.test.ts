import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { acItem, acTextViolations, DUTCH_EXEMPTION } from '../../scripts/kit/ac-text.mjs';
import { isDutch, isEnglish, readParserKeywords } from '../../scripts/kit/language-detector.mjs';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';

// Lesson #940, check-docs rule 20: a new GEWIJZIGD line for an AC in a test file, while the list item of that AC in the
// spec equals the one on the base (origin/main), is a violation. The trees are in memory; the link to the merge base is
// in `docsShrink` (scripts/kit/check-docs.mjs) and is the same as for rule 6.
type Boom = { files: string[]; read: (path: string) => string | null };

const boom = (files: Record<string, string>): Boom => ({
  files: Object.keys(files),
  read: (path) => files[path] ?? null,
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

const testText = (...lines: string[]) => [...lines, "test('xn/AC-1: does something', () => {});", ''].join('\n');

const base = boom({ [SPEC]: spec('Only create.'), [TEST]: testText() });
const keys = (now: Boom, renamed: Record<string, string> = {}) =>
  acTextViolations({ base, now, renamed }).map((violation) => violation.key);

describe('check-docs rule 20: AC text after a test change (lesson #940)', () => {
  test('a new GEWIJZIGD line for an AC with unchanged AC text is a violation', () => {
    const now = boom({ [SPEC]: spec('Only create.'), [TEST]: testText('// GEWIJZIGD (xn/AC-1): also update.') });
    expect(keys(now)).toEqual(['docs:ac-tekst:x:AC-1']);
  });

  test('updated AC text in the same change: green', () => {
    const now = boom({
      [SPEC]: spec('Create and update.'),
      [TEST]: testText('// GEWIJZIGD (xn/AC-1): also update.'),
    });
    expect(keys(now)).toEqual([]);
  });

  test(`"${DUTCH_EXEMPTION}" in the comment, also on a continuation line: green`, () => {
    const onLine = testText(`// GEWIJZIGD (xn/AC-1): only the test name; ${DUTCH_EXEMPTION}.`);
    const onContinuation = testText('// GEWIJZIGD (xn/AC-1): only the test name', `// ${DUTCH_EXEMPTION}.`);
    expect(keys(boom({ [SPEC]: spec('Only create.'), [TEST]: onLine }))).toEqual([]);
    expect(keys(boom({ [SPEC]: spec('Only create.'), [TEST]: onContinuation }))).toEqual([]);
  });

  test('a GEWIJZIGD line that was already on the base, also in a moved test file: green', () => {
    const line = '// GEWIJZIGD (xn/AC-1): also update.';
    const old = boom({ [SPEC]: spec('Only create.'), [TEST]: testText(line) });
    const now = boom({ [SPEC]: spec('Only create.'), 'test/y.test.ts': testText(line) });
    expect(acTextViolations({ base: old, now, renamed: {} })).toEqual([]);
  });

  test('a GEWIJZIGD line without a prefixed AC id, or for an unknown spec: green', () => {
    const withoutId = testText('// GEWIJZIGD (spec x, PR-3): AC-1 got a test name.');
    const unknown = testText('// GEWIJZIGD (ander/AC-1): something.');
    expect(keys(boom({ [SPEC]: spec('Only create.'), [TEST]: withoutId }))).toEqual([]);
    expect(keys(boom({ [SPEC]: spec('Only create.'), [TEST]: unknown }))).toEqual([]);
  });

  test('a spec or AC that did not exist on the base: green', () => {
    const line = testText('// GEWIJZIGD (xn/AC-1): also update.');
    const newSpec = acTextViolations({
      base: boom({ [TEST]: testText() }),
      now: boom({ [SPEC]: spec('Only create.'), [TEST]: line }),
      renamed: {},
    });
    expect(newSpec).toEqual([]);
  });

  test('an AC that was not yet built on the base (the build PR names it as the reason): green', () => {
    const unbuilt = boom({ [SPEC]: spec('Only create.'), [TEST]: "test('something', () => {});\n" });
    const now = boom({
      [SPEC]: spec('Only create.'),
      [TEST]: testText('// GEWIJZIGD (xn/AC-1): now as the spec says.'),
    });
    expect(acTextViolations({ base: unbuilt, now, renamed: {} })).toEqual([]);
  });

  test('CRLF line endings and a pgTAP comment with the exemption on the continuation line', () => {
    const crlf = testText('// GEWIJZIGD (xn/AC-1): also update.').replaceAll('\n', '\r\n');
    expect(keys(boom({ [SPEC]: spec('Only create.'), [TEST]: crlf }))).toEqual(['docs:ac-tekst:x:AC-1']);
    const pgtap = testText('-- GEWIJZIGD (xn/AC-1): only the setup', `-- ${DUTCH_EXEMPTION}.`);
    expect(keys(boom({ [SPEC]: spec('Only create.'), [TEST]: pgtap }))).toEqual([]);
  });

  test('the line names the spec name while the list item is under the namespace: still a violation', () => {
    const now = boom({ [SPEC]: spec('Only create.'), [TEST]: testText('// GEWIJZIGD (x/AC-1): also update.') });
    expect(keys(now)).toEqual(['docs:ac-tekst:x:AC-1']);
  });

  test('a renamed spec compares with its old path; the key carries the new name', () => {
    const fresh = 'docs/template/specs/y.md';
    const now = boom({ [fresh]: spec('Only create.'), [TEST]: testText('// GEWIJZIGD (xn/AC-1): also update.') });
    expect(keys(now, { [fresh]: SPEC })).toEqual(['docs:ac-tekst:y:AC-1']);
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
const specText = base.read(SPEC) ?? '';
const key = (n: number) => `docs:ac-tekst:x:AC-${String(n)}`;
/** A test file that builds AC-1 and AC-2, with the given marker line on top. */
const markerFile = (line: string) =>
  [line, "test('xn/AC-1: does something', () => {});", "test('xn/AC-2: does more', () => {});", ''].join('\n');
const translatedKeys = (baseLine: string, headLine: string) =>
  acTextViolations({
    base: boom({ [SPEC]: specText, [TEST]: markerFile(baseLine) }),
    now: boom({ [SPEC]: specText, [TEST]: markerFile(headLine) }),
    renamed: {},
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
    const keys = acTextViolations({
      base: boom({ [SPEC]: specText, [TEST]: markerFile(`// GEWIJZIGD (xn/AC-1): ${reasons.dutch}`) }),
      now: boom({ [SPEC]: specText, [TEST]: markerFile(head.join('\n')) }),
      renamed: {},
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
      const keys = acTextViolations({
        base: boom({ [SPEC]: specText, [TEST]: markerFile(dutchLine) }),
        now: boom({ [SPEC]: specText, [TEST]: markerFile(head.join('\n')) }),
        renamed: {},
      }).map((violation) => violation.key);
      expect(keys).toEqual([key(1)]);
    },
  );

  test('english-conversion-comments/AC-6: an English reason turned Dutch is a new marker', () => {
    const keys = translatedKeys(`// CHANGED (xn/AC-1): ${reasons.english}`, `// GEWIJZIGD (xn/AC-1): ${reasons.dutch}`);
    expect(keys).toEqual([key(1)]);
  });
});

describe('english-conversion-contract/AC-15: a translated CHANGED reason is a changed comment', () => {
  test.each([
    ['//', '// Note: '],
    ['--', '-- Note: '],
  ])('english-conversion-contract/AC-15: a %s marker whose Dutch reason becomes English is judged', (mark) => {
    // Literals of its own: the translation cases above and their fixture go with this spec.
    const tree = (reason: string) =>
      boom({
        [SPEC]: spec('Only create.'),
        [TEST]: testText(`${mark} CHANGED (xn/AC-1): ${reason}`),
      });
    const found = acTextViolations({
      base: tree('de toets volgt nu de nieuwe regel.'),
      now: tree('the test now follows the new rule.'),
      renamed: {},
    }).map((violation) => violation.key);
    expect(found, `translated reason of ${mark} CHANGED (xn/AC-1) passes`).toEqual([
      expect.stringMatching(/^docs:ac-te(?:kst|xt):x:AC-1$/),
    ]);
  });
});

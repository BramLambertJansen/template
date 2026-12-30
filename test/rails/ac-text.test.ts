import { describe, expect, test } from 'vitest';
import { acItem, acTextViolations, EXEMPTION } from '../../scripts/kit/ac-text.mjs';

// Lesson #940, check-docs rule 20: a new CHANGED line for an AC in a test file, while the list item of that AC in the
// spec equals the one on the base (origin/main), is a violation. The trees are in memory; the link to the merge base is
// in `docsShrink` (scripts/kit/check-docs.mjs) and is the same as for rule 6.
type Tree = { files: string[]; read: (path: string) => string | null };

const makeTree = (files: Record<string, string>): Tree => ({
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

const base = makeTree({ [SPEC]: spec('Only create.'), [TEST]: testText() });
const keys = (now: Tree, renamed: Record<string, string> = {}) =>
  acTextViolations({ base, now, renamed }).map((violation) => violation.key);

describe('check-docs rule 20: AC text after a test change (lesson #940)', () => {
  test('a new CHANGED line for an AC with unchanged AC text is a violation', () => {
    const now = makeTree({ [SPEC]: spec('Only create.'), [TEST]: testText('// CHANGED (xn/AC-1): also update.') });
    expect(keys(now)).toEqual(['docs:ac-text:x:AC-1']);
  });

  test('updated AC text in the same change: green', () => {
    const now = makeTree({
      [SPEC]: spec('Create and update.'),
      [TEST]: testText('// CHANGED (xn/AC-1): also update.'),
    });
    expect(keys(now)).toEqual([]);
  });

  test(`"${EXEMPTION}" in the comment, also on a continuation line: green`, () => {
    const onLine = testText(`// CHANGED (xn/AC-1): only the test name; ${EXEMPTION}.`);
    const onContinuation = testText('// CHANGED (xn/AC-1): only the test name', `// ${EXEMPTION}.`);
    expect(keys(makeTree({ [SPEC]: spec('Only create.'), [TEST]: onLine }))).toEqual([]);
    expect(keys(makeTree({ [SPEC]: spec('Only create.'), [TEST]: onContinuation }))).toEqual([]);
  });

  test('a CHANGED line that was already on the base, also in a moved test file: green', () => {
    const line = '// CHANGED (xn/AC-1): also update.';
    const old = makeTree({ [SPEC]: spec('Only create.'), [TEST]: testText(line) });
    const now = makeTree({ [SPEC]: spec('Only create.'), 'test/y.test.ts': testText(line) });
    expect(acTextViolations({ base: old, now, renamed: {} })).toEqual([]);
  });

  test('a CHANGED line without a prefixed AC id, or for an unknown spec: green', () => {
    const withoutId = testText('// CHANGED (spec x, PR-3): AC-1 got a test name.');
    const unknown = testText('// CHANGED (ander/AC-1): something.');
    expect(keys(makeTree({ [SPEC]: spec('Only create.'), [TEST]: withoutId }))).toEqual([]);
    expect(keys(makeTree({ [SPEC]: spec('Only create.'), [TEST]: unknown }))).toEqual([]);
  });

  test('a spec or AC that did not exist on the base: green', () => {
    const line = testText('// CHANGED (xn/AC-1): also update.');
    const newSpec = acTextViolations({
      base: makeTree({ [TEST]: testText() }),
      now: makeTree({ [SPEC]: spec('Only create.'), [TEST]: line }),
      renamed: {},
    });
    expect(newSpec).toEqual([]);
  });

  test('an AC that was not yet built on the base (the build PR names it as the reason): green', () => {
    const unbuilt = makeTree({ [SPEC]: spec('Only create.'), [TEST]: "test('something', () => {});\n" });
    const now = makeTree({
      [SPEC]: spec('Only create.'),
      [TEST]: testText('// CHANGED (xn/AC-1): now as the spec says.'),
    });
    expect(acTextViolations({ base: unbuilt, now, renamed: {} })).toEqual([]);
  });

  test('CRLF line endings and a pgTAP comment with the exemption on the continuation line', () => {
    const crlf = testText('// CHANGED (xn/AC-1): also update.').replaceAll('\n', '\r\n');
    expect(keys(makeTree({ [SPEC]: spec('Only create.'), [TEST]: crlf }))).toEqual(['docs:ac-text:x:AC-1']);
    const pgtap = testText('-- CHANGED (xn/AC-1): only the setup', `-- ${EXEMPTION}.`);
    expect(keys(makeTree({ [SPEC]: spec('Only create.'), [TEST]: pgtap }))).toEqual([]);
  });

  test('the line names the spec name while the list item is under the namespace: still a violation', () => {
    const now = makeTree({ [SPEC]: spec('Only create.'), [TEST]: testText('// CHANGED (x/AC-1): also update.') });
    expect(keys(now)).toEqual(['docs:ac-text:x:AC-1']);
  });

  test('a renamed spec compares with its old path; the key carries the new name', () => {
    const fresh = 'docs/template/specs/y.md';
    const now = makeTree({ [fresh]: spec('Only create.'), [TEST]: testText('// CHANGED (xn/AC-1): also update.') });
    expect(keys(now, { [fresh]: SPEC })).toEqual(['docs:ac-text:y:AC-1']);
  });

  test('acItem takes the indented continuation lines along and stops at the next list item', () => {
    expect(acItem(spec('Only create.'), 'xn/AC-1')).toBe('- **xn/AC-1** — Only create.\n  with a continuation line.');
    expect(acItem(spec('Only create.'), 'xn/AC-9')).toBeNull();
  });
});

describe('english-conversion-contract/AC-15: a translated CHANGED reason is a changed comment', () => {
  test.each([
    ['//', '// Note: '],
    ['--', '-- Note: '],
  ])('english-conversion-contract/AC-15: a %s marker whose Dutch reason becomes English is judged', (mark) => {
    const tree = (reason: string) =>
      makeTree({
        [SPEC]: spec('Only create.'),
        [TEST]: testText(`${mark} CHANGED (xn/AC-1): ${reason}`),
      });
    const found = acTextViolations({
      base: tree('de toets volgt nu de nieuwe regel.'),
      now: tree('the test now follows the new rule.'),
      renamed: {},
    }).map((violation) => violation.key);
    expect(found, `translated reason of ${mark} CHANGED (xn/AC-1) passes`).toEqual([
      expect.stringMatching(/^docs:ac-text:x:AC-1$/),
    ]);
  });
});

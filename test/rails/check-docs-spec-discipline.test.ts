import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test } from 'vitest';
import { docsViolations } from '../../scripts/kit/check-docs.mjs';

// Spec discipline: an open question may not be in an approved or built spec (`:open-vraag`),
// and a prescribed shape path must exist as long as the spec is not fully built (`:vorm`, ADR 0104).
const SPEC = 'docs/specs/demo.md';
const OPEN = '- **OV-1 ⚠ open** — Which limit? A; B.';
const DECIDED = '- **OV-2 ✅ decided** — Limit is 10.';

function spec(options: {
  status: string;
  open?: string[];
  form?: string[];
  edgeCase?: string;
  reuse?: boolean;
  openHeading?: string;
  acceptance?: string;
  after?: string[];
}): string {
  const heading = options.openHeading ?? '## Open vragen';
  const open = options.open === undefined ? [] : [heading, '', ...options.open, ''];
  const form = options.form === undefined ? [] : ['## Kopieer de vorm van', '', ...options.form, ''];
  const reuse = options.reuse === false ? [] : ['## Hergebruik en UX', '', 'Existing kit components.', ''];
  const edgeCase = options.edgeCase === undefined ? [] : ['## Randgevallen', '', options.edgeCase, ''];
  return [
    '---',
    `status: ${options.status}`,
    'namespace: demo',
    '---',
    '',
    '# Demo',
    '',
    ...reuse,
    ...edgeCase,
    ...open,
    '## Acceptatiecriteria',
    '',
    options.acceptance ?? 'Text.',
    '',
    ...form,
    ...(options.after ?? []),
  ].join('\n');
}

function repo(files: Record<string, string>): string {
  const root = mkdtempSync(path.join(tmpdir(), 'check-docs-spec-discipline-'));
  const all = { 'package.json': JSON.stringify({ scripts: {} }), 'src/api/routes/users.ts': '', ...files };
  for (const [file, content] of Object.entries(all)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), content);
  }
  execFileSync('git', ['init', '-q'], { cwd: root });
  execFileSync('git', ['add', '-A'], { cwd: root });
  return root;
}

async function keys(files: Record<string, string>, suffix: string): Promise<string[]> {
  const violations = await docsViolations(repo(files));
  return violations.map((violation) => violation.key).filter((key) => key.endsWith(suffix));
}

const openQuestion = (files: Record<string, string>) => keys(files, ':open-vraag');
const form = (files: Record<string, string>) => keys(files, ':vorm');

test.each(['goedgekeurd', 'gebouwd'])('open question with status %s: violation', async (status) => {
  expect(await openQuestion({ [SPEC]: spec({ status, open: [OPEN] }) })).toStrictEqual([`docs:${SPEC}:open-vraag`]);
});

test('several open questions give at most one violation', async () => {
  const open = [OPEN, '- **OV-3 ⚠ open** — Another question; X; Y.'];
  expect(await openQuestion({ [SPEC]: spec({ status: 'goedgekeurd', open }) })).toStrictEqual([
    `docs:${SPEC}:open-vraag`,
  ]);
});

test.each(['voorstel', 'vervallen'])('open question with status %s: no violation', async (status) => {
  expect(await openQuestion({ [SPEC]: spec({ status, open: [OPEN] }) })).toStrictEqual([]);
});

test('a decided question with goedgekeurd: no violation', async () => {
  expect(await openQuestion({ [SPEC]: spec({ status: 'goedgekeurd', open: [DECIDED] }) })).toStrictEqual([]);
});

test('open question beside a decided question with goedgekeurd: violation', async () => {
  expect(await openQuestion({ [SPEC]: spec({ status: 'goedgekeurd', open: [DECIDED, OPEN] }) })).toStrictEqual([
    `docs:${SPEC}:open-vraag`,
  ]);
});

test('"⚠ open" outside the section Open vragen: no violation', async () => {
  const edgeCase = '- On an empty field ⚠ open: what do we show?';
  expect(await openQuestion({ [SPEC]: spec({ status: 'goedgekeurd', edgeCase, open: [DECIDED] }) })).toStrictEqual([]);
});

test('a spec without a section Open vragen: no violation', async () => {
  expect(await openQuestion({ [SPEC]: spec({ status: 'goedgekeurd' }) })).toStrictEqual([]);
});

test('a template file with an underscore is not checked for open questions', async () => {
  expect(await openQuestion({ 'docs/specs/_demo.md': spec({ status: 'goedgekeurd', open: [OPEN] }) })).toStrictEqual(
    [],
  );
});

test.each(['voorstel', 'goedgekeurd'])('a missing shape path with status %s: violation', async (status) => {
  const text = spec({ status, form: ['- `src/api/routes/bestaat-niet.ts` — golden path.'] });
  expect(await form({ [SPEC]: text })).toStrictEqual([`docs:${SPEC}:vorm`]);
});

test('several missing shape paths give at most one violation', async () => {
  const text = spec({ status: 'goedgekeurd', form: ['- `src/a/weg.ts`', '- `src/b/ook-weg.ts`'] });
  expect(await form({ [SPEC]: text })).toStrictEqual([`docs:${SPEC}:vorm`]);
});

test('a missing shape path with status vervallen: no violation', async () => {
  const text = spec({ status: 'vervallen', form: ['- `src/api/routes/bestaat-niet.ts`'] });
  expect(await form({ [SPEC]: text })).toStrictEqual([]);
});

// ADR 0104: `:vorm` applies until the spec is fully built (every live own AC named by a test file).
const FORM_GONE = ['- `src/api/routes/bestaat-niet.ts`'];
const oneAc = '- **demo/AC-1** — Given something, then this.';
const twoAcs = `${oneAc}\n- **demo/AC-2** — Given something else, then that.`;

test('a missing shape path in an approved spec whose every AC is built: no violation', async () => {
  const text = spec({ status: 'goedgekeurd', form: FORM_GONE, acceptance: twoAcs });
  const tests = "test('demo/AC-1: a', () => {});\ntest('demo/AC-2: b', () => {});\n";
  expect(await form({ [SPEC]: text, 'test/demo.test.ts': tests })).toStrictEqual([]);
});

test('an old status: gebouwd reads as goedgekeurd: fully built no violation, without a test one', async () => {
  const text = spec({ status: 'gebouwd', form: FORM_GONE, acceptance: oneAc });
  expect(await form({ [SPEC]: text, 'test/demo.test.ts': "test('demo/AC-1: a', () => {});\n" })).toStrictEqual([]);
  expect(await form({ [SPEC]: text })).toStrictEqual([`docs:${SPEC}:vorm`]);
});

test('a missing shape path in a partly built spec (1 of 2 AC): violation', async () => {
  const text = spec({ status: 'goedgekeurd', form: FORM_GONE, acceptance: twoAcs });
  expect(await form({ [SPEC]: text, 'test/demo.test.ts': "test('demo/AC-1: a', () => {});\n" })).toStrictEqual([
    `docs:${SPEC}:vorm`,
  ]);
});

test('an existing shape path: no violation', async () => {
  const text = spec({ status: 'goedgekeurd', form: ['- `src/api/routes/users.ts` — golden path.'] });
  expect(await form({ [SPEC]: text })).toStrictEqual([]);
});

test('a spec without a section Kopieer de vorm van: no violation', async () => {
  expect(await form({ [SPEC]: spec({ status: 'goedgekeurd' }) })).toStrictEqual([]);
});

test('a backtick token that is no path is ignored', async () => {
  const text = spec({ status: 'goedgekeurd', form: ['- Use `defineRoute` and `src/api/routes/users.ts`.'] });
  expect(await form({ [SPEC]: text })).toStrictEqual([]);
});

test('a missing path beside an existing path: violation', async () => {
  const text = spec({ status: 'goedgekeurd', form: ['- `src/api/routes/users.ts` and `src/api/routes/weg.ts`'] });
  expect(await form({ [SPEC]: text })).toStrictEqual([`docs:${SPEC}:vorm`]);
});

test('both violations occur beside the existing reuse check', async () => {
  const text = spec({
    status: 'goedgekeurd',
    reuse: false,
    open: [OPEN],
    form: ['- `src/api/routes/weg.ts`'],
  });
  const violations = (await docsViolations(repo({ [SPEC]: text }))).map((violation) => violation.key);
  expect(violations).toContain(`docs:${SPEC}:open-vraag`);
  expect(violations).toContain(`docs:${SPEC}:vorm`);
});

test('"⚠ open" in a section after Open vragen: no violation', async () => {
  const text = spec({
    status: 'goedgekeurd',
    open: [DECIDED],
    acceptance: '- On an empty field ⚠ open: what do we show?',
  });
  expect(await openQuestion({ [SPEC]: text })).toStrictEqual([]);
});

test('a missing path in a section after Kopieer de vorm van: no violation', async () => {
  const after = ['## Examples', '', '- `src/api/routes/weg.ts`', ''];
  const text = spec({ status: 'voorstel', form: ['- `src/api/routes/users.ts`'], after });
  expect(await form({ [SPEC]: text })).toStrictEqual([]);
});

test('an open question under a ### subheading in Open vragen: violation', async () => {
  const open = ['### Limits', '', OPEN];
  expect(await openQuestion({ [SPEC]: spec({ status: 'goedgekeurd', open }) })).toStrictEqual([
    `docs:${SPEC}:open-vraag`,
  ]);
});

test('the heading "Open vragen voor de eigenaar" counts as the section Open vragen', async () => {
  const text = spec({ status: 'goedgekeurd', openHeading: '## Open vragen voor de eigenaar', open: [OPEN] });
  expect(await openQuestion({ [SPEC]: text })).toStrictEqual([`docs:${SPEC}:open-vraag`]);
});

// Changed (PR fix/werkstraat-review-klein): the whole section counts, also a line without a bullet.
test('a line with ⚠ open without a bullet also counts as an open question', async () => {
  const explanation = 'A question without a recommendation gets ⚠ open and blocks approval.';
  expect(
    await openQuestion({ [SPEC]: spec({ status: 'goedgekeurd', open: [explanation, '', DECIDED] }) }),
  ).toStrictEqual([`docs:${SPEC}:open-vraag`]);
});

test('a list item with ⚠ open beside an explanation line: violation', async () => {
  const explanation = 'A question without a recommendation gets ⚠ open and blocks approval.';
  const open = [explanation, '', DECIDED, '- **OV-2 ⚠ open** — Which text? A; B.'];
  expect(await openQuestion({ [SPEC]: spec({ status: 'goedgekeurd', open }) })).toStrictEqual([
    `docs:${SPEC}:open-vraag`,
  ]);
});

test('a shape path with a line number to a missing file: violation', async () => {
  const text = spec({ status: 'voorstel', form: ['- `src/api/routes/nietbestaand.ts:40` — golden path.'] });
  expect(await form({ [SPEC]: text })).toStrictEqual([`docs:${SPEC}:vorm`]);
});

test('a shape path with a line range to an existing file: no violation', async () => {
  const text = spec({ status: 'voorstel', form: ['- `src/api/routes/users.ts:12-20` — golden path.'] });
  expect(await form({ [SPEC]: text })).toStrictEqual([]);
});

test.each([
  ['with U+FE0F', '- **OV-1 ⚠️ open** — Which limit? A; B.'],
  ['in capitals', '- **OV-1 ⚠ Open** — Which limit? A; B.'],
  ['without a bullet', '**OV-1 ⚠ open** — Which limit? A; B.'],
])('open question %s with goedgekeurd: violation', async (_name, line) => {
  expect(await openQuestion({ [SPEC]: spec({ status: 'goedgekeurd', open: [line] }) })).toStrictEqual([
    `docs:${SPEC}:open-vraag`,
  ]);
});

test('open question with U+FE0F with voorstel: no violation (same scope)', async () => {
  const open = ['- **OV-1 ⚠️ Open** — Which limit? A; B.'];
  expect(await openQuestion({ [SPEC]: spec({ status: 'voorstel', open }) })).toStrictEqual([]);
});

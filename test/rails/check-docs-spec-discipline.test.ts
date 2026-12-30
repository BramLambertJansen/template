import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test } from 'vitest';
import { docsViolations } from '../../scripts/kit/check-docs.mjs';

// Spec discipline: an open question may not be in an approved or built spec (`:open-question`),
// and a prescribed shape path must exist as long as the spec is not fully built (`:form`, ADR 0104).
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
  const heading = options.openHeading ?? '## Open questions';
  const open = options.open === undefined ? [] : [heading, '', ...options.open, ''];
  const form = options.form === undefined ? [] : ['## Copy the shape of', '', ...options.form, ''];
  const reuse = options.reuse === false ? [] : ['## Reuse and UX', '', 'Existing kit components.', ''];
  const edgeCase = options.edgeCase === undefined ? [] : ['## Edge cases', '', options.edgeCase, ''];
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
    '## Acceptance criteria',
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

const openQuestion = (files: Record<string, string>) => keys(files, ':open-question');
const form = (files: Record<string, string>) => keys(files, ':form');

test('open question with status approved: violation', async () => {
  expect(await openQuestion({ [SPEC]: spec({ status: 'approved', open: [OPEN] }) })).toStrictEqual([
    `docs:${SPEC}:open-question`,
  ]);
});

test('several open questions give at most one violation', async () => {
  const open = [OPEN, '- **OV-3 ⚠ open** — Another question; X; Y.'];
  expect(await openQuestion({ [SPEC]: spec({ status: 'approved', open }) })).toStrictEqual([
    `docs:${SPEC}:open-question`,
  ]);
});

test.each(['proposed', 'withdrawn'])('open question with status %s: no violation', async (status) => {
  expect(await openQuestion({ [SPEC]: spec({ status, open: [OPEN] }) })).toStrictEqual([]);
});

test('a decided question with goedgekeurd: no violation', async () => {
  expect(await openQuestion({ [SPEC]: spec({ status: 'approved', open: [DECIDED] }) })).toStrictEqual([]);
});

test('open question beside a decided question with goedgekeurd: violation', async () => {
  expect(await openQuestion({ [SPEC]: spec({ status: 'approved', open: [DECIDED, OPEN] }) })).toStrictEqual([
    `docs:${SPEC}:open-question`,
  ]);
});

test('"⚠ open" outside the section Open questions: no violation', async () => {
  const edgeCase = '- On an empty field ⚠ open: what do we show?';
  expect(await openQuestion({ [SPEC]: spec({ status: 'approved', edgeCase, open: [DECIDED] }) })).toStrictEqual([]);
});

test('a spec without a section Open questions: no violation', async () => {
  expect(await openQuestion({ [SPEC]: spec({ status: 'approved' }) })).toStrictEqual([]);
});

test('a template file with an underscore is not checked for open questions', async () => {
  expect(await openQuestion({ 'docs/specs/_demo.md': spec({ status: 'approved', open: [OPEN] }) })).toStrictEqual([]);
});

test.each(['proposed', 'approved'])('a missing shape path with status %s: violation', async (status) => {
  const text = spec({ status, form: ['- `src/api/routes/bestaat-niet.ts` — golden path.'] });
  expect(await form({ [SPEC]: text })).toStrictEqual([`docs:${SPEC}:form`]);
});

test('several missing shape paths give at most one violation', async () => {
  const text = spec({ status: 'approved', form: ['- `src/a/weg.ts`', '- `src/b/ook-weg.ts`'] });
  expect(await form({ [SPEC]: text })).toStrictEqual([`docs:${SPEC}:form`]);
});

test('a missing shape path with status vervallen: no violation', async () => {
  const text = spec({ status: 'withdrawn', form: ['- `src/api/routes/bestaat-niet.ts`'] });
  expect(await form({ [SPEC]: text })).toStrictEqual([]);
});

// ADR 0104: `:form` applies until the spec is fully built (every live own AC named by a test file).
const FORM_GONE = ['- `src/api/routes/bestaat-niet.ts`'];
const oneAc = '- **demo/AC-1** — Given something, then this.';
const twoAcs = `${oneAc}\n- **demo/AC-2** — Given something else, then that.`;

test('a missing shape path in an approved spec whose every AC is built: no violation', async () => {
  const text = spec({ status: 'approved', form: FORM_GONE, acceptance: twoAcs });
  const tests = "test('demo/AC-1: a', () => {});\ntest('demo/AC-2: b', () => {});\n";
  expect(await form({ [SPEC]: text, 'test/demo.test.ts': tests })).toStrictEqual([]);
});

test('a missing shape path in a partly built spec (1 of 2 AC): violation', async () => {
  const text = spec({ status: 'approved', form: FORM_GONE, acceptance: twoAcs });
  expect(await form({ [SPEC]: text, 'test/demo.test.ts': "test('demo/AC-1: a', () => {});\n" })).toStrictEqual([
    `docs:${SPEC}:form`,
  ]);
});

test('an existing shape path: no violation', async () => {
  const text = spec({ status: 'approved', form: ['- `src/api/routes/users.ts` — golden path.'] });
  expect(await form({ [SPEC]: text })).toStrictEqual([]);
});

test('a spec without a section Copy the shape of: no violation', async () => {
  expect(await form({ [SPEC]: spec({ status: 'approved' }) })).toStrictEqual([]);
});

test('a backtick token that is no path is ignored', async () => {
  const text = spec({ status: 'approved', form: ['- Use `defineRoute` and `src/api/routes/users.ts`.'] });
  expect(await form({ [SPEC]: text })).toStrictEqual([]);
});

test('a missing path beside an existing path: violation', async () => {
  const text = spec({ status: 'approved', form: ['- `src/api/routes/users.ts` and `src/api/routes/weg.ts`'] });
  expect(await form({ [SPEC]: text })).toStrictEqual([`docs:${SPEC}:form`]);
});

test('both violations occur beside the existing reuse check', async () => {
  const text = spec({
    status: 'approved',
    reuse: false,
    open: [OPEN],
    form: ['- `src/api/routes/weg.ts`'],
  });
  const violations = (await docsViolations(repo({ [SPEC]: text }))).map((violation) => violation.key);
  expect(violations).toContain(`docs:${SPEC}:open-question`);
  expect(violations).toContain(`docs:${SPEC}:form`);
});

test('"⚠ open" in a section after Open questions: no violation', async () => {
  const text = spec({
    status: 'approved',
    open: [DECIDED],
    acceptance: '- On an empty field ⚠ open: what do we show?',
  });
  expect(await openQuestion({ [SPEC]: text })).toStrictEqual([]);
});

test('a missing path in a section after Copy the shape of: no violation', async () => {
  const after = ['## Examples', '', '- `src/api/routes/weg.ts`', ''];
  const text = spec({ status: 'proposed', form: ['- `src/api/routes/users.ts`'], after });
  expect(await form({ [SPEC]: text })).toStrictEqual([]);
});

test('an open question under a ### subheading in Open questions: violation', async () => {
  const open = ['### Limits', '', OPEN];
  expect(await openQuestion({ [SPEC]: spec({ status: 'approved', open }) })).toStrictEqual([
    `docs:${SPEC}:open-question`,
  ]);
});

test('the heading "Open questions voor de owner" counts as the section Open questions', async () => {
  const text = spec({ status: 'approved', openHeading: '## Open questions voor de owner', open: [OPEN] });
  expect(await openQuestion({ [SPEC]: text })).toStrictEqual([`docs:${SPEC}:open-question`]);
});

// Changed (PR fix/werkstraat-review-klein): the whole section counts, also a line without a bullet.
test('a line with ⚠ open without a bullet also counts as an open question', async () => {
  const explanation = 'A question without a recommendation gets ⚠ open and blocks approval.';
  expect(await openQuestion({ [SPEC]: spec({ status: 'approved', open: [explanation, '', DECIDED] }) })).toStrictEqual([
    `docs:${SPEC}:open-question`,
  ]);
});

test('a list item with ⚠ open beside an explanation line: violation', async () => {
  const explanation = 'A question without a recommendation gets ⚠ open and blocks approval.';
  const open = [explanation, '', DECIDED, '- **OV-2 ⚠ open** — Which text? A; B.'];
  expect(await openQuestion({ [SPEC]: spec({ status: 'approved', open }) })).toStrictEqual([
    `docs:${SPEC}:open-question`,
  ]);
});

test('a shape path with a line number to a missing file: violation', async () => {
  const text = spec({ status: 'proposed', form: ['- `src/api/routes/nietbestaand.ts:40` — golden path.'] });
  expect(await form({ [SPEC]: text })).toStrictEqual([`docs:${SPEC}:form`]);
});

test('a shape path with a line range to an existing file: no violation', async () => {
  const text = spec({ status: 'proposed', form: ['- `src/api/routes/users.ts:12-20` — golden path.'] });
  expect(await form({ [SPEC]: text })).toStrictEqual([]);
});

test.each([
  ['with U+FE0F', '- **OV-1 ⚠️ open** — Which limit? A; B.'],
  ['in capitals', '- **OV-1 ⚠ Open** — Which limit? A; B.'],
  ['without a bullet', '**OV-1 ⚠ open** — Which limit? A; B.'],
])('open question %s with goedgekeurd: violation', async (_name, line) => {
  expect(await openQuestion({ [SPEC]: spec({ status: 'approved', open: [line] }) })).toStrictEqual([
    `docs:${SPEC}:open-question`,
  ]);
});

test('open question with U+FE0F with voorstel: no violation (same scope)', async () => {
  const open = ['- **OV-1 ⚠️ Open** — Which limit? A; B.'];
  expect(await openQuestion({ [SPEC]: spec({ status: 'proposed', open }) })).toStrictEqual([]);
});

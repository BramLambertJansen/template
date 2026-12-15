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
const BESLOTEN = '- **OV-2 ✅ decided** — Limit is 10.';

function spec(opties: {
  status: string;
  open?: string[];
  vorm?: string[];
  randgeval?: string;
  hergebruik?: boolean;
  openKop?: string;
  acceptatie?: string;
  na?: string[];
}): string {
  const kop = opties.openKop ?? '## Open vragen';
  const open = opties.open === undefined ? [] : [kop, '', ...opties.open, ''];
  const vorm = opties.vorm === undefined ? [] : ['## Kopieer de vorm van', '', ...opties.vorm, ''];
  const hergebruik = opties.hergebruik === false ? [] : ['## Hergebruik en UX', '', 'Existing kit components.', ''];
  const randgeval = opties.randgeval === undefined ? [] : ['## Randgevallen', '', opties.randgeval, ''];
  return [
    '---',
    `status: ${opties.status}`,
    'namespace: demo',
    '---',
    '',
    '# Demo',
    '',
    ...hergebruik,
    ...randgeval,
    ...open,
    '## Acceptatiecriteria',
    '',
    opties.acceptatie ?? 'Text.',
    '',
    ...vorm,
    ...(opties.na ?? []),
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

const openVraag = (files: Record<string, string>) => keys(files, ':open-vraag');
const vorm = (files: Record<string, string>) => keys(files, ':vorm');

test.each(['goedgekeurd', 'gebouwd'])('open question with status %s: violation', async (status) => {
  expect(await openVraag({ [SPEC]: spec({ status, open: [OPEN] }) })).toStrictEqual([`docs:${SPEC}:open-vraag`]);
});

test('several open questions give at most one violation', async () => {
  const open = [OPEN, '- **OV-3 ⚠ open** — Another question; X; Y.'];
  expect(await openVraag({ [SPEC]: spec({ status: 'goedgekeurd', open }) })).toStrictEqual([`docs:${SPEC}:open-vraag`]);
});

test.each(['voorstel', 'vervallen'])('open question with status %s: no violation', async (status) => {
  expect(await openVraag({ [SPEC]: spec({ status, open: [OPEN] }) })).toStrictEqual([]);
});

test('a decided question with goedgekeurd: no violation', async () => {
  expect(await openVraag({ [SPEC]: spec({ status: 'goedgekeurd', open: [BESLOTEN] }) })).toStrictEqual([]);
});

test('open question beside a decided question with goedgekeurd: violation', async () => {
  expect(await openVraag({ [SPEC]: spec({ status: 'goedgekeurd', open: [BESLOTEN, OPEN] }) })).toStrictEqual([
    `docs:${SPEC}:open-vraag`,
  ]);
});

test('"⚠ open" outside the section Open vragen: no violation', async () => {
  const randgeval = '- On an empty field ⚠ open: what do we show?';
  expect(await openVraag({ [SPEC]: spec({ status: 'goedgekeurd', randgeval, open: [BESLOTEN] }) })).toStrictEqual([]);
});

test('a spec without a section Open vragen: no violation', async () => {
  expect(await openVraag({ [SPEC]: spec({ status: 'goedgekeurd' }) })).toStrictEqual([]);
});

test('a template file with an underscore is not checked for open questions', async () => {
  expect(await openVraag({ 'docs/specs/_demo.md': spec({ status: 'goedgekeurd', open: [OPEN] }) })).toStrictEqual([]);
});

test.each(['voorstel', 'goedgekeurd'])('a missing shape path with status %s: violation', async (status) => {
  const tekst = spec({ status, vorm: ['- `src/api/routes/bestaat-niet.ts` — golden path.'] });
  expect(await vorm({ [SPEC]: tekst })).toStrictEqual([`docs:${SPEC}:vorm`]);
});

test('several missing shape paths give at most one violation', async () => {
  const tekst = spec({ status: 'goedgekeurd', vorm: ['- `src/a/weg.ts`', '- `src/b/ook-weg.ts`'] });
  expect(await vorm({ [SPEC]: tekst })).toStrictEqual([`docs:${SPEC}:vorm`]);
});

test('a missing shape path with status vervallen: no violation', async () => {
  const tekst = spec({ status: 'vervallen', vorm: ['- `src/api/routes/bestaat-niet.ts`'] });
  expect(await vorm({ [SPEC]: tekst })).toStrictEqual([]);
});

// ADR 0104: `:vorm` applies until the spec is fully built (every live own AC named by a test file).
const VORM_WEG = ['- `src/api/routes/bestaat-niet.ts`'];
const eenAc = '- **demo/AC-1** — Given something, then this.';
const tweeAcs = `${eenAc}\n- **demo/AC-2** — Given something else, then that.`;

test('a missing shape path in an approved spec whose every AC is built: no violation', async () => {
  const tekst = spec({ status: 'goedgekeurd', vorm: VORM_WEG, acceptatie: tweeAcs });
  const tests = "test('demo/AC-1: a', () => {});\ntest('demo/AC-2: b', () => {});\n";
  expect(await vorm({ [SPEC]: tekst, 'test/demo.test.ts': tests })).toStrictEqual([]);
});

test('an old status: gebouwd reads as goedgekeurd: fully built no violation, without a test one', async () => {
  const tekst = spec({ status: 'gebouwd', vorm: VORM_WEG, acceptatie: eenAc });
  expect(await vorm({ [SPEC]: tekst, 'test/demo.test.ts': "test('demo/AC-1: a', () => {});\n" })).toStrictEqual([]);
  expect(await vorm({ [SPEC]: tekst })).toStrictEqual([`docs:${SPEC}:vorm`]);
});

test('a missing shape path in a partly built spec (1 of 2 AC): violation', async () => {
  const tekst = spec({ status: 'goedgekeurd', vorm: VORM_WEG, acceptatie: tweeAcs });
  expect(await vorm({ [SPEC]: tekst, 'test/demo.test.ts': "test('demo/AC-1: a', () => {});\n" })).toStrictEqual([
    `docs:${SPEC}:vorm`,
  ]);
});

test('an existing shape path: no violation', async () => {
  const tekst = spec({ status: 'goedgekeurd', vorm: ['- `src/api/routes/users.ts` — golden path.'] });
  expect(await vorm({ [SPEC]: tekst })).toStrictEqual([]);
});

test('a spec without a section Kopieer de vorm van: no violation', async () => {
  expect(await vorm({ [SPEC]: spec({ status: 'goedgekeurd' }) })).toStrictEqual([]);
});

test('a backtick token that is no path is ignored', async () => {
  const tekst = spec({ status: 'goedgekeurd', vorm: ['- Use `defineRoute` and `src/api/routes/users.ts`.'] });
  expect(await vorm({ [SPEC]: tekst })).toStrictEqual([]);
});

test('a missing path beside an existing path: violation', async () => {
  const tekst = spec({ status: 'goedgekeurd', vorm: ['- `src/api/routes/users.ts` and `src/api/routes/weg.ts`'] });
  expect(await vorm({ [SPEC]: tekst })).toStrictEqual([`docs:${SPEC}:vorm`]);
});

test('both violations occur beside the existing reuse check', async () => {
  const tekst = spec({
    status: 'goedgekeurd',
    hergebruik: false,
    open: [OPEN],
    vorm: ['- `src/api/routes/weg.ts`'],
  });
  const violations = (await docsViolations(repo({ [SPEC]: tekst }))).map((violation) => violation.key);
  expect(violations).toContain(`docs:${SPEC}:open-vraag`);
  expect(violations).toContain(`docs:${SPEC}:vorm`);
});

test('"⚠ open" in a section after Open vragen: no violation', async () => {
  const tekst = spec({
    status: 'goedgekeurd',
    open: [BESLOTEN],
    acceptatie: '- On an empty field ⚠ open: what do we show?',
  });
  expect(await openVraag({ [SPEC]: tekst })).toStrictEqual([]);
});

test('a missing path in a section after Kopieer de vorm van: no violation', async () => {
  const na = ['## Examples', '', '- `src/api/routes/weg.ts`', ''];
  const tekst = spec({ status: 'voorstel', vorm: ['- `src/api/routes/users.ts`'], na });
  expect(await vorm({ [SPEC]: tekst })).toStrictEqual([]);
});

test('an open question under a ### subheading in Open vragen: violation', async () => {
  const open = ['### Limits', '', OPEN];
  expect(await openVraag({ [SPEC]: spec({ status: 'goedgekeurd', open }) })).toStrictEqual([`docs:${SPEC}:open-vraag`]);
});

test('the heading "Open vragen voor de eigenaar" counts as the section Open vragen', async () => {
  const tekst = spec({ status: 'goedgekeurd', openKop: '## Open vragen voor de eigenaar', open: [OPEN] });
  expect(await openVraag({ [SPEC]: tekst })).toStrictEqual([`docs:${SPEC}:open-vraag`]);
});

// Changed (PR fix/werkstraat-review-klein): the whole section counts, also a line without a bullet.
test('a line with ⚠ open without a bullet also counts as an open question', async () => {
  const uitleg = 'A question without a recommendation gets ⚠ open and blocks approval.';
  expect(await openVraag({ [SPEC]: spec({ status: 'goedgekeurd', open: [uitleg, '', BESLOTEN] }) })).toStrictEqual([
    `docs:${SPEC}:open-vraag`,
  ]);
});

test('a list item with ⚠ open beside an explanation line: violation', async () => {
  const uitleg = 'A question without a recommendation gets ⚠ open and blocks approval.';
  const open = [uitleg, '', BESLOTEN, '- **OV-2 ⚠ open** — Which text? A; B.'];
  expect(await openVraag({ [SPEC]: spec({ status: 'goedgekeurd', open }) })).toStrictEqual([`docs:${SPEC}:open-vraag`]);
});

test('a shape path with a line number to a missing file: violation', async () => {
  const tekst = spec({ status: 'voorstel', vorm: ['- `src/api/routes/nietbestaand.ts:40` — golden path.'] });
  expect(await vorm({ [SPEC]: tekst })).toStrictEqual([`docs:${SPEC}:vorm`]);
});

test('a shape path with a line range to an existing file: no violation', async () => {
  const tekst = spec({ status: 'voorstel', vorm: ['- `src/api/routes/users.ts:12-20` — golden path.'] });
  expect(await vorm({ [SPEC]: tekst })).toStrictEqual([]);
});

test.each([
  ['with U+FE0F', '- **OV-1 ⚠️ open** — Which limit? A; B.'],
  ['in capitals', '- **OV-1 ⚠ Open** — Which limit? A; B.'],
  ['without a bullet', '**OV-1 ⚠ open** — Which limit? A; B.'],
])('open question %s with goedgekeurd: violation', async (_naam, regel) => {
  expect(await openVraag({ [SPEC]: spec({ status: 'goedgekeurd', open: [regel] }) })).toStrictEqual([
    `docs:${SPEC}:open-vraag`,
  ]);
});

test('open question with U+FE0F with voorstel: no violation (same scope)', async () => {
  const open = ['- **OV-1 ⚠️ Open** — Which limit? A; B.'];
  expect(await openVraag({ [SPEC]: spec({ status: 'voorstel', open }) })).toStrictEqual([]);
});

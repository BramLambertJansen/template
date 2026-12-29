import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, test } from 'vitest';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';
import { acIds, documentInfo } from '../../rails/hooks/lib/document-state.mjs';
import { docsViolations, wholeWord, SPEC_FILE, TEST_FILE } from '../../scripts/kit/check-docs.mjs';
import { readerSections, specs } from '../../scripts/kit/feiten-secties.mjs';
import { acItems } from '../../scripts/kit/ac-toets.mjs';
import { acItem, acTextViolations } from '../../scripts/kit/ac-tekst.mjs';
import { bucketCompare } from '../../scripts/kit/invariance-markdown.mjs';
import { isEnglish } from '../../scripts/kit/language-detector.mjs';

// Spec gebouwd-zonder-nummer (ADR 0104), tests before the build: the pure AC coverage of
// `rails/hooks/lib/ac-dekking.mjs` and what check:docs (rule 6 id recognition, rule 7 `:vorm`, rule 14 dead path) and
// `feiten specs` read from it. AC-5, AC-6 (rewritten), AC-16, AC-17, AC-22, AC-23, AC-25 and AC-30 to AC-32. The cases
// against the merge base are in test/rails/ac-dekking-basis.test.ts.
//
// The API the tests pin (rails/hooks/lib/ac-dekking.mjs, pure: no fs, no git):
//   eigenaarStatus(text)                  `status: gebouwd…` (any comment) → 'goedgekeurd'; else status; none → undefined
//   gebouwdRegel(text)                    the literal status line if it starts with `status: gebouwd`, else null
//   dekkingVanSpec({ file, text }, boom)  → { eigenaar, stand: 'niet' | 'deels' | 'gebouwd', gebouwd: string[], genoemd: string[], levend: string[] }
//   acDekking(boom)                       → Map<specpad, Dekking>; boom = { bestanden, lees }
// The module takes over TESTBESTAND, SPEC_BESTAND and heelWoord from scripts/kit/check-docs.mjs (which re-exports
// them).
const ROOT = path.resolve(import.meta.dirname, '../..');
const MODULE = path.join(ROOT, 'rails/hooks/lib/ac-dekking.mjs');

interface Boom {
  files: readonly string[];
  read: (path: string) => string | null;
}
interface Coverage {
  owner: string | undefined;
  stand: string;
  built: string[];
  named: string[];
  living: string[];
}
interface AcCoverageModule {
  ownerStatus: (text: string) => string | undefined;
  builtLine: (text: string) => string | null;
  coverageOfSpec: (spec: { file: string; text: string }, boom: Boom) => Coverage;
  acCoverage: (boom: Boom) => Map<string, Coverage>;
}

/** Loads rails/hooks/lib/ac-dekking.mjs; a missing module or function is a failed assertion, not an import error. */
async function load(): Promise<AcCoverageModule> {
  expect(existsSync(MODULE), 'rails/hooks/lib/ac-dekking.mjs does not exist: the developer builds it (ADR 0104)').toBe(
    true,
  );
  const mod = unsafeCast<Record<string, unknown>>(
    await import(pathToFileURL(MODULE).href),
    'dynamic import; the shape is in AcDekkingModule',
  );
  for (const name of ['eigenaarStatus', 'gebouwdRegel', 'dekkingVanSpec', 'acDekking'])
    expect(typeof mod[name], `ac-dekking.mjs does not export ${name}`).toBe('function');
  return unsafeCast<AcCoverageModule>(mod, 'shape checked above');
}

function boom(files: Record<string, string>): Boom {
  return { files: Object.keys(files), read: (path) => files[path] ?? null };
}

// --- fixtures ------------------------------------------------------------------------------------------------------------

const ADR_TEMPLATE = 'docs/template/adr/0100-proces.md';
const adr = (status: string) => `# 0100 — Proces\n\nStatus: ${status}\n`;

function specText(status: string, namespace: string, lines: string[]): string {
  return [
    '---',
    `status: ${status}`,
    `namespace: ${namespace}`,
    '---',
    '',
    `# ${namespace}`,
    '',
    '## Hergebruik en UX',
    '',
    'No new UI.',
    '',
    '## Acceptatiecriteria',
    '',
    ...lines,
    '',
  ].join('\n');
}

const ac = (namespace: string, n: number, text = 'Given something, then something.') =>
  `- **${namespace}/AC-${String(n)}** — ${text}`;
const testText = (...ids: string[]) => ids.map((id) => `test('${id}: does something', () => {});\n`).join('');

const specPath = (name: string) => `docs/template/specs/${name}.md`;

// --- shared parts ----------------------------------------------------------------------------------------------------

describe('rails/hooks/lib/ac-dekking.mjs: pure and shared with check-docs', () => {
  test('gebouwd-zonder-nummer/AC-16: the module imports nothing from node:fs, node:child_process or scripts/kit', () => {
    expect(existsSync(MODULE), 'rails/hooks/lib/ac-dekking.mjs does not exist').toBe(true);
    const source = readFileSync(MODULE, 'utf8');
    const specs = [...source.matchAll(/(?:from\s+|import\s*\(\s*|import\s+)['"]([^'"]+)['"]/g)].map(
      (hit) => hit[1] ?? '',
    );
    const forbidden = specs.filter((name) => /^(?:node:)?(?:fs|child_process)(?:\/|$)|scripts\/kit/.test(name));
    expect(forbidden).toStrictEqual([]);
  });

  test('gebouwd-zonder-nummer/AC-16: TESTBESTAND, SPEC_BESTAND and heelWoord move and check-docs exports them again', async () => {
    const mod = unsafeCast<Record<string, unknown>>(await load(), 'the module is loaded');
    expect(mod['TESTBESTAND']).toBe(TEST_FILE);
    expect(mod['SPEC_BESTAND']).toBe(SPEC_FILE);
    expect(mod['heelWoord']).toBe(wholeWord);
  });
});

// --- AC-5: the withdrawn form ----------------------------------------------------------------------------------------

describe('AC-5: an AC in the withdrawn form is not in levend', () => {
  const lines = (number: string, text = `Vervallen door ADR ${number} (reason). Was: Given something.`) => [
    ac('v', 1),
    `- **v/AC-2** — ${text}`,
  ];

  test('gebouwd-zonder-nummer/AC-5: an accepted ADR in the directory next to the spec directory, for template and app', async () => {
    const { coverageOfSpec } = await load();
    const testCases: [string, string][] = [
      ['docs/template/specs/v.md', 'docs/template/adr/0100-proces.md'],
      ['docs/specs/v.md', 'docs/adr/0100-proces.md'],
    ];
    for (const [file, adrPath] of testCases) {
      const text = specText('goedgekeurd', 'v', lines('0100'));
      const tree = boom({ [file]: text, [adrPath]: adr('geaccepteerd'), 'test/v.test.ts': testText('v/AC-1') });
      const coverage = coverageOfSpec({ file, text }, tree);
      expect(coverage.living, file).toStrictEqual(['AC-1']);
      expect(coverage.built, file).toStrictEqual(['AC-1']);
      expect(coverage.stand, file).toBe('gebouwd');
    }
  });

  test.each([
    ['an unknown number', { [ADR_TEMPLATE]: adr('geaccepteerd') }, '0999'],
    ['an ADR with status proposed', { [ADR_TEMPLATE]: adr('voorgesteld') }, '0100'],
    ['an ADR with status withdrawn', { [ADR_TEMPLATE]: adr('vervallen') }, '0100'],
    ['an ADR with status superseded by NNNN', { [ADR_TEMPLATE]: adr('vervangen door 0101') }, '0100'],
    [
      'an ADR in the wrong directory (docs/adr for a template spec)',
      { 'docs/adr/0100-proces.md': adr('geaccepteerd') },
      '0100',
    ],
  ])('gebouwd-zonder-nummer/AC-5: %s keeps the AC alive', async (_name, adrs, number) => {
    const { coverageOfSpec } = await load();
    const file = specPath('v');
    const text = specText('goedgekeurd', 'v', lines(number));
    const coverage = coverageOfSpec({ file, text }, boom({ [file]: text, ...adrs }));
    expect(coverage.living).toStrictEqual(['AC-1', 'AC-2']);
    expect(coverage.built).toStrictEqual([]);
  });

  test('gebouwd-zonder-nummer/AC-5: "Vervallen door ADR" elsewhere in the text than right after the dash is no withdrawn form', async () => {
    const { coverageOfSpec } = await load();
    const file = specPath('v');
    const elsewhere = [
      ac('v', 1),
      '- **v/AC-2** — Given something. Vervallen door ADR 0100 (too late).',
      '- **v/AC-3** — **Vervallen door ADR 0100**',
      '  - **v/AC-4** — Vervallen door ADR 0100 (indented is no item).',
    ];
    const text = specText('goedgekeurd', 'v', elsewhere);
    const coverage = coverageOfSpec({ file, text }, boom({ [file]: text, [ADR_TEMPLATE]: adr('geaccepteerd') }));
    expect(coverage.living).toStrictEqual(['AC-1', 'AC-2', 'AC-3']);
  });
});

// --- AC-16: acDekking ------------------------------------------------------------------------------------------------------

describe('AC-16: acDekking per spec', () => {
  const twoAcs = (ns: string) => [ac(ns, 1), ac(ns, 2)];
  const trees = (): Record<string, string> => ({
    [specPath('vol')]: specText('goedgekeurd', 'vol', twoAcs('vol')),
    [specPath('half')]: specText('goedgekeurd', 'half', twoAcs('half')),
    [specPath('leeg')]: specText('goedgekeurd', 'leeg', twoAcs('leeg')),
    [specPath('voorstel')]: specText('voorstel', 'voorstel', twoAcs('voorstel')),
    [specPath('verval')]: specText('vervallen', 'verval', twoAcs('verval')),
    'test/dekking.test.ts': testText(
      'vol/AC-1',
      'vol/AC-2',
      'half/AC-1',
      'voorstel/AC-1',
      'voorstel/AC-2',
      'verval/AC-1',
      'verval/AC-2',
    ),
  });

  test('gebouwd-zonder-nummer/AC-16: approved with a test for every, some or no live AC: gebouwd n/n, deels n/m, niet 0/m', async () => {
    const { acCoverage } = await load();
    const card = acCoverage(boom(trees()));
    expect(card.get(specPath('vol'))).toMatchObject({
      owner: 'goedgekeurd',
      stand: 'gebouwd',
      built: ['AC-1', 'AC-2'],
      living: ['AC-1', 'AC-2'],
    });
    expect(card.get(specPath('half'))).toMatchObject({ stand: 'deels', built: ['AC-1'], living: ['AC-1', 'AC-2'] });
    expect(card.get(specPath('leeg'))).toMatchObject({ stand: 'niet', built: [], living: ['AC-1', 'AC-2'] });
  });

  test('gebouwd-zonder-nummer/AC-16: proposed and withdrawn with tests for every AC: stand niet, the same gebouwd and levend as with approved', async () => {
    const { acCoverage } = await load();
    const card = acCoverage(boom(trees()));
    for (const name of ['voorstel', 'verval'])
      expect(card.get(specPath(name)), name).toMatchObject({
        stand: 'niet',
        built: ['AC-1', 'AC-2'],
        living: ['AC-1', 'AC-2'],
      });
    expect(card.get(specPath('voorstel'))?.owner).toBe('voorstel');
    expect(card.get(specPath('verval'))?.owner).toBe('vervallen');
  });

  test('gebouwd-zonder-nummer/AC-16: approved without ACs or with only withdrawn ACs: stand niet, 0/0 (OV-9)', async () => {
    const { acCoverage } = await load();
    const lapsed = [
      '- **alle/AC-1** — Vervallen door ADR 0100 (reason). Was: one.',
      '- **alle/AC-2** — Vervallen door ADR 0100 (reason). Was: two.',
    ];
    const card = acCoverage(
      boom({
        [specPath('geen')]: specText('goedgekeurd', 'geen', []),
        [specPath('alle')]: specText('goedgekeurd', 'alle', lapsed),
        [ADR_TEMPLATE]: adr('geaccepteerd'),
        'test/x.test.ts': testText('geen/AC-1'),
      }),
    );
    for (const name of ['geen', 'alle'])
      expect(card.get(specPath(name)), name).toMatchObject({ stand: 'niet', built: [], living: [] });
  });

  test('gebouwd-zonder-nummer/AC-16: acDekking takes only spec files and no _ files or other directories', async () => {
    const { acCoverage } = await load();
    const card = acCoverage(
      boom({
        [specPath('echt')]: specText('goedgekeurd', 'echt', [ac('echt', 1)]),
        'docs/template/specs/_sjabloon.md': specText('goedgekeurd', 'sjabloon', [ac('sjabloon', 1)]),
        'docs/anders/spec.md': specText('goedgekeurd', 'anders', [ac('anders', 1)]),
      }),
    );
    expect([...card.keys()]).toStrictEqual([specPath('echt')]);
  });

  test('gebouwd-zonder-nummer/AC-16: a test file counts with <namespace>/AC-n or <specnaam>/AC-n as a whole word; a loose AC-n, andere/<namespace>/AC-n and a non-test file do not', async () => {
    const { acCoverage } = await load();
    const lines = [ac('mijn', 1), ac('mijn', 2), ac('mijn', 3), ac('mijn', 4), ac('mijn', 5)];
    const card = acCoverage(
      boom({
        'docs/template/specs/mijn-spec.md': specText('goedgekeurd', 'mijn', [
          ...lines,
          '',
          'See also andere-spec/AC-7 for the follow-up.',
        ]),
        'test/namespace.test.ts': testText('mijn/AC-1'),
        'test/specnaam.test.ts': testText('mijn-spec/AC-2'),
        'test/los.test.ts':
          "test('AC-3: loose id with mijn and mijn-spec next to it', () => {});\n// andere/mijn/AC-3\n// x.mijn/AC-3\n",
        'src/notitie.ts': '// mijn/AC-4 is only in a non-test file\n',
        'docs/notitie.md': 'mijn/AC-4 and mijn-spec/AC-4\n',
        'test/lang.test.ts': testText('mijn/AC-50'),
      }),
    );
    expect(card.get('docs/template/specs/mijn-spec.md')).toMatchObject({
      stand: 'deels',
      built: ['AC-1', 'AC-2'],
      living: ['AC-1', 'AC-2', 'AC-3', 'AC-4', 'AC-5'],
    });
  });

  test('gebouwd-zonder-nummer/AC-16: a cross-reference andere-spec/AC-n is no own AC, and a test for it covers the other spec', async () => {
    const { acCoverage } = await load();
    const card = acCoverage(
      boom({
        [specPath('eigen')]: specText('goedgekeurd', 'eigen', [
          ac('eigen', 1),
          '- **andere/AC-7** — Cross-reference, no own AC.',
          '',
          'See `andere-spec/AC-7`.',
        ]),
        [specPath('andere-spec')]: specText('goedgekeurd', 'andere', [ac('andere', 7)]),
        'test/x.test.ts': testText('eigen/AC-1', 'andere-spec/AC-7'),
      }),
    );
    expect(card.get(specPath('eigen'))).toMatchObject({ stand: 'gebouwd', built: ['AC-1'], living: ['AC-1'] });
    expect(card.get(specPath('andere-spec'))).toMatchObject({ stand: 'gebouwd', built: ['AC-7'], living: ['AC-7'] });
  });

  test('gebouwd-zonder-nummer/AC-16: AC ids are in ascending numeric order, also at AC-10 and higher', async () => {
    const { acCoverage } = await load();
    const card = acCoverage(
      boom({
        [specPath('n')]: specText('goedgekeurd', 'n', [ac('n', 10), ac('n', 2), ac('n', 1)]),
        'test/n.test.ts': testText('n/AC-10', 'n/AC-2'),
      }),
    );
    expect(card.get(specPath('n'))).toMatchObject({
      stand: 'deels',
      built: ['AC-2', 'AC-10'],
      living: ['AC-1', 'AC-2', 'AC-10'],
    });
  });
});

// --- AC-17: gebouwd is an old form of goedgekeurd --------------------------------------------------------------------

describe('AC-17: an existing status: gebouwd reads as goedgekeurd', () => {
  const LINES = ['status: gebouwd', 'status: gebouwd # #12', 'status: gebouwd # another comment'];

  test.each(LINES)('gebouwd-zonder-nummer/AC-17: eigenaarStatus and gebouwdRegel read "%s"', async (line) => {
    const { ownerStatus, builtLine } = await load();
    const text = `---\n${line}\nnamespace: x\n---\n\n# X\n`;
    expect(ownerStatus(text)).toBe('goedgekeurd');
    expect(builtLine(text)).toBe(line);
  });

  test('gebouwd-zonder-nummer/AC-17: eigenaarStatus keeps the three owner statuses, gebouwdRegel is then null', async () => {
    const { ownerStatus, builtLine } = await load();
    for (const status of ['voorstel', 'goedgekeurd', 'vervallen', 'goedgekeurd # #12']) {
      const text = `---\nstatus: ${status}\nnamespace: x\n---\n\n# X\n`;
      expect(ownerStatus(text), status).toBe(status.split(' ')[0]);
      expect(builtLine(text), status).toBeNull();
    }
    expect(ownerStatus('# Without a header\n')).toBeUndefined();
  });

  test.each(['docs/specs/demo.md', 'docs/template/specs/demo.md'])(
    'gebouwd-zonder-nummer/AC-17: documentInfo gives %s with an old built line the status goedgekeurd',
    (file) => {
      for (const line of LINES) {
        const text = `---\n${line}\nnamespace: demo\n---\n\n# Demo\n`;
        expect(documentInfo(file, text)?.status, line).toBe('goedgekeurd');
      }
    },
  );

  test('gebouwd-zonder-nummer/AC-17: the marker (not yet built) does not change the derivation: with a test built, without not', async () => {
    const { coverageOfSpec } = await load();
    const file = specPath('m');
    const text = specText('gebouwd # #12', 'm', [
      ac('m', 1),
      '- **m/AC-2** (nog niet gebouwd) — Given more, then more.',
    ]);
    const withIt = coverageOfSpec(
      { file, text },
      boom({ [file]: text, 'test/m.test.ts': testText('m/AC-1', 'm/AC-2') }),
    );
    expect(withIt).toMatchObject({
      owner: 'goedgekeurd',
      stand: 'gebouwd',
      built: ['AC-1', 'AC-2'],
      living: ['AC-1', 'AC-2'],
    });
    const without = coverageOfSpec({ file, text }, boom({ [file]: text, 'test/m.test.ts': testText('m/AC-1') }));
    expect(without).toMatchObject({ stand: 'deels', built: ['AC-1'], living: ['AC-1', 'AC-2'] });
  });

  test('gebouwd-zonder-nummer/AC-17: check:docs reads the old line as approved: without tests no dead-path message, with full coverage there is one', async () => {
    for (const map of ['docs/specs', 'docs/template/specs']) {
      const file = `${map}/oud.md`;
      const text = specText('gebouwd # #12', 'oud', [ac('oud', 1), '', 'See `scripts/kit/weg.mjs`.']);
      const withoutTest = await deadPaths({ [file]: text });
      expect(withoutTest, `${file} without a test`).toStrictEqual([]);
      const withTest = await deadPaths({ [file]: text, 'test/oud.test.ts': testText('oud/AC-1') });
      expect(withTest, `${file} with a test`).toStrictEqual([`docs:${file}:dood-pad:scripts/kit/weg.mjs`]);
    }
  });
});

// --- check:docs: rule 14 (AC-6, AC-22) and rule 7 (AC-23) ------------------------------------------------------------

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function repo(files: Record<string, string>): string {
  const root = mkdtempSync(path.join(tmpdir(), 'ac-dekking-'));
  dirs.push(root);
  const all = { 'package.json': JSON.stringify({ scripts: {} }), 'scripts/kit/bestaat.mjs': '', ...files };
  for (const [file, content] of Object.entries(all)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), content);
  }
  execFileSync('git', ['init', '-q'], { cwd: root });
  execFileSync('git', ['add', '-A'], { cwd: root });
  return root;
}

async function keys(files: Record<string, string>, part: string): Promise<string[]> {
  const violations = await docsViolations(repo(files));
  return violations.map(({ key }) => key).filter((key) => key.includes(part));
}
const deadPaths = (files: Record<string, string>) => keys(files, ':dood-pad:');

const DEAD = 'scripts/kit/weg.mjs';
const DEMO = 'docs/template/specs/demo.md';
const DEAD_KEY = `docs:${DEMO}:dood-pad:${DEAD}`;
const TEST_DEMO = { 'test/demo.test.ts': testText('demo/AC-1') };

/** An approved spec with AC-1 (tested) and a line of prose outside any AC item. */
function withProse(proseLines: string[], status = 'goedgekeurd', extra: Record<string, string> = TEST_DEMO) {
  return { [DEMO]: specText(status, 'demo', [ac('demo', 1), '', ...proseLines]), ...extra };
}

describe('AC-6 (rewritten): the markers (vervallen), (nieuw) and (voorbeeld) for a spec with a built AC', () => {
  test.each(['(vervallen)', '(nieuw)', '(voorbeeld)'])(
    'gebouwd-zonder-nummer/AC-6: %s right after the path, also after whitespace or one line break: no message',
    async (marking) => {
      // Control: without the marker the check does report (the spec has a built AC).
      expect(await deadPaths(withProse([`See \`${DEAD}\`.`]))).toStrictEqual([DEAD_KEY]);
      for (const form of [`\`${DEAD}\` ${marking}.`, `\`${DEAD}\`\t${marking}.`, `\`${DEAD}\`\n  ${marking}.`])
        expect(await deadPaths(withProse([`See ${form}`])), JSON.stringify(form)).toStrictEqual([]);
    },
  );

  test('gebouwd-zonder-nummer/AC-6: with another word in between, or an empty line in between, there is a message', async () => {
    const forms = [
      `\`${DEAD}\` is (vervallen).`,
      `\`${DEAD}\` still (nieuw)`,
      `\`${DEAD}\`\n\n(vervallen)`,
      `\`${DEAD}\` (other)`,
    ];
    for (const form of forms)
      expect(await deadPaths(withProse([`See ${form}`])), JSON.stringify(form)).toStrictEqual([DEAD_KEY]);
  });

  test('gebouwd-zonder-nummer/AC-6: the message names the path and the demand for a marker', async () => {
    const violations = await docsViolations(repo(withProse([`See \`${DEAD}\`.`])));
    const message = violations.find(({ key }) => key === DEAD_KEY);
    expect(message, 'a message for the dead path').toBeDefined();
    expect(message?.message).toContain(DEAD);
    expect(message?.message).toContain('(new)');
  });
});

describe('AC-22: rule 14 checks every spec with at least one built AC, except the list item of an unbuilt AC', () => {
  const twoAcs = (extra: string[]) => ({
    [DEMO]: specText('goedgekeurd', 'demo', [ac('demo', 1), ...extra]),
    ...TEST_DEMO,
  });

  test('gebouwd-zonder-nummer/AC-22: a dead path outside the list item of an unbuilt AC is reported, also for a partly built spec', async () => {
    const partly = {
      [DEMO]: specText('goedgekeurd', 'demo', [ac('demo', 1), ac('demo', 2), '', `See \`${DEAD}\`.`]),
      ...TEST_DEMO,
    };
    expect(await deadPaths(partly)).toStrictEqual([DEAD_KEY]);
    expect(await deadPaths(withProse([`See \`${DEAD}\`.`]))).toStrictEqual([DEAD_KEY]);
  });

  test('gebouwd-zonder-nummer/AC-22: a dead path in a built AC item itself is reported', async () => {
    const files = {
      [DEMO]: specText('goedgekeurd', 'demo', [ac('demo', 1, `Given \`${DEAD}\`, then something.`), ac('demo', 2)]),
      ...TEST_DEMO,
    };
    expect(await deadPaths(files)).toStrictEqual([DEAD_KEY]);
  });

  test('gebouwd-zonder-nummer/AC-22: a path inside the list item of an unbuilt AC gives no message (also on a continuation line and in an indented sub-bullet)', async () => {
    const item = [
      ac('demo', 2, `The check reports \`${DEAD}\` and`),
      `  \`test/weg.test.ts\` proves it:`,
      `  - \`src/weg.ts\` gives exit 1;`,
    ];
    expect(await deadPaths(twoAcs(item))).toStrictEqual([]);
    // Control: the same paths after the end of the item (empty line) do count.
    const after = twoAcs([ac('demo', 2), '', `Then \`${DEAD}\`.`]);
    expect(await deadPaths(after)).toStrictEqual([DEAD_KEY]);
  });

  test('gebouwd-zonder-nummer/AC-22: the item of an unbuilt AC ends at an empty line or a line with - or #', async () => {
    const nextItem = [ac('demo', 2, 'Without a test.'), `- Loose point with \`${DEAD}\`.`];
    const withHeading = [ac('demo', 2, 'Without a test.'), `# Heading with \`${DEAD}\``];
    expect(await deadPaths(twoAcs(nextItem))).toStrictEqual([DEAD_KEY]);
    expect(await deadPaths(twoAcs(withHeading))).toStrictEqual([DEAD_KEY]);
  });

  test('gebouwd-zonder-nummer/AC-22: a spec with stand niet does not run the dead-path check (without tests, proposed or withdrawn)', async () => {
    // Control: the same text with a built AC does report.
    expect(await deadPaths(withProse([`See \`${DEAD}\`.`]))).toStrictEqual([DEAD_KEY]);
    expect(await deadPaths(withProse([`See \`${DEAD}\`.`], 'goedgekeurd', {}))).toStrictEqual([]);
    expect(await deadPaths(withProse([`See \`${DEAD}\`.`], 'voorstel'))).toStrictEqual([]);
    expect(await deadPaths(withProse([`See \`${DEAD}\`.`], 'vervallen'))).toStrictEqual([]);
  });

  // Rule 14 reads `genoemd`, so AC-31 adds and removes no baseline key.
  test('gebouwd-zonder-nummer/AC-22: an AC that only a file outside its Test: field names gives the same keys as a built AC', async () => {
    const lines = [
      ac('demo', 1, `Given \`${DEAD}\`, then something. Test: \`test/demo.test.ts\``),
      ac('demo', 2, 'Given `scripts/kit/later.mjs`, then something.'),
      '',
      'See `src/weg.ts`.',
    ];
    const without = {
      [DEMO]: specText('goedgekeurd', 'demo', lines),
      'test/demo.test.ts': testText('extra/AC-9'),
    };
    const outside = { ...without, 'test/elders.test.ts': testText('demo/AC-1') };
    const expected = [`docs:${DEMO}:dood-pad:src/weg.ts`, DEAD_KEY];
    expect((await deadPaths(outside)).sort()).toStrictEqual([...expected].sort());
    expect(await deadPaths(without), 'control: no test file names an AC').toStrictEqual([]);
  });
});

describe('AC-23: rule 7 (:vorm) checks "Kopieer de vorm van" as long as the spec is not fully built', () => {
  const FORM_KEY = `docs:${DEMO}:vorm`;
  const withForm = (status: string, lines: string[], tests: Record<string, string> = TEST_DEMO) => ({
    [DEMO]: specText(status, 'demo', lines).replace(
      '## Hergebruik en UX',
      `## Kopieer de vorm van\n\n- \`scripts/kit/bestaat.mjs\`\n- \`${DEAD}\` (does not exist yet)\n\n## Hergebruik en UX`,
    ),
    ...tests,
  });
  const form = (files: Record<string, string>) => keys(files, ':vorm');

  test('gebouwd-zonder-nummer/AC-23: reported for proposed and approved with stand niet or deels, not for stand gebouwd (also an old built line with full coverage) or withdrawn', async () => {
    // Reported for voorstel and for goedgekeurd with state niet or deels.
    expect(await form(withForm('voorstel', [ac('demo', 1)]))).toStrictEqual([FORM_KEY]);
    expect(await form(withForm('goedgekeurd', [ac('demo', 1)], {}))).toStrictEqual([FORM_KEY]);
    expect(await form(withForm('goedgekeurd', [ac('demo', 1), ac('demo', 2)]))).toStrictEqual([FORM_KEY]);
    // Control: the same spec without tests does report.
    expect(await form(withForm('goedgekeurd', [ac('demo', 1)], {}))).toStrictEqual([FORM_KEY]);
    expect(await form(withForm('goedgekeurd', [ac('demo', 1)]))).toStrictEqual([]);
    expect(await form(withForm('gebouwd # #12', [ac('demo', 1)]))).toStrictEqual([]);
    expect(await form(withForm('vervallen', [ac('demo', 1)]))).toStrictEqual([]);
  });

  test('gebouwd-zonder-nummer/AC-23: an old built line without full coverage counts as approved with stand niet or deels: reported', async () => {
    expect(await form(withForm('gebouwd # #12', [ac('demo', 1)], {}))).toStrictEqual([FORM_KEY]);
    expect(await form(withForm('gebouwd', [ac('demo', 1), ac('demo', 2)]))).toStrictEqual([FORM_KEY]);
  });

  // Rule 7 reads `genoemd`, so AC-31 adds and removes no baseline key.
  test('gebouwd-zonder-nummer/AC-23: not reported when a file outside the Test: fields names every live AC, reported when it names only some', async () => {
    const lines = [1, 2].map((n) => ac('demo', n, 'Given something. Test: `test/demo.test.ts`'));
    const elsewhere = (...ids: string[]) => ({
      'test/demo.test.ts': testText('extra/AC-9'),
      'test/elders.test.ts': testText(...ids),
    });
    for (const status of ['goedgekeurd', 'gebouwd # #12'])
      expect(await form(withForm(status, lines, elsewhere('demo/AC-1', 'demo/AC-2'))), status).toStrictEqual([]);
    expect(await form(withForm('goedgekeurd', lines, elsewhere('demo/AC-1')))).toStrictEqual([FORM_KEY]);
  });
});

// --- AC-25: facts specs ----------------------------------------------------------------------------------------------

describe('AC-25: feiten specs shows the derived state', () => {
  const MAP = 'docs/template/specs';
  const files: Record<string, string> = {
    [`${MAP}/a.md`]: specText('goedgekeurd', 'a', [ac('a', 1), ac('a', 2)]),
    [`${MAP}/b.md`]: specText('goedgekeurd', 'b', [ac('b', 1), ac('b', 2)]),
    [`${MAP}/c.md`]: specText('goedgekeurd', 'c', [ac('c', 1)]),
    [`${MAP}/d.md`]: specText('gebouwd # #5', 'd', [ac('d', 1)]),
    [`${MAP}/e.md`]: specText('voorstel', 'e', [ac('e', 1)]),
    [`${MAP}/f.md`]: specText('vervallen', 'f', [ac('f', 1)]),
    'test/stand.test.ts': testText('a/AC-1', 'a/AC-2', 'b/AC-1', 'd/AC-1', 'e/AC-1'),
  };
  const names = ['a.md', 'b.md', 'c.md', 'd.md', 'e.md', 'f.md'];
  const readerWith = (withTree: boolean) => ({
    read: (path: string) => files[path] ?? null,
    list: (map: string) => (map === MAP ? names : []),
    ...(withTree ? { boom: () => boom(files) } : {}),
  });

  function row(out: unknown, spec: string): unknown {
    expect(Array.isArray(out), 'specs() gives a list').toBe(true);
    const list: unknown[] = Array.isArray(out) ? out : [];
    return list.find((item) => typeof item === 'object' && item !== null && Reflect.get(item, 'spec') === spec);
  }

  test('gebouwd-zonder-nummer/AC-25: specs(lezer, map) gives per spec { spec, status, stand, gebouwd, levend } with counts', () => {
    const out: unknown = specs(readerWith(true), MAP);
    expect(row(out, 'a.md')).toStrictEqual({
      spec: 'a.md',
      status: 'gebouwd',
      stand: 'gebouwd',
      built: 2,
      living: 2,
    });
    expect(row(out, 'b.md')).toStrictEqual({
      spec: 'b.md',
      status: 'deels 1/2',
      stand: 'deels',
      built: 1,
      living: 2,
    });
    expect(row(out, 'c.md')).toStrictEqual({
      spec: 'c.md',
      status: 'goedgekeurd',
      stand: 'niet',
      built: 0,
      living: 1,
    });
    expect(row(out, 'd.md')).toStrictEqual({
      spec: 'd.md',
      status: 'gebouwd',
      stand: 'gebouwd',
      built: 1,
      living: 1,
    });
    expect(row(out, 'e.md')).toStrictEqual({ spec: 'e.md', status: 'voorstel', stand: 'niet', built: 1, living: 1 });
    expect(row(out, 'f.md')).toStrictEqual({ spec: 'f.md', status: 'vervallen', stand: 'niet', built: 0, living: 1 });
  });

  test('gebouwd-zonder-nummer/AC-25: a reader without a tree gives every spec an empty gebouwd and stand niet', () => {
    const out: unknown = specs(readerWith(false), MAP);
    for (const name of names) expect(row(out, name), name).toMatchObject({ stand: 'niet', built: 0 });
    expect(row(out, 'a.md')).toMatchObject({ status: 'goedgekeurd' });
  });

  test('gebouwd-zonder-nummer/AC-25: the default list shows no spec with stand gebouwd and the count line counts per state; --alle shows everything', () => {
    const standard: unknown = readerSections(readerWith(true), { all: false }).specs();
    expect(standard).toMatchObject({
      'docs/template/specs/': [
        { spec: 'b.md', status: 'deels 1/2' },
        { spec: 'c.md', status: 'goedgekeurd' },
        { spec: 'e.md', status: 'voorstel' },
      ],
    });
    const rest: unknown =
      typeof standard === 'object' && standard !== null ? Reflect.get(standard, 'overig docs/template/specs/') : null;
    expect(rest).toMatch(/2 gebouwd/);
    expect(rest).toMatch(/1 vervallen/);
    const all: unknown = readerSections(readerWith(true), { all: true }).specs();
    const list: unknown = typeof all === 'object' && all !== null ? Reflect.get(all, 'docs/template/specs/') : null;
    expect(Array.isArray(list) ? list.length : -1).toBe(6);
  });
});

// --- AC-30: AC ids with one lowercase letter suffix (`AC-5b`) ------------------------------------------------------------

const acRaw = (namespace: string, id: string, text = 'Given something, then something.') =>
  `- **${namespace}/${id}** — ${text}`;
const SUFFIX_ACS = [ac('n', 1), acRaw('n', 'AC-5'), acRaw('n', 'AC-5b'), ac('n', 10)];

describe('AC-30: an AC id with a letter suffix is one id', () => {
  test('gebouwd-zonder-nummer/AC-30: levend is AC-1, AC-5, AC-5b, AC-10 in natural order', async () => {
    const { coverageOfSpec, acCoverage } = await load();
    const text = specText('goedgekeurd', 'n', SUFFIX_ACS);
    const tree = boom({ [specPath('n')]: text, 'test/n.test.ts': testText('n/AC-1') });
    expect(coverageOfSpec({ file: specPath('n'), text }, tree).living).toStrictEqual([
      'AC-1',
      'AC-5',
      'AC-5b',
      'AC-10',
    ]);
    expect(acCoverage(tree).get(specPath('n'))?.living).toStrictEqual(['AC-1', 'AC-5', 'AC-5b', 'AC-10']);
  });

  test('gebouwd-zonder-nummer/AC-30: AC-5b is built exactly when a test file names <naam>/AC-5b', async () => {
    const { coverageOfSpec } = await load();
    const text = specText('goedgekeurd', 'n', SUFFIX_ACS);
    const build = (...ids: string[]) =>
      coverageOfSpec(
        { file: specPath('n'), text },
        boom({ [specPath('n')]: text, 'test/n.test.ts': testText(...ids) }),
      );
    expect(build('n/AC-5b').built).toStrictEqual(['AC-5b']);
    expect(build('n/AC-5').built).toStrictEqual(['AC-5']);
    expect(build('n/AC-1a').built).toStrictEqual([]);
    expect(build('n/AC-1', 'n/AC-1a').built).toStrictEqual(['AC-1']);
  });

  test('gebouwd-zonder-nummer/AC-30: AC-5bc and AC-5B are no AC id', async () => {
    const { coverageOfSpec } = await load();
    const text = specText('goedgekeurd', 'n', [ac('n', 1), acRaw('n', 'AC-5bc'), acRaw('n', 'AC-5B')]);
    const tree = boom({ [specPath('n')]: text, 'test/n.test.ts': testText('n/AC-1', 'n/AC-5bc', 'n/AC-5B') });
    const coverage = coverageOfSpec({ file: specPath('n'), text }, tree);
    expect(coverage.living).toStrictEqual(['AC-1']);
    expect(coverage.built).toStrictEqual(['AC-1']);
  });

  test('gebouwd-zonder-nummer/AC-30: a test like app-thema/AC-5b builds AC-5b of a spec with namespace app-thema', async () => {
    const { coverageOfSpec } = await load();
    const file = specPath('thema-spec');
    const text = specText('goedgekeurd', 'app-thema', [ac('app-thema', 5), acRaw('app-thema', 'AC-5b')]);
    const e2e =
      "test('app-thema/AC-5b: with --density-control 2rem and --density-focus-ring 1px Button is 44 px high', async () => {});\n";
    const coverage = coverageOfSpec({ file, text }, boom({ [file]: text, 'e2e/app-thema.spec.ts': e2e }));
    expect(coverage.living).toStrictEqual(['AC-5', 'AC-5b']);
    expect(coverage.built).toStrictEqual(['AC-5b']);
  });

  test('gebouwd-zonder-nummer/AC-30: the withdrawn form of AC-5b removes exactly AC-5b from levend', async () => {
    const { coverageOfSpec } = await load();
    const text = specText('goedgekeurd', 'v', [
      ac('v', 1),
      acRaw('v', 'AC-5b', 'Vervallen door ADR 0100 (reason). Was: Given something.'),
    ]);
    const tree = boom({
      [specPath('v')]: text,
      [ADR_TEMPLATE]: adr('geaccepteerd'),
      'test/v.test.ts': testText('v/AC-1'),
    });
    const coverage = coverageOfSpec({ file: specPath('v'), text }, tree);
    expect(coverage.living).toStrictEqual(['AC-1']);
    expect(coverage.stand).toBe('gebouwd');
    // Control: with a proposed (not accepted) ADR the suffixed AC is not withdrawn, so it is alive.
    const open = boom({
      [specPath('v')]: text,
      [ADR_TEMPLATE]: adr('voorgesteld'),
      'test/v.test.ts': testText('v/AC-1'),
    });
    expect(coverageOfSpec({ file: specPath('v'), text }, open).living).toStrictEqual(['AC-1', 'AC-5b']);
  });

  test('gebouwd-zonder-nummer/AC-30: acIds returns AC-5b as one id, also with the marker', () => {
    const text = specText('voorstel', 'n', [
      acRaw('n', 'AC-5b'),
      acRaw('n', 'AC-7b').replace('** —', '** (nog niet gebouwd) —'),
    ]);
    const { all, marked } = acIds(text);
    expect([...all]).toStrictEqual(['n/AC-5b', 'n/AC-7b']);
    expect([...marked]).toStrictEqual(['n/AC-7b']);
  });

  test('gebouwd-zonder-nummer/AC-30: ac-toets acItems reads AC-5b as one id', () => {
    const text = `${acRaw('x', 'AC-5b')} Toets: \`test/x.test.ts\`\n`;
    expect(acItems(text, new Set(['x'])).map((item) => item.id)).toStrictEqual(['AC-5b']);
  });

  test('gebouwd-zonder-nummer/AC-30: the AC items of check-docs (dead path) read AC-5b: an unbuilt item is exempt', async () => {
    const text = specText('goedgekeurd', 'demo', [ac('demo', 1), acRaw('demo', 'AC-5b', `See \`${DEAD}\`.`)]);
    expect(await deadPaths({ [DEMO]: text, ...TEST_DEMO })).toStrictEqual([]);
  });

  test('gebouwd-zonder-nummer/AC-30: ac-tekst acItem and rule 20 read xn/AC-5b as one id', () => {
    const specTxt = [
      '---',
      'status: goedgekeurd',
      'namespace: xn',
      '---',
      '',
      '## Acceptatiecriteria',
      '',
      acRaw('xn', 'AC-5b', 'Only create.'),
      '',
    ].join('\n');
    expect(acItem(specTxt, 'xn/AC-5b')).toContain('Only create.');
    const builds = "test('xn/AC-5b: does something', () => {});\n";
    const file = 'docs/template/specs/x.md';
    const base = boom({ [file]: specTxt, 'test/x.test.ts': builds });
    const now = boom({ [file]: specTxt, 'test/x.test.ts': `// GEWIJZIGD (xn/AC-5b): also update.\n${builds}` });
    expect(acTextViolations({ base, now, renamed: {} }).map((violation) => violation.key)).toStrictEqual([
      'docs:ac-tekst:x:AC-5b',
    ]);
  });

  test('gebouwd-zonder-nummer/AC-30: invariance-markdown counts n/AC-5b as one id in the ids bucket', () => {
    const difference = bucketCompare('See n/AC-5b.', 'See n/AC-5c.');
    expect(difference).toStrictEqual(['ids: -n/AC-5b +n/AC-5c']);
  });

  test('gebouwd-zonder-nummer/AC-30: language-detector masks n/AC-5b as an id, the rest stays English', () => {
    expect(isEnglish('The user opens the list and sees n/AC-5b in the overview.', [])).toBe(true);
  });
});

// --- AC-31 and AC-32: only a test file from the AC's own `Test:` field builds it ---------------------------------------

const OWN = 'test/sample.test.ts';
const ELSEWHERE = 'test/elders.test.ts';
const SAMPLE = specPath('sample-spec');
const fieldAc = (n: number, fields: string) => ac('sample', n, `Given something, then something. ${fields}`);

/** The coverage of one spec `sample-spec` (namespace `sample`) with these AC lines and these other files. */
async function coverageOf(lines: string[], files: Record<string, string>, status = 'goedgekeurd'): Promise<Coverage> {
  const { acCoverage } = await load();
  const coverage = acCoverage(boom({ [SAMPLE]: specText(status, 'sample', lines), ...files })).get(SAMPLE);
  expect(coverage, 'the spec is in the coverage').toBeDefined();
  return unsafeCast<Coverage>(coverage, 'defined, checked above');
}

describe('AC-31: gebouwd follows the Test: field of the AC, genoemd any test file', () => {
  const TWO = [fieldAc(1, `Test: \`${OWN}\``), fieldAc(3, `Test: \`${OWN}\``)];

  // Lesson #1247: the real test of AC-3 is gone, a spec parser test elsewhere holds the id in a sample string.
  test('gebouwd-zonder-nummer/AC-31: lesson #1247: a sample string in another test file does not build the AC', async () => {
    const example =
      "test('refuses an item without a path', () => {\n  expect(parse('- **sample/AC-3** — Text without a path.')).toEqual([]);\n});\n";
    const coverage = await coverageOf(TWO, { [OWN]: testText('sample/AC-1'), [ELSEWHERE]: example });
    expect(coverage).toMatchObject({
      stand: 'deels',
      built: ['AC-1'],
      named: ['AC-1', 'AC-3'],
      living: ['AC-1', 'AC-3'],
    });
  });

  test.each([
    ['a title', testText('sample/AC-3')],
    ['a title with the spec name', testText('sample-spec/AC-3')],
    ['a comment', '// See sample/AC-3 for the reason.\n'],
  ])('gebouwd-zonder-nummer/AC-31: %s in another test file only names the AC', async (_name, content) => {
    const coverage = await coverageOf(TWO, { [OWN]: testText('sample/AC-1'), [ELSEWHERE]: content });
    expect(coverage).toMatchObject({ built: ['AC-1'], named: ['AC-1', 'AC-3'] });
  });

  test('gebouwd-zonder-nummer/AC-31: the file of the field builds the AC with the namespace or the spec name, also when another file names it too', async () => {
    const coverage = await coverageOf(TWO, {
      [OWN]: testText('sample/AC-1', 'sample-spec/AC-3'),
      [ELSEWHERE]: testText('sample/AC-1'),
    });
    expect(coverage).toMatchObject({ stand: 'gebouwd', built: ['AC-1', 'AC-3'], named: ['AC-1', 'AC-3'] });
  });

  test('gebouwd-zonder-nummer/AC-31: an AC that no test file names as a whole word is in neither set', async () => {
    const coverage = await coverageOf(TWO, {
      [OWN]: testText('sample/AC-1', 'sample/AC-30', 'sample/AC-3b', 'other/sample/AC-3'),
      'docs/note.md': 'sample/AC-3\n',
    });
    expect(coverage).toMatchObject({ built: ['AC-1'], named: ['AC-1'], living: ['AC-1', 'AC-3'] });
  });

  test('gebouwd-zonder-nummer/AC-31: one of several fields that names the id is enough', async () => {
    const fields = `Test: \`test/missing.test.ts\` and Test: \`${OWN}\` and Test: \`e2e/sample.spec.ts\``;
    const files = { [OWN]: testText('sample/AC-2'), 'e2e/sample.spec.ts': testText('sample/AC-1') };
    expect(await coverageOf([fieldAc(1, fields)], files)).toMatchObject({ built: ['AC-1'], named: ['AC-1'] });
    const outside = { [OWN]: testText('sample/AC-2'), [ELSEWHERE]: testText('sample/AC-1') };
    expect(await coverageOf([fieldAc(1, fields)], outside)).toMatchObject({ built: [], named: ['AC-1'] });
  });

  test('gebouwd-zonder-nummer/AC-31: a path on disk that is not in the file list of the tree does not count', async () => {
    const { acCoverage } = await load();
    const files: Record<string, string> = {
      [SAMPLE]: specText('goedgekeurd', 'sample', TWO),
      [OWN]: testText('sample/AC-1', 'sample/AC-3'),
      [ELSEWHERE]: testText('sample/AC-1'),
    };
    const tree: Boom = { files: [SAMPLE, ELSEWHERE], read: (path) => files[path] ?? null };
    expect(acCoverage(tree).get(SAMPLE)).toMatchObject({ stand: 'niet', built: [], named: ['AC-1'] });
  });

  test('gebouwd-zonder-nummer/AC-31: the field may be on a continuation line, also with CRLF; a field outside the item is not of the AC', async () => {
    const continuation = [ac('sample', 1), `  Test:\n  \`${OWN}\``];
    const files = { [OWN]: testText('sample/AC-9'), [ELSEWHERE]: testText('sample/AC-1') };
    expect(await coverageOf(continuation, files)).toMatchObject({ built: [], named: ['AC-1'] });
    const crlf = continuation.join('\n').split('\n').join('\r\n');
    expect(await coverageOf([crlf], files), 'CRLF').toMatchObject({ built: [], named: ['AC-1'] });
    const outside = [ac('sample', 1), '', `The rest is proven elsewhere. Test: \`${OWN}\``];
    expect(await coverageOf(outside, files), 'outside the item').toMatchObject({ built: ['AC-1'] });
  });

  test('gebouwd-zonder-nummer/AC-31: the field of another item, of a suffixed AC or of a cross-reference does not count for this AC', async () => {
    const lines = [
      fieldAc(5, `Test: \`${OWN}\``),
      acRaw('sample', 'AC-5b', `Given something. Test: \`${ELSEWHERE}\``),
      acRaw('foreign', 'AC-5', `Cross-reference. Test: \`${ELSEWHERE}\``),
    ];
    const coverage = await coverageOf(lines, {
      [OWN]: testText('sample/AC-5b'),
      [ELSEWHERE]: testText('sample/AC-5'),
    });
    expect(coverage).toMatchObject({ built: [], named: ['AC-5', 'AC-5b'], living: ['AC-5', 'AC-5b'] });
  });

  test('gebouwd-zonder-nummer/AC-31: a withdrawn AC is not in genoemd', async () => {
    const lines = [fieldAc(1, `Test: \`${OWN}\``), ac('sample', 2, 'Vervallen door ADR 0100 (reason). Was: two.')];
    const coverage = await coverageOf(lines, {
      [ADR_TEMPLATE]: adr('geaccepteerd'),
      [OWN]: testText('sample/AC-1', 'sample/AC-2'),
    });
    expect(coverage).toMatchObject({ built: ['AC-1'], named: ['AC-1'], living: ['AC-1'] });
  });

  test('gebouwd-zonder-nummer/AC-31: feiten specs counts an AC that only another test file names as not built', () => {
    const map = 'docs/template/specs';
    const files: Record<string, string> = {
      [SAMPLE]: specText('goedgekeurd', 'sample', TWO),
      [OWN]: testText('sample/AC-1'),
      [ELSEWHERE]: testText('sample/AC-3'),
    };
    const reader = {
      read: (path: string) => files[path] ?? null,
      list: (asked: string) => (asked === map ? ['sample-spec.md'] : []),
      boom: () => boom(files),
    };
    expect(specs(reader, map)).toStrictEqual([
      { spec: 'sample-spec.md', status: 'deels 1/2', stand: 'deels', built: 1, living: 2 },
    ]);
  });
});

describe('AC-16: gebouwd and genoemd do not depend on the owner status', () => {
  test.each(['voorstel', 'goedgekeurd', 'vervallen'])(
    'gebouwd-zonder-nummer/AC-16: status %s gives the same gebouwd, genoemd and levend',
    async (status) => {
      const lines = [1, 2, 3].map((n) => fieldAc(n, `Test: \`${OWN}\``));
      const files = { [OWN]: testText('sample/AC-1'), [ELSEWHERE]: testText('sample/AC-2') };
      expect(await coverageOf(lines, files, status)).toMatchObject({
        stand: status === 'goedgekeurd' ? 'deels' : 'niet',
        built: ['AC-1'],
        named: ['AC-1', 'AC-2'],
        living: ['AC-1', 'AC-2', 'AC-3'],
      });
    },
  );
});

describe('AC-30: a suffixed AC is built only by a test file that counts for it', () => {
  test('gebouwd-zonder-nummer/AC-30: AC-5b named outside its Test: field is not built, inside it is', async () => {
    const lines = [fieldAc(5, `Test: \`${OWN}\``), acRaw('sample', 'AC-5b', `Given something. Test: \`${OWN}\``)];
    const outside = { [OWN]: testText('sample/AC-5'), [ELSEWHERE]: testText('sample/AC-5b') };
    expect(await coverageOf(lines, outside)).toMatchObject({ built: ['AC-5'], named: ['AC-5', 'AC-5b'] });
    const inside = { [OWN]: testText('sample/AC-5b') };
    expect(await coverageOf(lines, inside)).toMatchObject({ built: ['AC-5b'], named: ['AC-5b'] });
  });
});

describe('AC-32: which Test: field counts', () => {
  /** The field's own file exists but only another test file names the id. */
  const elsewhere = { [OWN]: testText('sample/AC-9'), [ELSEWHERE]: testText('sample/AC-1') };
  const B = 'test/b.test.ts';

  test.each([
    ['Test:', `Test: \`${OWN}\``],
    ['Toets:', `Toets: \`${OWN}\``],
    ['(new)', `Test: \`${OWN}\` (new)`],
    ['(nieuw)', `Toets: \`${OWN}\` (nieuw)`],
    ['(nieuw) on the next line', `Toets: \`${OWN}\`\n  (nieuw)`],
  ])('gebouwd-zonder-nummer/AC-32: a field counts: %s', async (_name, fields) => {
    expect(await coverageOf([fieldAc(1, fields)], elsewhere)).toMatchObject({ built: [], named: ['AC-1'] });
    expect(await coverageOf([fieldAc(1, fields)], { [OWN]: testText('sample/AC-1') })).toMatchObject({
      built: ['AC-1'],
    });
  });

  const MARKED: [string, string][] = [
    ['(withdrawn)', `Test: \`${OWN}\` (withdrawn)`],
    ['(vervallen)', `Toets: \`${OWN}\` (vervallen)`],
    ['(example)', `Test: \`${OWN}\` (example)`],
    ['(voorbeeld) on the next line', `Toets: \`${OWN}\`\n  (voorbeeld)`],
  ];
  const WITHOUT_VALID_PATH: [string, string][] = [
    ['a placeholder', 'Test: `test/<name>.test.ts`'],
    ['a command', 'Test: `pnpm test:unit`'],
    ['a bare directory', 'Test: `test/`'],
    ['a file that is no test file', 'Test: `src/sample.ts`'],
    ['the label as code', `The label \`Test:\` stands before \`${OWN}\`.`],
    ['no field', 'No path here.'],
  ];

  // With only valid paths that are marked withdrawn or example the AC has no test left: nothing builds it.
  test.each([
    ...MARKED,
    ['two marked paths', `Test: \`${OWN}\` (withdrawn) and Test: \`${B}\` (example)`],
    ['a marked path next to a placeholder', `Test: \`${OWN}\` (withdrawn) and Test: \`test/<name>.test.ts\``],
  ])(
    'gebouwd-zonder-nummer/AC-32: with only marked valid paths no test file builds the AC: %s',
    async (_name, fields) => {
      const notBuilt = { stand: 'niet', built: [], named: ['AC-1'], living: ['AC-1'] };
      expect(await coverageOf([fieldAc(1, fields)], elsewhere)).toMatchObject(notBuilt);
      expect(
        await coverageOf([fieldAc(1, fields)], { [OWN]: testText('sample/AC-1') }),
        'the marked file itself names the id',
      ).toMatchObject(notBuilt);
    },
  );

  test('gebouwd-zonder-nummer/AC-32: a marked path in one item and no path in another item with the same id: not built', async () => {
    const lines = [fieldAc(1, `Test: \`${OWN}\` (withdrawn)`), acRaw('sample-spec', 'AC-1', 'No path here.')];
    expect(await coverageOf(lines, elsewhere)).toMatchObject({ built: [], named: ['AC-1'] });
  });

  // Without a path of the valid form, marked or not, any test file builds the AC.
  test.each([...WITHOUT_VALID_PATH, ['a marked command', 'Test: `pnpm test:unit` (withdrawn)']])(
    'gebouwd-zonder-nummer/AC-32: without a valid path any test file builds the AC: %s',
    async (_name, fields) => {
      expect(await coverageOf([fieldAc(1, fields)], elsewhere)).toMatchObject({ built: ['AC-1'], named: ['AC-1'] });
    },
  );

  test.each([...MARKED, ...WITHOUT_VALID_PATH])(
    'gebouwd-zonder-nummer/AC-32: next to a field that counts it adds nothing: %s',
    async (_name, fields) => {
      const lines = [fieldAc(1, `${fields} Test: \`${B}\``)];
      const files = { [OWN]: testText('sample/AC-1'), 'src/sample.ts': '// sample/AC-1\n' };
      expect(await coverageOf(lines, { ...files, [B]: testText('sample/AC-9') })).toMatchObject({
        built: [],
        named: ['AC-1'],
      });
      expect(await coverageOf(lines, { [B]: testText('sample/AC-1') })).toMatchObject({ built: ['AC-1'] });
    },
  );

  test('gebouwd-zonder-nummer/AC-32: only the path directly after its own label is a field', async () => {
    const onlyB = { [OWN]: testText('sample/AC-9'), [B]: testText('sample/AC-1') };
    for (const fields of [`Test: \`${OWN}\`, \`${B}\``, `Test: \`${OWN}\` and \`${B}\``]) {
      expect(await coverageOf([fieldAc(1, fields)], onlyB), fields).toMatchObject({ built: [], named: ['AC-1'] });
      expect(await coverageOf([fieldAc(1, fields)], { [OWN]: testText('sample/AC-1') }), fields).toMatchObject({
        built: ['AC-1'],
      });
    }
    const both = [fieldAc(1, `Test: \`${OWN}\` Test: \`${B}\``)];
    expect(await coverageOf(both, onlyB)).toMatchObject({ built: ['AC-1'], named: ['AC-1'] });
  });

  test('gebouwd-zonder-nummer/AC-32: the same id in two items: the fields of both count', async () => {
    const lines = [
      fieldAc(1, `Test: \`${OWN}\``),
      acRaw('sample-spec', 'AC-1', `Given something else. Test: \`${B}\``),
    ];
    for (const path of [OWN, B])
      expect(await coverageOf(lines, { [path]: testText('sample/AC-1') }), path).toMatchObject({
        built: ['AC-1'],
        named: ['AC-1'],
        living: ['AC-1'],
      });
    expect(await coverageOf(lines, { [ELSEWHERE]: testText('sample/AC-1') })).toMatchObject({
      built: [],
      named: ['AC-1'],
    });
  });
});

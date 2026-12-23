import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, test } from 'vitest';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';
import { acIds, documentInfo } from '../../rails/hooks/lib/document-state.mjs';
import { docsViolations, heelWoord, SPEC_BESTAND, TESTBESTAND } from '../../scripts/kit/check-docs.mjs';
import { lezerSecties, specs } from '../../scripts/kit/feiten-secties.mjs';
import { acItems } from '../../scripts/kit/ac-toets.mjs';
import { acItem, acTekstViolations } from '../../scripts/kit/ac-tekst.mjs';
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
  bestanden: readonly string[];
  lees: (pad: string) => string | null;
}
interface Dekking {
  eigenaar: string | undefined;
  stand: string;
  gebouwd: string[];
  genoemd: string[];
  levend: string[];
}
interface AcDekkingModule {
  eigenaarStatus: (text: string) => string | undefined;
  gebouwdRegel: (text: string) => string | null;
  dekkingVanSpec: (spec: { file: string; text: string }, boom: Boom) => Dekking;
  acDekking: (boom: Boom) => Map<string, Dekking>;
}

/** Loads rails/hooks/lib/ac-dekking.mjs; a missing module or function is a failed assertion, not an import error. */
async function laad(): Promise<AcDekkingModule> {
  expect(existsSync(MODULE), 'rails/hooks/lib/ac-dekking.mjs does not exist: the developer builds it (ADR 0104)').toBe(
    true,
  );
  const mod = unsafeCast<Record<string, unknown>>(
    await import(pathToFileURL(MODULE).href),
    'dynamic import; the shape is in AcDekkingModule',
  );
  for (const naam of ['eigenaarStatus', 'gebouwdRegel', 'dekkingVanSpec', 'acDekking'])
    expect(typeof mod[naam], `ac-dekking.mjs does not export ${naam}`).toBe('function');
  return unsafeCast<AcDekkingModule>(mod, 'shape checked above');
}

function boom(files: Record<string, string>): Boom {
  return { bestanden: Object.keys(files), lees: (pad) => files[pad] ?? null };
}

// --- fixtures ------------------------------------------------------------------------------------------------------------

const ADR_TEMPLATE = 'docs/template/adr/0100-proces.md';
const adr = (status: string) => `# 0100 — Proces\n\nStatus: ${status}\n`;

function specTekst(status: string, namespace: string, regels: string[]): string {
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
    ...regels,
    '',
  ].join('\n');
}

const ac = (namespace: string, n: number, tekst = 'Given something, then something.') =>
  `- **${namespace}/AC-${String(n)}** — ${tekst}`;
const testTekst = (...ids: string[]) => ids.map((id) => `test('${id}: does something', () => {});\n`).join('');

const specPad = (naam: string) => `docs/template/specs/${naam}.md`;

// --- shared parts ----------------------------------------------------------------------------------------------------

describe('rails/hooks/lib/ac-dekking.mjs: pure and shared with check-docs', () => {
  test('gebouwd-zonder-nummer/AC-16: the module imports nothing from node:fs, node:child_process or scripts/kit', () => {
    expect(existsSync(MODULE), 'rails/hooks/lib/ac-dekking.mjs does not exist').toBe(true);
    const bron = readFileSync(MODULE, 'utf8');
    const specificaties = [...bron.matchAll(/(?:from\s+|import\s*\(\s*|import\s+)['"]([^'"]+)['"]/g)].map(
      (treffer) => treffer[1] ?? '',
    );
    const verboden = specificaties.filter((naam) => /^(?:node:)?(?:fs|child_process)(?:\/|$)|scripts\/kit/.test(naam));
    expect(verboden).toStrictEqual([]);
  });

  test('gebouwd-zonder-nummer/AC-16: TESTBESTAND, SPEC_BESTAND and heelWoord move and check-docs exports them again', async () => {
    const mod = unsafeCast<Record<string, unknown>>(await laad(), 'the module is loaded');
    expect(mod['TESTBESTAND']).toBe(TESTBESTAND);
    expect(mod['SPEC_BESTAND']).toBe(SPEC_BESTAND);
    expect(mod['heelWoord']).toBe(heelWoord);
  });
});

// --- AC-5: the withdrawn form ----------------------------------------------------------------------------------------

describe('AC-5: an AC in the withdrawn form is not in levend', () => {
  const regels = (nummer: string, tekst = `Vervallen door ADR ${nummer} (reason). Was: Given something.`) => [
    ac('v', 1),
    `- **v/AC-2** — ${tekst}`,
  ];

  test('gebouwd-zonder-nummer/AC-5: an accepted ADR in the directory next to the spec directory, for template and app', async () => {
    const { dekkingVanSpec } = await laad();
    const gevallen: [string, string][] = [
      ['docs/template/specs/v.md', 'docs/template/adr/0100-proces.md'],
      ['docs/specs/v.md', 'docs/adr/0100-proces.md'],
    ];
    for (const [file, adrPad] of gevallen) {
      const text = specTekst('goedgekeurd', 'v', regels('0100'));
      const tree = boom({ [file]: text, [adrPad]: adr('geaccepteerd'), 'test/v.test.ts': testTekst('v/AC-1') });
      const dekking = dekkingVanSpec({ file, text }, tree);
      expect(dekking.levend, file).toStrictEqual(['AC-1']);
      expect(dekking.gebouwd, file).toStrictEqual(['AC-1']);
      expect(dekking.stand, file).toBe('gebouwd');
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
  ])('gebouwd-zonder-nummer/AC-5: %s keeps the AC alive', async (_naam, adrs, nummer) => {
    const { dekkingVanSpec } = await laad();
    const file = specPad('v');
    const text = specTekst('goedgekeurd', 'v', regels(nummer));
    const dekking = dekkingVanSpec({ file, text }, boom({ [file]: text, ...adrs }));
    expect(dekking.levend).toStrictEqual(['AC-1', 'AC-2']);
    expect(dekking.gebouwd).toStrictEqual([]);
  });

  test('gebouwd-zonder-nummer/AC-5: "Vervallen door ADR" elsewhere in the text than right after the dash is no withdrawn form', async () => {
    const { dekkingVanSpec } = await laad();
    const file = specPad('v');
    const elders = [
      ac('v', 1),
      '- **v/AC-2** — Given something. Vervallen door ADR 0100 (too late).',
      '- **v/AC-3** — **Vervallen door ADR 0100**',
      '  - **v/AC-4** — Vervallen door ADR 0100 (indented is no item).',
    ];
    const text = specTekst('goedgekeurd', 'v', elders);
    const dekking = dekkingVanSpec({ file, text }, boom({ [file]: text, [ADR_TEMPLATE]: adr('geaccepteerd') }));
    expect(dekking.levend).toStrictEqual(['AC-1', 'AC-2', 'AC-3']);
  });
});

// --- AC-16: acDekking ------------------------------------------------------------------------------------------------------

describe('AC-16: acDekking per spec', () => {
  const tweeAcs = (ns: string) => [ac(ns, 1), ac(ns, 2)];
  const bomen = (): Record<string, string> => ({
    [specPad('vol')]: specTekst('goedgekeurd', 'vol', tweeAcs('vol')),
    [specPad('half')]: specTekst('goedgekeurd', 'half', tweeAcs('half')),
    [specPad('leeg')]: specTekst('goedgekeurd', 'leeg', tweeAcs('leeg')),
    [specPad('voorstel')]: specTekst('voorstel', 'voorstel', tweeAcs('voorstel')),
    [specPad('verval')]: specTekst('vervallen', 'verval', tweeAcs('verval')),
    'test/dekking.test.ts': testTekst(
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
    const { acDekking } = await laad();
    const kaart = acDekking(boom(bomen()));
    expect(kaart.get(specPad('vol'))).toMatchObject({
      eigenaar: 'goedgekeurd',
      stand: 'gebouwd',
      gebouwd: ['AC-1', 'AC-2'],
      levend: ['AC-1', 'AC-2'],
    });
    expect(kaart.get(specPad('half'))).toMatchObject({ stand: 'deels', gebouwd: ['AC-1'], levend: ['AC-1', 'AC-2'] });
    expect(kaart.get(specPad('leeg'))).toMatchObject({ stand: 'niet', gebouwd: [], levend: ['AC-1', 'AC-2'] });
  });

  test('gebouwd-zonder-nummer/AC-16: proposed and withdrawn with tests for every AC: stand niet, the same gebouwd and levend as with approved', async () => {
    const { acDekking } = await laad();
    const kaart = acDekking(boom(bomen()));
    for (const naam of ['voorstel', 'verval'])
      expect(kaart.get(specPad(naam)), naam).toMatchObject({
        stand: 'niet',
        gebouwd: ['AC-1', 'AC-2'],
        levend: ['AC-1', 'AC-2'],
      });
    expect(kaart.get(specPad('voorstel'))?.eigenaar).toBe('voorstel');
    expect(kaart.get(specPad('verval'))?.eigenaar).toBe('vervallen');
  });

  test('gebouwd-zonder-nummer/AC-16: approved without ACs or with only withdrawn ACs: stand niet, 0/0 (OV-9)', async () => {
    const { acDekking } = await laad();
    const vervallen = [
      '- **alle/AC-1** — Vervallen door ADR 0100 (reason). Was: one.',
      '- **alle/AC-2** — Vervallen door ADR 0100 (reason). Was: two.',
    ];
    const kaart = acDekking(
      boom({
        [specPad('geen')]: specTekst('goedgekeurd', 'geen', []),
        [specPad('alle')]: specTekst('goedgekeurd', 'alle', vervallen),
        [ADR_TEMPLATE]: adr('geaccepteerd'),
        'test/x.test.ts': testTekst('geen/AC-1'),
      }),
    );
    for (const naam of ['geen', 'alle'])
      expect(kaart.get(specPad(naam)), naam).toMatchObject({ stand: 'niet', gebouwd: [], levend: [] });
  });

  test('gebouwd-zonder-nummer/AC-16: acDekking takes only spec files and no _ files or other directories', async () => {
    const { acDekking } = await laad();
    const kaart = acDekking(
      boom({
        [specPad('echt')]: specTekst('goedgekeurd', 'echt', [ac('echt', 1)]),
        'docs/template/specs/_sjabloon.md': specTekst('goedgekeurd', 'sjabloon', [ac('sjabloon', 1)]),
        'docs/anders/spec.md': specTekst('goedgekeurd', 'anders', [ac('anders', 1)]),
      }),
    );
    expect([...kaart.keys()]).toStrictEqual([specPad('echt')]);
  });

  test('gebouwd-zonder-nummer/AC-16: a test file counts with <namespace>/AC-n or <specnaam>/AC-n as a whole word; a loose AC-n, andere/<namespace>/AC-n and a non-test file do not', async () => {
    const { acDekking } = await laad();
    const regels = [ac('mijn', 1), ac('mijn', 2), ac('mijn', 3), ac('mijn', 4), ac('mijn', 5)];
    const kaart = acDekking(
      boom({
        'docs/template/specs/mijn-spec.md': specTekst('goedgekeurd', 'mijn', [
          ...regels,
          '',
          'See also andere-spec/AC-7 for the follow-up.',
        ]),
        'test/namespace.test.ts': testTekst('mijn/AC-1'),
        'test/specnaam.test.ts': testTekst('mijn-spec/AC-2'),
        'test/los.test.ts':
          "test('AC-3: loose id with mijn and mijn-spec next to it', () => {});\n// andere/mijn/AC-3\n// x.mijn/AC-3\n",
        'src/notitie.ts': '// mijn/AC-4 is only in a non-test file\n',
        'docs/notitie.md': 'mijn/AC-4 and mijn-spec/AC-4\n',
        'test/lang.test.ts': testTekst('mijn/AC-50'),
      }),
    );
    expect(kaart.get('docs/template/specs/mijn-spec.md')).toMatchObject({
      stand: 'deels',
      gebouwd: ['AC-1', 'AC-2'],
      levend: ['AC-1', 'AC-2', 'AC-3', 'AC-4', 'AC-5'],
    });
  });

  test('gebouwd-zonder-nummer/AC-16: a cross-reference andere-spec/AC-n is no own AC, and a test for it covers the other spec', async () => {
    const { acDekking } = await laad();
    const kaart = acDekking(
      boom({
        [specPad('eigen')]: specTekst('goedgekeurd', 'eigen', [
          ac('eigen', 1),
          '- **andere/AC-7** — Cross-reference, no own AC.',
          '',
          'See `andere-spec/AC-7`.',
        ]),
        [specPad('andere-spec')]: specTekst('goedgekeurd', 'andere', [ac('andere', 7)]),
        'test/x.test.ts': testTekst('eigen/AC-1', 'andere-spec/AC-7'),
      }),
    );
    expect(kaart.get(specPad('eigen'))).toMatchObject({ stand: 'gebouwd', gebouwd: ['AC-1'], levend: ['AC-1'] });
    expect(kaart.get(specPad('andere-spec'))).toMatchObject({ stand: 'gebouwd', gebouwd: ['AC-7'], levend: ['AC-7'] });
  });

  test('gebouwd-zonder-nummer/AC-16: AC ids are in ascending numeric order, also at AC-10 and higher', async () => {
    const { acDekking } = await laad();
    const kaart = acDekking(
      boom({
        [specPad('n')]: specTekst('goedgekeurd', 'n', [ac('n', 10), ac('n', 2), ac('n', 1)]),
        'test/n.test.ts': testTekst('n/AC-10', 'n/AC-2'),
      }),
    );
    expect(kaart.get(specPad('n'))).toMatchObject({
      stand: 'deels',
      gebouwd: ['AC-2', 'AC-10'],
      levend: ['AC-1', 'AC-2', 'AC-10'],
    });
  });
});

// --- AC-17: gebouwd is an old form of goedgekeurd --------------------------------------------------------------------

describe('AC-17: an existing status: gebouwd reads as goedgekeurd', () => {
  const REGELS = ['status: gebouwd', 'status: gebouwd # #12', 'status: gebouwd # another comment'];

  test.each(REGELS)('gebouwd-zonder-nummer/AC-17: eigenaarStatus and gebouwdRegel read "%s"', async (regel) => {
    const { eigenaarStatus, gebouwdRegel } = await laad();
    const tekst = `---\n${regel}\nnamespace: x\n---\n\n# X\n`;
    expect(eigenaarStatus(tekst)).toBe('goedgekeurd');
    expect(gebouwdRegel(tekst)).toBe(regel);
  });

  test('gebouwd-zonder-nummer/AC-17: eigenaarStatus keeps the three owner statuses, gebouwdRegel is then null', async () => {
    const { eigenaarStatus, gebouwdRegel } = await laad();
    for (const status of ['voorstel', 'goedgekeurd', 'vervallen', 'goedgekeurd # #12']) {
      const tekst = `---\nstatus: ${status}\nnamespace: x\n---\n\n# X\n`;
      expect(eigenaarStatus(tekst), status).toBe(status.split(' ')[0]);
      expect(gebouwdRegel(tekst), status).toBeNull();
    }
    expect(eigenaarStatus('# Without a header\n')).toBeUndefined();
  });

  test.each(['docs/specs/demo.md', 'docs/template/specs/demo.md'])(
    'gebouwd-zonder-nummer/AC-17: documentInfo gives %s with an old built line the status goedgekeurd',
    (file) => {
      for (const regel of REGELS) {
        const tekst = `---\n${regel}\nnamespace: demo\n---\n\n# Demo\n`;
        expect(documentInfo(file, tekst)?.status, regel).toBe('goedgekeurd');
      }
    },
  );

  test('gebouwd-zonder-nummer/AC-17: the marker (not yet built) does not change the derivation: with a test built, without not', async () => {
    const { dekkingVanSpec } = await laad();
    const file = specPad('m');
    const text = specTekst('gebouwd # #12', 'm', [
      ac('m', 1),
      '- **m/AC-2** (nog niet gebouwd) — Given more, then more.',
    ]);
    const met = dekkingVanSpec({ file, text }, boom({ [file]: text, 'test/m.test.ts': testTekst('m/AC-1', 'm/AC-2') }));
    expect(met).toMatchObject({
      eigenaar: 'goedgekeurd',
      stand: 'gebouwd',
      gebouwd: ['AC-1', 'AC-2'],
      levend: ['AC-1', 'AC-2'],
    });
    const zonder = dekkingVanSpec({ file, text }, boom({ [file]: text, 'test/m.test.ts': testTekst('m/AC-1') }));
    expect(zonder).toMatchObject({ stand: 'deels', gebouwd: ['AC-1'], levend: ['AC-1', 'AC-2'] });
  });

  test('gebouwd-zonder-nummer/AC-17: check:docs reads the old line as approved: without tests no dead-path message, with full coverage there is one', async () => {
    for (const map of ['docs/specs', 'docs/template/specs']) {
      const file = `${map}/oud.md`;
      const tekst = specTekst('gebouwd # #12', 'oud', [ac('oud', 1), '', 'See `scripts/kit/weg.mjs`.']);
      const zonderTest = await doodPaden({ [file]: tekst });
      expect(zonderTest, `${file} without a test`).toStrictEqual([]);
      const metTest = await doodPaden({ [file]: tekst, 'test/oud.test.ts': testTekst('oud/AC-1') });
      expect(metTest, `${file} with a test`).toStrictEqual([`docs:${file}:dood-pad:scripts/kit/weg.mjs`]);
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
  const alles = { 'package.json': JSON.stringify({ scripts: {} }), 'scripts/kit/bestaat.mjs': '', ...files };
  for (const [bestand, inhoud] of Object.entries(alles)) {
    mkdirSync(path.dirname(path.join(root, bestand)), { recursive: true });
    writeFileSync(path.join(root, bestand), inhoud);
  }
  execFileSync('git', ['init', '-q'], { cwd: root });
  execFileSync('git', ['add', '-A'], { cwd: root });
  return root;
}

async function sleutels(files: Record<string, string>, deel: string): Promise<string[]> {
  const violations = await docsViolations(repo(files));
  return violations.map(({ key }) => key).filter((key) => key.includes(deel));
}
const doodPaden = (files: Record<string, string>) => sleutels(files, ':dood-pad:');

const DOOD = 'scripts/kit/weg.mjs';
const DEMO = 'docs/template/specs/demo.md';
const DOOD_KEY = `docs:${DEMO}:dood-pad:${DOOD}`;
const TEST_DEMO = { 'test/demo.test.ts': testTekst('demo/AC-1') };

/** An approved spec with AC-1 (tested) and a line of prose outside any AC item. */
function metProza(prozaRegels: string[], status = 'goedgekeurd', extra: Record<string, string> = TEST_DEMO) {
  return { [DEMO]: specTekst(status, 'demo', [ac('demo', 1), '', ...prozaRegels]), ...extra };
}

describe('AC-6 (rewritten): the markers (vervallen), (nieuw) and (voorbeeld) for a spec with a built AC', () => {
  test.each(['(vervallen)', '(nieuw)', '(voorbeeld)'])(
    'gebouwd-zonder-nummer/AC-6: %s right after the path, also after whitespace or one line break: no message',
    async (markering) => {
      // Control: without the marker the check does report (the spec has a built AC).
      expect(await doodPaden(metProza([`See \`${DOOD}\`.`]))).toStrictEqual([DOOD_KEY]);
      for (const vorm of [`\`${DOOD}\` ${markering}.`, `\`${DOOD}\`\t${markering}.`, `\`${DOOD}\`\n  ${markering}.`])
        expect(await doodPaden(metProza([`See ${vorm}`])), JSON.stringify(vorm)).toStrictEqual([]);
    },
  );

  test('gebouwd-zonder-nummer/AC-6: with another word in between, or an empty line in between, there is a message', async () => {
    const vormen = [
      `\`${DOOD}\` is (vervallen).`,
      `\`${DOOD}\` still (nieuw)`,
      `\`${DOOD}\`\n\n(vervallen)`,
      `\`${DOOD}\` (other)`,
    ];
    for (const vorm of vormen)
      expect(await doodPaden(metProza([`See ${vorm}`])), JSON.stringify(vorm)).toStrictEqual([DOOD_KEY]);
  });

  test('gebouwd-zonder-nummer/AC-6: the message names the path and the demand for a marker', async () => {
    const violations = await docsViolations(repo(metProza([`See \`${DOOD}\`.`])));
    const melding = violations.find(({ key }) => key === DOOD_KEY);
    expect(melding, 'a message for the dead path').toBeDefined();
    expect(melding?.message).toContain(DOOD);
    expect(melding?.message).toContain('(new)');
  });
});

describe('AC-22: rule 14 checks every spec with at least one built AC, except the list item of an unbuilt AC', () => {
  const tweeAcs = (extra: string[]) => ({
    [DEMO]: specTekst('goedgekeurd', 'demo', [ac('demo', 1), ...extra]),
    ...TEST_DEMO,
  });

  test('gebouwd-zonder-nummer/AC-22: a dead path outside the list item of an unbuilt AC is reported, also for a partly built spec', async () => {
    const deels = {
      [DEMO]: specTekst('goedgekeurd', 'demo', [ac('demo', 1), ac('demo', 2), '', `See \`${DOOD}\`.`]),
      ...TEST_DEMO,
    };
    expect(await doodPaden(deels)).toStrictEqual([DOOD_KEY]);
    expect(await doodPaden(metProza([`See \`${DOOD}\`.`]))).toStrictEqual([DOOD_KEY]);
  });

  test('gebouwd-zonder-nummer/AC-22: a dead path in a built AC item itself is reported', async () => {
    const bestanden = {
      [DEMO]: specTekst('goedgekeurd', 'demo', [ac('demo', 1, `Given \`${DOOD}\`, then something.`), ac('demo', 2)]),
      ...TEST_DEMO,
    };
    expect(await doodPaden(bestanden)).toStrictEqual([DOOD_KEY]);
  });

  test('gebouwd-zonder-nummer/AC-22: a path inside the list item of an unbuilt AC gives no message (also on a continuation line and in an indented sub-bullet)', async () => {
    const item = [
      ac('demo', 2, `The check reports \`${DOOD}\` and`),
      `  \`test/weg.test.ts\` proves it:`,
      `  - \`src/weg.ts\` gives exit 1;`,
    ];
    expect(await doodPaden(tweeAcs(item))).toStrictEqual([]);
    // Control: the same paths after the end of the item (empty line) do count.
    const na = tweeAcs([ac('demo', 2), '', `Then \`${DOOD}\`.`]);
    expect(await doodPaden(na)).toStrictEqual([DOOD_KEY]);
  });

  test('gebouwd-zonder-nummer/AC-22: the item of an unbuilt AC ends at an empty line or a line with - or #', async () => {
    const volgendItem = [ac('demo', 2, 'Without a test.'), `- Loose point with \`${DOOD}\`.`];
    const metKop = [ac('demo', 2, 'Without a test.'), `# Heading with \`${DOOD}\``];
    expect(await doodPaden(tweeAcs(volgendItem))).toStrictEqual([DOOD_KEY]);
    expect(await doodPaden(tweeAcs(metKop))).toStrictEqual([DOOD_KEY]);
  });

  test('gebouwd-zonder-nummer/AC-22: a spec with stand niet does not run the dead-path check (without tests, proposed or withdrawn)', async () => {
    // Control: the same text with a built AC does report.
    expect(await doodPaden(metProza([`See \`${DOOD}\`.`]))).toStrictEqual([DOOD_KEY]);
    expect(await doodPaden(metProza([`See \`${DOOD}\`.`], 'goedgekeurd', {}))).toStrictEqual([]);
    expect(await doodPaden(metProza([`See \`${DOOD}\`.`], 'voorstel'))).toStrictEqual([]);
    expect(await doodPaden(metProza([`See \`${DOOD}\`.`], 'vervallen'))).toStrictEqual([]);
  });

  // Rule 14 reads `genoemd`, so AC-31 adds and removes no baseline key.
  test('gebouwd-zonder-nummer/AC-22: an AC that only a file outside its Test: field names gives the same keys as a built AC', async () => {
    const regels = [
      ac('demo', 1, `Given \`${DOOD}\`, then something. Test: \`test/demo.test.ts\``),
      ac('demo', 2, 'Given `scripts/kit/later.mjs`, then something.'),
      '',
      'See `src/weg.ts`.',
    ];
    const zonder = {
      [DEMO]: specTekst('goedgekeurd', 'demo', regels),
      'test/demo.test.ts': testTekst('extra/AC-9'),
    };
    const buiten = { ...zonder, 'test/elders.test.ts': testTekst('demo/AC-1') };
    const verwacht = [`docs:${DEMO}:dood-pad:src/weg.ts`, DOOD_KEY];
    expect((await doodPaden(buiten)).sort()).toStrictEqual([...verwacht].sort());
    expect(await doodPaden(zonder), 'control: no test file names an AC').toStrictEqual([]);
  });
});

describe('AC-23: rule 7 (:vorm) checks "Kopieer de vorm van" as long as the spec is not fully built', () => {
  const VORM_KEY = `docs:${DEMO}:vorm`;
  const metVorm = (status: string, regels: string[], tests: Record<string, string> = TEST_DEMO) => ({
    [DEMO]: specTekst(status, 'demo', regels).replace(
      '## Hergebruik en UX',
      `## Kopieer de vorm van\n\n- \`scripts/kit/bestaat.mjs\`\n- \`${DOOD}\` (does not exist yet)\n\n## Hergebruik en UX`,
    ),
    ...tests,
  });
  const vorm = (bestanden: Record<string, string>) => sleutels(bestanden, ':vorm');

  test('gebouwd-zonder-nummer/AC-23: reported for proposed and approved with stand niet or deels, not for stand gebouwd (also an old built line with full coverage) or withdrawn', async () => {
    // Reported for voorstel and for goedgekeurd with state niet or deels.
    expect(await vorm(metVorm('voorstel', [ac('demo', 1)]))).toStrictEqual([VORM_KEY]);
    expect(await vorm(metVorm('goedgekeurd', [ac('demo', 1)], {}))).toStrictEqual([VORM_KEY]);
    expect(await vorm(metVorm('goedgekeurd', [ac('demo', 1), ac('demo', 2)]))).toStrictEqual([VORM_KEY]);
    // Control: the same spec without tests does report.
    expect(await vorm(metVorm('goedgekeurd', [ac('demo', 1)], {}))).toStrictEqual([VORM_KEY]);
    expect(await vorm(metVorm('goedgekeurd', [ac('demo', 1)]))).toStrictEqual([]);
    expect(await vorm(metVorm('gebouwd # #12', [ac('demo', 1)]))).toStrictEqual([]);
    expect(await vorm(metVorm('vervallen', [ac('demo', 1)]))).toStrictEqual([]);
  });

  test('gebouwd-zonder-nummer/AC-23: an old built line without full coverage counts as approved with stand niet or deels: reported', async () => {
    expect(await vorm(metVorm('gebouwd # #12', [ac('demo', 1)], {}))).toStrictEqual([VORM_KEY]);
    expect(await vorm(metVorm('gebouwd', [ac('demo', 1), ac('demo', 2)]))).toStrictEqual([VORM_KEY]);
  });

  // Rule 7 reads `genoemd`, so AC-31 adds and removes no baseline key.
  test('gebouwd-zonder-nummer/AC-23: not reported when a file outside the Test: fields names every live AC, reported when it names only some', async () => {
    const regels = [1, 2].map((n) => ac('demo', n, 'Given something. Test: `test/demo.test.ts`'));
    const elders = (...ids: string[]) => ({
      'test/demo.test.ts': testTekst('extra/AC-9'),
      'test/elders.test.ts': testTekst(...ids),
    });
    for (const status of ['goedgekeurd', 'gebouwd # #12'])
      expect(await vorm(metVorm(status, regels, elders('demo/AC-1', 'demo/AC-2'))), status).toStrictEqual([]);
    expect(await vorm(metVorm('goedgekeurd', regels, elders('demo/AC-1')))).toStrictEqual([VORM_KEY]);
  });
});

// --- AC-25: facts specs ----------------------------------------------------------------------------------------------

describe('AC-25: feiten specs shows the derived state', () => {
  const MAP = 'docs/template/specs';
  const bestanden: Record<string, string> = {
    [`${MAP}/a.md`]: specTekst('goedgekeurd', 'a', [ac('a', 1), ac('a', 2)]),
    [`${MAP}/b.md`]: specTekst('goedgekeurd', 'b', [ac('b', 1), ac('b', 2)]),
    [`${MAP}/c.md`]: specTekst('goedgekeurd', 'c', [ac('c', 1)]),
    [`${MAP}/d.md`]: specTekst('gebouwd # #5', 'd', [ac('d', 1)]),
    [`${MAP}/e.md`]: specTekst('voorstel', 'e', [ac('e', 1)]),
    [`${MAP}/f.md`]: specTekst('vervallen', 'f', [ac('f', 1)]),
    'test/stand.test.ts': testTekst('a/AC-1', 'a/AC-2', 'b/AC-1', 'd/AC-1', 'e/AC-1'),
  };
  const namen = ['a.md', 'b.md', 'c.md', 'd.md', 'e.md', 'f.md'];
  const lezerMet = (metBoom: boolean) => ({
    lees: (pad: string) => bestanden[pad] ?? null,
    lijst: (map: string) => (map === MAP ? namen : []),
    ...(metBoom ? { boom: () => boom(bestanden) } : {}),
  });

  function rij(uit: unknown, spec: string): unknown {
    expect(Array.isArray(uit), 'specs() gives a list').toBe(true);
    const lijst: unknown[] = Array.isArray(uit) ? uit : [];
    return lijst.find((item) => typeof item === 'object' && item !== null && Reflect.get(item, 'spec') === spec);
  }

  test('gebouwd-zonder-nummer/AC-25: specs(lezer, map) gives per spec { spec, status, stand, gebouwd, levend } with counts', () => {
    const uit: unknown = specs(lezerMet(true), MAP);
    expect(rij(uit, 'a.md')).toStrictEqual({
      spec: 'a.md',
      status: 'gebouwd',
      stand: 'gebouwd',
      gebouwd: 2,
      levend: 2,
    });
    expect(rij(uit, 'b.md')).toStrictEqual({
      spec: 'b.md',
      status: 'deels 1/2',
      stand: 'deels',
      gebouwd: 1,
      levend: 2,
    });
    expect(rij(uit, 'c.md')).toStrictEqual({
      spec: 'c.md',
      status: 'goedgekeurd',
      stand: 'niet',
      gebouwd: 0,
      levend: 1,
    });
    expect(rij(uit, 'd.md')).toStrictEqual({
      spec: 'd.md',
      status: 'gebouwd',
      stand: 'gebouwd',
      gebouwd: 1,
      levend: 1,
    });
    expect(rij(uit, 'e.md')).toStrictEqual({ spec: 'e.md', status: 'voorstel', stand: 'niet', gebouwd: 1, levend: 1 });
    expect(rij(uit, 'f.md')).toStrictEqual({ spec: 'f.md', status: 'vervallen', stand: 'niet', gebouwd: 0, levend: 1 });
  });

  test('gebouwd-zonder-nummer/AC-25: a reader without a tree gives every spec an empty gebouwd and stand niet', () => {
    const uit: unknown = specs(lezerMet(false), MAP);
    for (const naam of namen) expect(rij(uit, naam), naam).toMatchObject({ stand: 'niet', gebouwd: 0 });
    expect(rij(uit, 'a.md')).toMatchObject({ status: 'goedgekeurd' });
  });

  test('gebouwd-zonder-nummer/AC-25: the default list shows no spec with stand gebouwd and the count line counts per state; --alle shows everything', () => {
    const standaard: unknown = lezerSecties(lezerMet(true), { alle: false }).specs();
    expect(standaard).toMatchObject({
      'docs/template/specs/': [
        { spec: 'b.md', status: 'deels 1/2' },
        { spec: 'c.md', status: 'goedgekeurd' },
        { spec: 'e.md', status: 'voorstel' },
      ],
    });
    const overig: unknown =
      typeof standaard === 'object' && standaard !== null
        ? Reflect.get(standaard, 'overig docs/template/specs/')
        : null;
    expect(overig).toMatch(/2 gebouwd/);
    expect(overig).toMatch(/1 vervallen/);
    const alles: unknown = lezerSecties(lezerMet(true), { alle: true }).specs();
    const lijst: unknown =
      typeof alles === 'object' && alles !== null ? Reflect.get(alles, 'docs/template/specs/') : null;
    expect(Array.isArray(lijst) ? lijst.length : -1).toBe(6);
  });
});

// --- AC-30: AC ids with one lowercase letter suffix (`AC-5b`) ------------------------------------------------------------

const acRaw = (namespace: string, id: string, tekst = 'Given something, then something.') =>
  `- **${namespace}/${id}** — ${tekst}`;
const SUFFIX_ACS = [ac('n', 1), acRaw('n', 'AC-5'), acRaw('n', 'AC-5b'), ac('n', 10)];

describe('AC-30: an AC id with a letter suffix is one id', () => {
  test('gebouwd-zonder-nummer/AC-30: levend is AC-1, AC-5, AC-5b, AC-10 in natural order', async () => {
    const { dekkingVanSpec, acDekking } = await laad();
    const text = specTekst('goedgekeurd', 'n', SUFFIX_ACS);
    const tree = boom({ [specPad('n')]: text, 'test/n.test.ts': testTekst('n/AC-1') });
    expect(dekkingVanSpec({ file: specPad('n'), text }, tree).levend).toStrictEqual(['AC-1', 'AC-5', 'AC-5b', 'AC-10']);
    expect(acDekking(tree).get(specPad('n'))?.levend).toStrictEqual(['AC-1', 'AC-5', 'AC-5b', 'AC-10']);
  });

  test('gebouwd-zonder-nummer/AC-30: AC-5b is built exactly when a test file names <naam>/AC-5b', async () => {
    const { dekkingVanSpec } = await laad();
    const text = specTekst('goedgekeurd', 'n', SUFFIX_ACS);
    const bouw = (...ids: string[]) =>
      dekkingVanSpec({ file: specPad('n'), text }, boom({ [specPad('n')]: text, 'test/n.test.ts': testTekst(...ids) }));
    expect(bouw('n/AC-5b').gebouwd).toStrictEqual(['AC-5b']);
    expect(bouw('n/AC-5').gebouwd).toStrictEqual(['AC-5']);
    expect(bouw('n/AC-1a').gebouwd).toStrictEqual([]);
    expect(bouw('n/AC-1', 'n/AC-1a').gebouwd).toStrictEqual(['AC-1']);
  });

  test('gebouwd-zonder-nummer/AC-30: AC-5bc and AC-5B are no AC id', async () => {
    const { dekkingVanSpec } = await laad();
    const text = specTekst('goedgekeurd', 'n', [ac('n', 1), acRaw('n', 'AC-5bc'), acRaw('n', 'AC-5B')]);
    const tree = boom({ [specPad('n')]: text, 'test/n.test.ts': testTekst('n/AC-1', 'n/AC-5bc', 'n/AC-5B') });
    const dekking = dekkingVanSpec({ file: specPad('n'), text }, tree);
    expect(dekking.levend).toStrictEqual(['AC-1']);
    expect(dekking.gebouwd).toStrictEqual(['AC-1']);
  });

  test('gebouwd-zonder-nummer/AC-30: a test like app-thema/AC-5b builds AC-5b of a spec with namespace app-thema', async () => {
    const { dekkingVanSpec } = await laad();
    const file = specPad('thema-spec');
    const text = specTekst('goedgekeurd', 'app-thema', [ac('app-thema', 5), acRaw('app-thema', 'AC-5b')]);
    const e2e =
      "test('app-thema/AC-5b: with --density-control 2rem and --density-focus-ring 1px Button is 44 px high', async () => {});\n";
    const dekking = dekkingVanSpec({ file, text }, boom({ [file]: text, 'e2e/app-thema.spec.ts': e2e }));
    expect(dekking.levend).toStrictEqual(['AC-5', 'AC-5b']);
    expect(dekking.gebouwd).toStrictEqual(['AC-5b']);
  });

  test('gebouwd-zonder-nummer/AC-30: the withdrawn form of AC-5b removes exactly AC-5b from levend', async () => {
    const { dekkingVanSpec } = await laad();
    const text = specTekst('goedgekeurd', 'v', [
      ac('v', 1),
      acRaw('v', 'AC-5b', 'Vervallen door ADR 0100 (reason). Was: Given something.'),
    ]);
    const tree = boom({
      [specPad('v')]: text,
      [ADR_TEMPLATE]: adr('geaccepteerd'),
      'test/v.test.ts': testTekst('v/AC-1'),
    });
    const dekking = dekkingVanSpec({ file: specPad('v'), text }, tree);
    expect(dekking.levend).toStrictEqual(['AC-1']);
    expect(dekking.stand).toBe('gebouwd');
    // Control: with a proposed (not accepted) ADR the suffixed AC is not withdrawn, so it is alive.
    const open = boom({
      [specPad('v')]: text,
      [ADR_TEMPLATE]: adr('voorgesteld'),
      'test/v.test.ts': testTekst('v/AC-1'),
    });
    expect(dekkingVanSpec({ file: specPad('v'), text }, open).levend).toStrictEqual(['AC-1', 'AC-5b']);
  });

  test('gebouwd-zonder-nummer/AC-30: acIds returns AC-5b as one id, also with the marker', () => {
    const text = specTekst('voorstel', 'n', [
      acRaw('n', 'AC-5b'),
      acRaw('n', 'AC-7b').replace('** —', '** (nog niet gebouwd) —'),
    ]);
    const { alle, gemarkeerd } = acIds(text);
    expect([...alle]).toStrictEqual(['n/AC-5b', 'n/AC-7b']);
    expect([...gemarkeerd]).toStrictEqual(['n/AC-7b']);
  });

  test('gebouwd-zonder-nummer/AC-30: ac-toets acItems reads AC-5b as one id', () => {
    const tekst = `${acRaw('x', 'AC-5b')} Toets: \`test/x.test.ts\`\n`;
    expect(acItems(tekst, new Set(['x'])).map((item) => item.id)).toStrictEqual(['AC-5b']);
  });

  test('gebouwd-zonder-nummer/AC-30: the AC items of check-docs (dead path) read AC-5b: an unbuilt item is exempt', async () => {
    const tekst = specTekst('goedgekeurd', 'demo', [ac('demo', 1), acRaw('demo', 'AC-5b', `See \`${DOOD}\`.`)]);
    expect(await doodPaden({ [DEMO]: tekst, ...TEST_DEMO })).toStrictEqual([]);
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
    const bouwt = "test('xn/AC-5b: does something', () => {});\n";
    const bestand = 'docs/template/specs/x.md';
    const basis = boom({ [bestand]: specTxt, 'test/x.test.ts': bouwt });
    const nu = boom({ [bestand]: specTxt, 'test/x.test.ts': `// GEWIJZIGD (xn/AC-5b): also update.\n${bouwt}` });
    expect(acTekstViolations({ basis, nu, hernoemd: {} }).map((violation) => violation.key)).toStrictEqual([
      'docs:ac-tekst:x:AC-5b',
    ]);
  });

  test('gebouwd-zonder-nummer/AC-30: invariance-markdown counts n/AC-5b as one id in the ids bucket', () => {
    const verschil = bucketCompare('See n/AC-5b.', 'See n/AC-5c.');
    expect(verschil).toStrictEqual(['ids: -n/AC-5b +n/AC-5c']);
  });

  test('gebouwd-zonder-nummer/AC-30: language-detector masks n/AC-5b as an id, the rest stays English', () => {
    expect(isEnglish('The user opens the list and sees n/AC-5b in the overview.', [])).toBe(true);
  });
});

// --- AC-31 and AC-32: only a test file from the AC's own `Test:` field builds it ---------------------------------------

const EIGEN = 'test/sample.test.ts';
const ELDERS = 'test/elders.test.ts';
const SAMPLE = specPad('sample-spec');
const veldAc = (n: number, velden: string) => ac('sample', n, `Given something, then something. ${velden}`);

/** The coverage of one spec `sample-spec` (namespace `sample`) with these AC lines and these other files. */
async function dekkingVan(regels: string[], files: Record<string, string>, status = 'goedgekeurd'): Promise<Dekking> {
  const { acDekking } = await laad();
  const dekking = acDekking(boom({ [SAMPLE]: specTekst(status, 'sample', regels), ...files })).get(SAMPLE);
  expect(dekking, 'the spec is in the coverage').toBeDefined();
  return unsafeCast<Dekking>(dekking, 'defined, checked above');
}

describe('AC-31: gebouwd follows the Test: field of the AC, genoemd any test file', () => {
  const TWEE = [veldAc(1, `Test: \`${EIGEN}\``), veldAc(3, `Test: \`${EIGEN}\``)];

  // Lesson #1247: the real test of AC-3 is gone, a spec parser test elsewhere holds the id in a sample string.
  test('gebouwd-zonder-nummer/AC-31: lesson #1247: a sample string in another test file does not build the AC', async () => {
    const voorbeeld =
      "test('refuses an item without a path', () => {\n  expect(parse('- **sample/AC-3** — Text without a path.')).toEqual([]);\n});\n";
    const dekking = await dekkingVan(TWEE, { [EIGEN]: testTekst('sample/AC-1'), [ELDERS]: voorbeeld });
    expect(dekking).toMatchObject({
      stand: 'deels',
      gebouwd: ['AC-1'],
      genoemd: ['AC-1', 'AC-3'],
      levend: ['AC-1', 'AC-3'],
    });
  });

  test.each([
    ['a title', testTekst('sample/AC-3')],
    ['a title with the spec name', testTekst('sample-spec/AC-3')],
    ['a comment', '// See sample/AC-3 for the reason.\n'],
  ])('gebouwd-zonder-nummer/AC-31: %s in another test file only names the AC', async (_naam, inhoud) => {
    const dekking = await dekkingVan(TWEE, { [EIGEN]: testTekst('sample/AC-1'), [ELDERS]: inhoud });
    expect(dekking).toMatchObject({ gebouwd: ['AC-1'], genoemd: ['AC-1', 'AC-3'] });
  });

  test('gebouwd-zonder-nummer/AC-31: the file of the field builds the AC with the namespace or the spec name, also when another file names it too', async () => {
    const dekking = await dekkingVan(TWEE, {
      [EIGEN]: testTekst('sample/AC-1', 'sample-spec/AC-3'),
      [ELDERS]: testTekst('sample/AC-1'),
    });
    expect(dekking).toMatchObject({ stand: 'gebouwd', gebouwd: ['AC-1', 'AC-3'], genoemd: ['AC-1', 'AC-3'] });
  });

  test('gebouwd-zonder-nummer/AC-31: an AC that no test file names as a whole word is in neither set', async () => {
    const dekking = await dekkingVan(TWEE, {
      [EIGEN]: testTekst('sample/AC-1', 'sample/AC-30', 'sample/AC-3b', 'other/sample/AC-3'),
      'docs/note.md': 'sample/AC-3\n',
    });
    expect(dekking).toMatchObject({ gebouwd: ['AC-1'], genoemd: ['AC-1'], levend: ['AC-1', 'AC-3'] });
  });

  test('gebouwd-zonder-nummer/AC-31: one of several fields that names the id is enough', async () => {
    const velden = `Test: \`test/missing.test.ts\` and Test: \`${EIGEN}\` and Test: \`e2e/sample.spec.ts\``;
    const bestanden = { [EIGEN]: testTekst('sample/AC-2'), 'e2e/sample.spec.ts': testTekst('sample/AC-1') };
    expect(await dekkingVan([veldAc(1, velden)], bestanden)).toMatchObject({ gebouwd: ['AC-1'], genoemd: ['AC-1'] });
    const buiten = { [EIGEN]: testTekst('sample/AC-2'), [ELDERS]: testTekst('sample/AC-1') };
    expect(await dekkingVan([veldAc(1, velden)], buiten)).toMatchObject({ gebouwd: [], genoemd: ['AC-1'] });
  });

  test('gebouwd-zonder-nummer/AC-31: a path on disk that is not in the file list of the tree does not count', async () => {
    const { acDekking } = await laad();
    const files: Record<string, string> = {
      [SAMPLE]: specTekst('goedgekeurd', 'sample', TWEE),
      [EIGEN]: testTekst('sample/AC-1', 'sample/AC-3'),
      [ELDERS]: testTekst('sample/AC-1'),
    };
    const tree: Boom = { bestanden: [SAMPLE, ELDERS], lees: (pad) => files[pad] ?? null };
    expect(acDekking(tree).get(SAMPLE)).toMatchObject({ stand: 'niet', gebouwd: [], genoemd: ['AC-1'] });
  });

  test('gebouwd-zonder-nummer/AC-31: the field may be on a continuation line, also with CRLF; a field outside the item is not of the AC', async () => {
    const vervolg = [ac('sample', 1), `  Test:\n  \`${EIGEN}\``];
    const files = { [EIGEN]: testTekst('sample/AC-9'), [ELDERS]: testTekst('sample/AC-1') };
    expect(await dekkingVan(vervolg, files)).toMatchObject({ gebouwd: [], genoemd: ['AC-1'] });
    const crlf = vervolg.join('\n').split('\n').join('\r\n');
    expect(await dekkingVan([crlf], files), 'CRLF').toMatchObject({ gebouwd: [], genoemd: ['AC-1'] });
    const buiten = [ac('sample', 1), '', `The rest is proven elsewhere. Test: \`${EIGEN}\``];
    expect(await dekkingVan(buiten, files), 'outside the item').toMatchObject({ gebouwd: ['AC-1'] });
  });

  test('gebouwd-zonder-nummer/AC-31: the field of another item, of a suffixed AC or of a cross-reference does not count for this AC', async () => {
    const regels = [
      veldAc(5, `Test: \`${EIGEN}\``),
      acRaw('sample', 'AC-5b', `Given something. Test: \`${ELDERS}\``),
      acRaw('foreign', 'AC-5', `Cross-reference. Test: \`${ELDERS}\``),
    ];
    const dekking = await dekkingVan(regels, {
      [EIGEN]: testTekst('sample/AC-5b'),
      [ELDERS]: testTekst('sample/AC-5'),
    });
    expect(dekking).toMatchObject({ gebouwd: [], genoemd: ['AC-5', 'AC-5b'], levend: ['AC-5', 'AC-5b'] });
  });

  test('gebouwd-zonder-nummer/AC-31: a withdrawn AC is not in genoemd', async () => {
    const regels = [veldAc(1, `Test: \`${EIGEN}\``), ac('sample', 2, 'Vervallen door ADR 0100 (reason). Was: two.')];
    const dekking = await dekkingVan(regels, {
      [ADR_TEMPLATE]: adr('geaccepteerd'),
      [EIGEN]: testTekst('sample/AC-1', 'sample/AC-2'),
    });
    expect(dekking).toMatchObject({ gebouwd: ['AC-1'], genoemd: ['AC-1'], levend: ['AC-1'] });
  });

  test('gebouwd-zonder-nummer/AC-31: feiten specs counts an AC that only another test file names as not built', () => {
    const map = 'docs/template/specs';
    const bestanden: Record<string, string> = {
      [SAMPLE]: specTekst('goedgekeurd', 'sample', TWEE),
      [EIGEN]: testTekst('sample/AC-1'),
      [ELDERS]: testTekst('sample/AC-3'),
    };
    const lezer = {
      lees: (pad: string) => bestanden[pad] ?? null,
      lijst: (gevraagd: string) => (gevraagd === map ? ['sample-spec.md'] : []),
      boom: () => boom(bestanden),
    };
    expect(specs(lezer, map)).toStrictEqual([
      { spec: 'sample-spec.md', status: 'deels 1/2', stand: 'deels', gebouwd: 1, levend: 2 },
    ]);
  });
});

describe('AC-16: gebouwd and genoemd do not depend on the owner status', () => {
  test.each(['voorstel', 'goedgekeurd', 'vervallen'])(
    'gebouwd-zonder-nummer/AC-16: status %s gives the same gebouwd, genoemd and levend',
    async (status) => {
      const regels = [1, 2, 3].map((n) => veldAc(n, `Test: \`${EIGEN}\``));
      const files = { [EIGEN]: testTekst('sample/AC-1'), [ELDERS]: testTekst('sample/AC-2') };
      expect(await dekkingVan(regels, files, status)).toMatchObject({
        stand: status === 'goedgekeurd' ? 'deels' : 'niet',
        gebouwd: ['AC-1'],
        genoemd: ['AC-1', 'AC-2'],
        levend: ['AC-1', 'AC-2', 'AC-3'],
      });
    },
  );
});

describe('AC-30: a suffixed AC is built only by a test file that counts for it', () => {
  test('gebouwd-zonder-nummer/AC-30: AC-5b named outside its Test: field is not built, inside it is', async () => {
    const regels = [veldAc(5, `Test: \`${EIGEN}\``), acRaw('sample', 'AC-5b', `Given something. Test: \`${EIGEN}\``)];
    const buiten = { [EIGEN]: testTekst('sample/AC-5'), [ELDERS]: testTekst('sample/AC-5b') };
    expect(await dekkingVan(regels, buiten)).toMatchObject({ gebouwd: ['AC-5'], genoemd: ['AC-5', 'AC-5b'] });
    const binnen = { [EIGEN]: testTekst('sample/AC-5b') };
    expect(await dekkingVan(regels, binnen)).toMatchObject({ gebouwd: ['AC-5b'], genoemd: ['AC-5b'] });
  });
});

describe('AC-32: which Test: field counts', () => {
  /** The field's own file exists but only another test file names the id. */
  const elders = { [EIGEN]: testTekst('sample/AC-9'), [ELDERS]: testTekst('sample/AC-1') };
  const B = 'test/b.test.ts';

  test.each([
    ['Test:', `Test: \`${EIGEN}\``],
    ['Toets:', `Toets: \`${EIGEN}\``],
    ['(new)', `Test: \`${EIGEN}\` (new)`],
    ['(nieuw)', `Toets: \`${EIGEN}\` (nieuw)`],
    ['(nieuw) on the next line', `Toets: \`${EIGEN}\`\n  (nieuw)`],
  ])('gebouwd-zonder-nummer/AC-32: a field counts: %s', async (_naam, velden) => {
    expect(await dekkingVan([veldAc(1, velden)], elders)).toMatchObject({ gebouwd: [], genoemd: ['AC-1'] });
    expect(await dekkingVan([veldAc(1, velden)], { [EIGEN]: testTekst('sample/AC-1') })).toMatchObject({
      gebouwd: ['AC-1'],
    });
  });

  const GEMARKEERD: [string, string][] = [
    ['(withdrawn)', `Test: \`${EIGEN}\` (withdrawn)`],
    ['(vervallen)', `Toets: \`${EIGEN}\` (vervallen)`],
    ['(example)', `Test: \`${EIGEN}\` (example)`],
    ['(voorbeeld) on the next line', `Toets: \`${EIGEN}\`\n  (voorbeeld)`],
  ];
  const ZONDER_GELDIG_PAD: [string, string][] = [
    ['a placeholder', 'Test: `test/<name>.test.ts`'],
    ['a command', 'Test: `pnpm test:unit`'],
    ['a bare directory', 'Test: `test/`'],
    ['a file that is no test file', 'Test: `src/sample.ts`'],
    ['the label as code', `The label \`Test:\` stands before \`${EIGEN}\`.`],
    ['no field', 'No path here.'],
  ];

  // With only valid paths that are marked withdrawn or example the AC has no test left: nothing builds it.
  test.each([
    ...GEMARKEERD,
    ['two marked paths', `Test: \`${EIGEN}\` (withdrawn) and Test: \`${B}\` (example)`],
    ['a marked path next to a placeholder', `Test: \`${EIGEN}\` (withdrawn) and Test: \`test/<name>.test.ts\``],
  ])(
    'gebouwd-zonder-nummer/AC-32: with only marked valid paths no test file builds the AC: %s',
    async (_naam, velden) => {
      const nietGebouwd = { stand: 'niet', gebouwd: [], genoemd: ['AC-1'], levend: ['AC-1'] };
      expect(await dekkingVan([veldAc(1, velden)], elders)).toMatchObject(nietGebouwd);
      expect(
        await dekkingVan([veldAc(1, velden)], { [EIGEN]: testTekst('sample/AC-1') }),
        'the marked file itself names the id',
      ).toMatchObject(nietGebouwd);
    },
  );

  test('gebouwd-zonder-nummer/AC-32: a marked path in one item and no path in another item with the same id: not built', async () => {
    const regels = [veldAc(1, `Test: \`${EIGEN}\` (withdrawn)`), acRaw('sample-spec', 'AC-1', 'No path here.')];
    expect(await dekkingVan(regels, elders)).toMatchObject({ gebouwd: [], genoemd: ['AC-1'] });
  });

  // Without a path of the valid form, marked or not, any test file builds the AC.
  test.each([...ZONDER_GELDIG_PAD, ['a marked command', 'Test: `pnpm test:unit` (withdrawn)']])(
    'gebouwd-zonder-nummer/AC-32: without a valid path any test file builds the AC: %s',
    async (_naam, velden) => {
      expect(await dekkingVan([veldAc(1, velden)], elders)).toMatchObject({ gebouwd: ['AC-1'], genoemd: ['AC-1'] });
    },
  );

  test.each([...GEMARKEERD, ...ZONDER_GELDIG_PAD])(
    'gebouwd-zonder-nummer/AC-32: next to a field that counts it adds nothing: %s',
    async (_naam, velden) => {
      const regels = [veldAc(1, `${velden} Test: \`${B}\``)];
      const files = { [EIGEN]: testTekst('sample/AC-1'), 'src/sample.ts': '// sample/AC-1\n' };
      expect(await dekkingVan(regels, { ...files, [B]: testTekst('sample/AC-9') })).toMatchObject({
        gebouwd: [],
        genoemd: ['AC-1'],
      });
      expect(await dekkingVan(regels, { [B]: testTekst('sample/AC-1') })).toMatchObject({ gebouwd: ['AC-1'] });
    },
  );

  test('gebouwd-zonder-nummer/AC-32: only the path directly after its own label is a field', async () => {
    const alleenB = { [EIGEN]: testTekst('sample/AC-9'), [B]: testTekst('sample/AC-1') };
    for (const velden of [`Test: \`${EIGEN}\`, \`${B}\``, `Test: \`${EIGEN}\` and \`${B}\``]) {
      expect(await dekkingVan([veldAc(1, velden)], alleenB), velden).toMatchObject({ gebouwd: [], genoemd: ['AC-1'] });
      expect(await dekkingVan([veldAc(1, velden)], { [EIGEN]: testTekst('sample/AC-1') }), velden).toMatchObject({
        gebouwd: ['AC-1'],
      });
    }
    const beide = [veldAc(1, `Test: \`${EIGEN}\` Test: \`${B}\``)];
    expect(await dekkingVan(beide, alleenB)).toMatchObject({ gebouwd: ['AC-1'], genoemd: ['AC-1'] });
  });

  test('gebouwd-zonder-nummer/AC-32: the same id in two items: the fields of both count', async () => {
    const regels = [
      veldAc(1, `Test: \`${EIGEN}\``),
      acRaw('sample-spec', 'AC-1', `Given something else. Test: \`${B}\``),
    ];
    for (const pad of [EIGEN, B])
      expect(await dekkingVan(regels, { [pad]: testTekst('sample/AC-1') }), pad).toMatchObject({
        gebouwd: ['AC-1'],
        genoemd: ['AC-1'],
        levend: ['AC-1'],
      });
    expect(await dekkingVan(regels, { [ELDERS]: testTekst('sample/AC-1') })).toMatchObject({
      gebouwd: [],
      genoemd: ['AC-1'],
    });
  });
});

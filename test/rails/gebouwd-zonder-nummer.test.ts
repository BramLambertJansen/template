import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, test } from 'vitest';
import { dekkingVanSpec } from '../../rails/hooks/lib/ac-dekking.mjs';
import * as documentState from '../../rails/hooks/lib/document-state.mjs';
import { beslisOvergang } from '../../rails/hooks/lib/document-state.mjs';
import { docsViolations } from '../../scripts/kit/check-docs.mjs';
import { expectAbsent } from '../support/absence.ts';
import { ruleId } from '../support/rule-ids.ts';

// docs/template/specs/gebouwd-zonder-nummer.md (ADR 0095): `status: gebouwd` without a PR number in the build PR;
// `pnpm docs:status` and the evidence test are withdrawn. Fixtures as inline text per AC; the role gate cases (AC-7,
// AC-8) are beside the existing ones in test/hooks/rolhek-beslisroute.test.ts.
const REPO = path.resolve(import.meta.dirname, '../..');
const ROADMAP_MODULE = ['../../scripts/kit', 'check-roadmap.mjs'].join('/');
const SHA = 'a'.repeat(40);

const tijdelijk: string[] = [];
afterAll(() => {
  for (const dir of tijdelijk) rmSync(dir, { recursive: true, force: true });
});

function lees(pad: string): string {
  return readFileSync(path.join(REPO, pad), 'utf8');
}

/** A spec with AC-1 and optional extra lines; `status` is the full value after `status: `. */
function specTekst(status: string, extra: string[] = [], namespace = 'demo'): string {
  return [
    '---',
    `status: ${status}`,
    `namespace: ${namespace}`,
    '---',
    '',
    '# Demo',
    '',
    '## Acceptatiecriteria',
    '',
    `- **${namespace}/AC-1** — Given something, then something.`,
    ...extra,
    '',
  ].join('\n');
}

// --- git repos for check-docs ----------------------------------------------------------------------------------------

function repo(files: Record<string, string>): string {
  const root = mkdtempSync(path.join(tmpdir(), 'gebouwd-zonder-nummer-'));
  tijdelijk.push(root);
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
  const meldingen = await docsViolations(repo(files));
  return meldingen.map(({ key }) => key).filter((key) => key.includes(deel));
}

const TEMPLATE_SPEC = 'docs/template/specs/demo.md';
const APP_SPEC = 'docs/specs/demo.md';

// --- AC-1 and AC-2: check:roadmap ------------------------------------------------------------------------------------

interface Melding {
  key: string;
  message: string;
}

async function roep(module: string, naam: string, ...args: unknown[]): Promise<unknown> {
  const geladen: unknown = await import(/* @vite-ignore */ module);
  if (typeof geladen !== 'object' || geladen === null || !(naam in geladen))
    throw new Error(`${module} does not export ${naam}`);
  const functie: unknown = Reflect.get(geladen, naam);
  if (typeof functie !== 'function') throw new Error(`${module} does not export ${naam} as a function`);
  const resultaat: unknown = await Reflect.apply(functie, undefined, args);
  return resultaat;
}

function alsMeldingen(resultaat: unknown): Melding[] {
  if (!Array.isArray(resultaat)) throw new Error('not a list of findings');
  const lijst: unknown[] = resultaat;
  return lijst.map((item) => {
    if (
      typeof item === 'object' &&
      item !== null &&
      'key' in item &&
      typeof item.key === 'string' &&
      'message' in item &&
      typeof item.message === 'string'
    )
      return { key: item.key, message: item.message };
    throw new Error('not a { key, message }');
  });
}

function testpaden(): string[] {
  const json: unknown = JSON.parse(lees('.claude/gates.json'));
  if (typeof json !== 'object' || json === null || !('testpaden' in json) || !Array.isArray(json.testpaden))
    throw new Error('gates.json without testpaden');
  const lijst: unknown[] = json.testpaden;
  return lijst.map(String);
}

async function roadmapMeldingen(basis: Record<string, string>, head: Record<string, string>): Promise<Melding[]> {
  const resultaat = await roep(ROADMAP_MODULE, 'roadmapMeldingen', {
    basis: { lees: (pad: string) => basis[pad] ?? null, bestanden: Object.keys(basis) },
    head: { lees: (pad: string) => head[pad] ?? null, bestanden: Object.keys(head), hernoemd: {} },
    scripts: { 'test:unit': 'vitest' },
    testpaden: testpaden(),
  });
  return alsMeldingen(resultaat);
}

const SPEC_PAD = 'docs/specs/a.md';

function eenvoudigeSpec(status: string, verwijzing = ''): string {
  return `---\nstatus: ${status}\n---\n\n# Spec A\n\nA spec without a reference. ${verwijzing}\n`;
}

describe('gebouwd-zonder-nummer/AC-1: a spec to gebouwd without a roadmap id is green, without a number or with a comment', () => {
  test.each([
    ['status: gebouwd'],
    ['status: gebouwd # #12'],
    ['status: gebouwd # built in PR #51'],
    ['status: gebouwd # test/rails/x.test.ts'],
    [`status: gebouwd # #130; gevalideerd: ${SHA}`],
  ])('gebouwd-zonder-nummer/AC-1: %s gives no finding at all', async (statusregel) => {
    const meldingen = await roadmapMeldingen(
      { [SPEC_PAD]: eenvoudigeSpec('goedgekeurd') },
      { [SPEC_PAD]: eenvoudigeSpec(statusregel.replace('status: ', '')) },
    );
    expect(meldingen).toStrictEqual([]);
    expect(meldingen.map(({ key }) => key).filter((key) => key.startsWith('spec:bewijs'))).toStrictEqual([]);
  });
});

// AC-2, AC-3 and AC-4 were withdrawn by ADR 0104 (built follows from the AC coverage); their behaviour is tested by
// AC-24, AC-17 and AC-16 in test/rails/check-roadmap-dekking.test.ts and test/rails/ac-dekking.test.ts. Removed with
// the owner's approval (OV-7).

// --- AC-5: which ACs are live ----------------------------------------------------------------------------------------

const ADR_INHOUD = (status: string): string => `# 0095 — Demo\n\nStatus: ${status}\n\n## Decision\n\nSomething.\n`;
const VERVALLEN_AC = '- **demo/AC-2** — Vervallen door ADR 0095 (reden). Was: Gegeven meer, dan meer.';

/**
 * `levend` of the spec in `spec`; the AC coverage comes from `dekkingVanSpec` (ADR 0104), no longer from a finding of
 * check:docs.
 */
function levend(spec: string, regels: string[], adrs: Record<string, string>): string[] {
  const text = specTekst('goedgekeurd', regels);
  const files: Record<string, string> = { [spec]: text, ...adrs };
  const boom = { bestanden: Object.keys(files), lees: (pad: string) => files[pad] ?? null };
  return dekkingVanSpec({ file: spec, text }, boom).levend;
}

// CHANGED (ADR 0104, AC-16): an AC without a test is no longer a violation; the withdrawn form (AC-5) decides what is
// live.
describe('gebouwd-zonder-nummer/AC-5: a withdrawn AC skips the AC coverage when the ADR exists and is accepted', () => {
  test.each([
    ['the template', TEMPLATE_SPEC, 'docs/template/adr/0095-demo.md'],
    ['an app', APP_SPEC, 'docs/adr/0095-demo.md'],
  ])(
    'gebouwd-zonder-nummer/AC-5: %s: ADR in the directory beside the spec directory, accepted: the AC is not live',
    (_naam, spec, adr) => {
      expect(levend(spec, [VERVALLEN_AC], { [adr]: ADR_INHOUD('geaccepteerd') })).toStrictEqual(['AC-1']);
    },
  );

  test.each([
    ['an unknown number', { 'docs/template/adr/0096-ander.md': ADR_INHOUD('geaccepteerd').replace('0095', '0096') }],
    ['no ADR in the directory', {}],
    ['an ADR with status voorgesteld', { 'docs/template/adr/0095-demo.md': ADR_INHOUD('voorgesteld') }],
    ['an ADR with status vervallen', { 'docs/template/adr/0095-demo.md': ADR_INHOUD('vervallen') }],
    ['an ADR with status vervangen door NNNN', { 'docs/template/adr/0095-demo.md': ADR_INHOUD('vervangen door 0096') }],
    [
      'an ADR in the wrong directory (app directory for a template spec)',
      { 'docs/adr/0095-demo.md': ADR_INHOUD('geaccepteerd') },
    ],
  ])('gebouwd-zonder-nummer/AC-5: %s: the AC stays live', (_naam, adrs) => {
    expect(levend(TEMPLATE_SPEC, [VERVALLEN_AC], adrs)).toStrictEqual(['AC-1', 'AC-2']);
  });

  test('gebouwd-zonder-nummer/AC-5: an app spec with an ADR in the template directory: the AC stays live', () => {
    const adrs = { 'docs/template/adr/0095-demo.md': ADR_INHOUD('geaccepteerd') };
    expect(levend(APP_SPEC, [VERVALLEN_AC], adrs)).toStrictEqual(['AC-1', 'AC-2']);
  });

  test.each([
    ['in the text after other words', '- **demo/AC-2** — Gegeven meer. Vervallen door ADR 0095 (reden).'],
    ['after a preceding word', '- **demo/AC-2** — Nu vervallen: Vervallen door ADR 0095 (reden).'],
    ['on a continuation line', '- **demo/AC-2** — Gegeven meer, dan meer.\n  Vervallen door ADR 0095 (reden).'],
  ])(
    'gebouwd-zonder-nummer/AC-5: "Vervallen door ADR" %s (not directly after the dash): the AC stays live',
    (_naam, regel) => {
      const adrs = { 'docs/template/adr/0095-demo.md': ADR_INHOUD('geaccepteerd') };
      expect(levend(TEMPLATE_SPEC, [regel], adrs)).toStrictEqual(['AC-1', 'AC-2']);
    },
  );
});

// --- AC-6: the dead-path check ---------------------------------------------------------------------------------------

describe('gebouwd-zonder-nummer/AC-6: the marker of a dead path may stand after whitespace with at most one line break', () => {
  const DOOD = `docs:${TEMPLATE_SPEC}:dood-pad:scripts/kit/weg.mjs`;
  // The spec must have a built AC (a test that names demo/AC-1), otherwise the dead-path check does not test it
  // (ADR 0104).
  const doodPad = (regels: string[]) =>
    sleutels(
      {
        [TEMPLATE_SPEC]: specTekst('goedgekeurd', ['', ...regels]),
        'test/demo.test.ts': "test('demo/AC-1: something', () => {});\n",
      },
      ':dood-pad:',
    );

  test.each(['(vervallen)', '(nieuw)', '(voorbeeld)'])(
    'gebouwd-zonder-nummer/AC-6: %s on the next line: no finding',
    async (merkteken) => {
      expect(await doodPad(['See `scripts/kit/weg.mjs`', `${merkteken}.`])).toStrictEqual([]);
    },
  );

  test('gebouwd-zonder-nummer/AC-6: the marker after a line break and indentation: no finding', async () => {
    expect(await doodPad(['See `scripts/kit/weg.mjs`', '  (vervallen).'])).toStrictEqual([]);
  });

  test('gebouwd-zonder-nummer/AC-6: several spaces or tabs before the marker: no finding', async () => {
    expect(await doodPad(['See `scripts/kit/weg.mjs` \t (nieuw).'])).toStrictEqual([]);
  });

  test('gebouwd-zonder-nummer/AC-6: another word between path and marker: finding', async () => {
    expect(await doodPad(['See `scripts/kit/weg.mjs` and (vervallen).'])).toStrictEqual([DOOD]);
    expect(await doodPad(['See `scripts/kit/weg.mjs`', 'and (vervallen).'])).toStrictEqual([DOOD]);
  });

  test('gebouwd-zonder-nummer/AC-6: an empty line between path and marker: finding', async () => {
    expect(await doodPad(['See `scripts/kit/weg.mjs`', '', '(vervallen).'])).toStrictEqual([DOOD]);
  });

  test('gebouwd-zonder-nummer/AC-6: a line with only whitespace between path and marker counts as an empty line: finding', async () => {
    expect(await doodPad(['See `scripts/kit/weg.mjs`', '   ', '(vervallen).'])).toStrictEqual([DOOD]);
  });
});

// --- AC-8: follow-up build, the checks (the role gate is in test/hooks/rolhek-beslisroute.test.ts) -------------------

describe('gebouwd-zonder-nummer/AC-8: a follow-up build with an unchanged status line is green for check:docs and check:roadmap', () => {
  const GEMARKEERD = '- **demo/AC-2** (nog niet gebouwd) — Given more, then more.';
  const KAAL = '- **demo/AC-2** — Given more, then more.';

  test.each(['gebouwd # #12', 'gebouwd'])(
    'gebouwd-zonder-nummer/AC-8: status %s, marker gone and test added: check:docs and check:roadmap green',
    async (status) => {
      const files = {
        [TEMPLATE_SPEC]: specTekst(status, [KAAL]),
        'test/demo.test.ts': "test('demo/AC-1 and demo/AC-2: something', () => {});\n",
      };
      expect(await sleutels(files, 'docs:ac:')).toStrictEqual([]);
      const basis = { [SPEC_PAD]: specTekst(status, [GEMARKEERD]) };
      expect(await roadmapMeldingen(basis, { [SPEC_PAD]: specTekst(status, [KAAL]) })).toStrictEqual([]);
    },
  );
});

// --- AC-9: beslisOvergang ---------------------------------------------------------------------------------------------------------

describe('gebouwd-zonder-nummer/AC-9: beslisOvergang for a spec that stays gebouwd', () => {
  const NIEUW = '- **demo/AC-3** — Given new, then new.';
  const uitslag = (voor: string, na: string) => beslisOvergang(APP_SPEC, voor, na).uitslag;

  test.each([
    ['# #130 to nothing', 'gebouwd # #130', 'gebouwd'],
    ['# #130 to # #131', 'gebouwd # #130', 'gebouwd # #131'],
    ['nothing to # #12', 'gebouwd', 'gebouwd # #12'],
    ['the SHA gone', `gebouwd # #130; gevalideerd: ${SHA}`, 'gebouwd # #130'],
    ['the SHA gone and the number gone', `gebouwd # #130; gevalideerd: ${SHA}`, 'gebouwd'],
    ['other comment', 'gebouwd # built in PR #51', 'gebouwd'],
    ['nothing changed, without a number', 'gebouwd', 'gebouwd'],
  ])(
    'gebouwd-zonder-nummer/AC-9: only the comment after the status differs (%s), same content: vrij',
    (_naam, voor, na) => {
      expect(uitslag(specTekst(voor), specTekst(na))).toBe('vrij');
    },
  );

  test.each(['gebouwd', 'gebouwd # #130', `gebouwd # #130; gevalideerd: ${SHA}`])(
    'gebouwd-zonder-nummer/AC-9: new content without a removed marker at status %s: besluit',
    (status) => {
      expect(uitslag(specTekst(status), specTekst(status, [NIEUW]))).toBe('besluit');
    },
  );

  test('gebouwd-zonder-nummer/AC-9: new content with another number in the status line is a besluit too', () => {
    expect(uitslag(specTekst('gebouwd # #130'), specTekst('gebouwd # #131', [NIEUW]))).toBe('besluit');
  });

  // The outcome `gebouwd` (marker gone, new SHA) was withdrawn by ADR 0104 (AC-20); removed with the owner's approval
  // (OV-7).
});

// --- AC-10 and AC-11: the repo after the build -----------------------------------------------------------------------

function jsonObject(pad: string): Record<string, unknown> {
  const json: unknown = JSON.parse(lees(pad));
  if (typeof json !== 'object' || json === null || Array.isArray(json)) throw new Error(`${pad} is not an object`);
  return Object.fromEntries(Object.entries(json));
}

function sub(object: Record<string, unknown>, sleutel: string): Record<string, unknown> {
  const waarde = object[sleutel];
  if (typeof waarde !== 'object' || waarde === null || Array.isArray(waarde))
    throw new Error(`${sleutel} is not an object`);
  return Object.fromEntries(Object.entries(waarde));
}

describe('gebouwd-zonder-nummer/AC-10: docs:status and its scripts no longer exist', () => {
  test('gebouwd-zonder-nummer/AC-10: package.json has no script docs:status', () => {
    expect(Object.keys(sub(jsonObject('package.json'), 'scripts'))).not.toContain('docs:status');
  });

  test('gebouwd-zonder-nummer/AC-10: the path table has no row for document-status.mjs or roadmap-item.mjs', () => {
    const paden = Object.keys(sub(jsonObject('.claude/gates.json'), 'paden'));
    expect(paden).not.toContain('scripts/kit/document-status.mjs');
    expect(paden).not.toContain('scripts/kit/roadmap-item.mjs');
  });

  test('gebouwd-zonder-nummer/AC-10: document-status.mjs and roadmap-item.mjs do not exist', () => {
    const bestaand = ['scripts/kit/document-status.mjs', 'scripts/kit/roadmap-item.mjs'].filter((bestand) =>
      existsSync(path.join(REPO, bestand)),
    );
    expect(bestaand).toStrictEqual([]);
  });

  test('gebouwd-zonder-nummer/AC-10: document-state.mjs no longer exports changeStatus and the rest stays', () => {
    expect('changeStatus' in documentState).toBe(false);
    for (const naam of ['documentInfo', 'builtReference', 'acIds', 'beslisOvergang'])
      expect(typeof Reflect.get(documentState, naam), naam).toBe('function');
  });
});

function bestandenOnder(pad: string): string[] {
  const volledig = path.join(REPO, pad);
  if (!existsSync(volledig)) return [];
  if (!statSync(volledig).isDirectory()) return [pad];
  return readdirSync(volledig).flatMap((naam) => bestandenOnder(path.posix.join(pad, naam)));
}

describe('gebouwd-zonder-nummer/AC-11: docs:status is no longer in the rulebooks, instructions and templates', () => {
  const PADEN = [
    'docs/framework.md',
    'AGENTS.md',
    'docs/dod.md',
    'docs/operations/agent-doorloop.md',
    // CHANGED (plan §9 candidate 14, piece 2): the pages split off agent-doorloop.md stay under this check.
    'docs/operations/measurements.md',
    'docs/operations/gate-limits.md',
    'docs/operations/maintaining-skills.md',
    '.claude/agents',
    '.claude/skills',
    'docs/specs/_template.md',
    'docs/specs/_mini.md',
    'scripts/kit/templates/spec.md.tmpl',
  ];

  test.each(PADEN)('gebouwd-zonder-nummer/AC-11: %s does not name docs:status', (pad) => {
    const bestanden = bestandenOnder(pad);
    expect(bestanden.length, `${pad} exists`).toBeGreaterThan(0);
    const treffers = bestanden.filter((bestand) => lees(bestand).includes('docs:status'));
    expect(treffers).toStrictEqual([]);
  });
});

// --- AC-12: check:docs on the repo itself ----------------------------------------------------------------------------

describe('gebouwd-zonder-nummer/AC-12: check:docs is green without the spec gebouwd-na-merge', () => {
  // CHANGED (english-conversion-docs/AC-15): each row carries its own expected withdrawal form; deel N translated
  // template-repo.md, so its row reads the English form `— Withdrawn by ADR 0095 … Was: `.
  // CHANGED (english-conversion-docs/AC-14): deel M translated specarchief-en-bouwvorm.md, so its two rows read the
  // English form too; the Dutch form is no longer expected in any row.
  const EN_VORM = /^- \*\*[^*]+\*\* — Withdrawn by ADR 0095\b.* Was: /;
  const VERVALLEN: [spec: string, ac: string, vorm: RegExp][] = [
    ['docs/template/specs/specarchief-en-bouwvorm.md', 'specarchief-en-bouwvorm/AC-9', EN_VORM], // CHANGED (english-conversion-docs/AC-14)
    ['docs/template/specs/specarchief-en-bouwvorm.md', 'specarchief-en-bouwvorm/AC-10', EN_VORM], // CHANGED (english-conversion-docs/AC-14)
    ['docs/template/specs/template-repo.md', 'template-repo/AC-5', EN_VORM], // CHANGED (english-conversion-docs/AC-15)
  ];

  test('gebouwd-zonder-nummer/AC-12: docs/template/specs/gebouwd-na-merge.md does not exist', () => {
    expect(existsSync(path.join(REPO, 'docs/template/specs/gebouwd-na-merge.md'))).toBe(false);
  });

  test.each(VERVALLEN)('gebouwd-zonder-nummer/AC-12: %s has %s in the form of AC-5', (spec, ac, vorm) => {
    const regel = lees(spec)
      .split('\n')
      .find((tekst) => tekst.startsWith(`- **${ac}** `));
    expect(regel, `${ac} in ${spec}`).toBeDefined();
    expect(regel).toMatch(vorm); // CHANGED (english-conversion-docs/AC-15)
  });

  // CHANGED (english-conversion-docs/AC-15): the English form is red on the Dutch withdrawal line and on an English line
  // without ` Was: `, so the translated row still pins the AC-5 form.
  test('gebouwd-zonder-nummer/AC-12: the English withdrawal form refuses the Dutch form and a line without Was:', () => {
    const lines = [
      VERVALLEN_AC,
      '- **demo/AC-2** — Withdrawn by ADR 0095 (reason). Given more.',
      '- **demo/AC-2** — Withdrawn by ADR 0095 (reason). Was: Given more.',
    ];
    expect(lines.map((line) => EN_VORM.test(line))).toStrictEqual([false, false, true]);
  });

  test('gebouwd-zonder-nummer/AC-12: check:docs gives no violation outside the baseline, and no AC finding for the withdrawn ACs', async () => {
    const baseline: unknown = jsonObject('.kit/baseline.json')['check-docs'];
    if (!Array.isArray(baseline)) throw new Error('baseline without check-docs');
    const bekend = new Set(baseline.map(String));
    const meldingen = (await docsViolations(REPO)).map(({ key }) => key);
    expect(meldingen.filter((key) => !bekend.has(key))).toStrictEqual([]);
    for (const [, ac] of VERVALLEN) {
      const [naam = '', nummer = ''] = ac.split('/');
      expect(meldingen).not.toContain(`docs:ac:${naam}:${nummer}`);
    }
  });
});

// --- AC-27 and AC-28: the build of ADR 0104 (the status line and the marker are gone) --------------------------------

/** The contiguous `//` lines at the start of a source file. */
function kopcommentaar(pad: string): string {
  const regels = lees(pad).split('\n');
  const eerste = regels.findIndex((regel) => !regel.startsWith('//'));
  return regels.slice(0, eerste === -1 ? regels.length : eerste).join('\n');
}

describe('gebouwd-zonder-nummer/AC-27: the notice vergeten-gebouwd, rule 18 and all gebouwd lines and markers in the template are gone', () => {
  test('gebouwd-zonder-nummer/AC-27: scripts/kit/vergeten-gebouwd.mjs and test/rails/vergeten-gebouwd.test.ts do not exist', () => {
    expect(existsSync(path.join(REPO, 'scripts/kit/vergeten-gebouwd.mjs'))).toBe(false);
    expect(existsSync(path.join(REPO, 'test/rails/vergeten-gebouwd.test.ts'))).toBe(false);
  });

  test('gebouwd-zonder-nummer/AC-27: the header comment of scripts/kit/check-docs.mjs names no rule 18 and no vergeten-gebouwd', () => {
    const kop = kopcommentaar('scripts/kit/check-docs.mjs');
    expect(kop.length, 'the header comment was read').toBeGreaterThan(500);
    expectAbsent(kop, /^\/\/\s+18\.\s/m, {
      recognizes: ['//  18. Een melding, nooit een overtreding', '// 18. Een melding'],
    });
    expect(kop).not.toContain('vergeten-gebouwd');
  });

  test('gebouwd-zonder-nummer/AC-27: no file in docs/template/specs/ has a status line that starts with status: gebouwd', () => {
    const bestanden = bestandenOnder('docs/template/specs').filter((bestand) => bestand.endsWith('.md'));
    expect(bestanden.length, 'the spec directory was read').toBeGreaterThan(50);
    // CHANGED (english-conversion-docs/AC-3): bilingual status pattern (gebouwd | built), case-sensitive: spec front matter is lowercase
    const statusGebouwd = /^status: (gebouwd|built)/m;
    // CHANGED (english-conversion-docs/AC-3): the pattern is proven once on the samples first (the empty text has no hit);
    // a failure then lists every offending file by its path. AC text holds.
    expectAbsent('', statusGebouwd, {
      recognizes: ['status: gebouwd', 'status: built', 'status: built # #12'],
      allows: ['status: approved', 'status: goedgekeurd', '- status: built'],
    });
    expect(bestanden.filter((bestand) => statusGebouwd.test(lees(bestand)))).toStrictEqual([]);
  });

  test('gebouwd-zonder-nummer/AC-27: no AC line in docs/template/specs/ has the marker (acIds(…).gemarkeerd is empty)', () => {
    const bestanden = bestandenOnder('docs/template/specs').filter((bestand) => bestand.endsWith('.md'));
    expect(bestanden.length, 'the spec directory was read').toBeGreaterThan(50);
    const gemarkeerd = bestanden.flatMap((bestand) => [...documentState.acIds(lees(bestand)).gemarkeerd]);
    expect(gemarkeerd).toStrictEqual([]);
  });
});

describe('gebouwd-zonder-nummer/AC-28: the instructions no longer prescribe status: gebouwd', () => {
  const GEEN = [
    'AGENTS.md',
    'docs/dod.md',
    'docs/operations/agent-doorloop.md',
    // CHANGED (plan §9 candidate 14, piece 2): the pages split off agent-doorloop.md stay under this check.
    'docs/operations/measurements.md',
    'docs/operations/gate-limits.md',
    'docs/operations/maintaining-skills.md',
    '.claude/agents',
    '.claude/skills',
    'docs/specs/_template.md',
    'docs/specs/_mini.md',
    'scripts/kit/templates/spec.md.tmpl',
  ];

  test('gebouwd-zonder-nummer/AC-28: AGENTS.md, docs/dod.md, agent-doorloop, the agents, the skills and the spec templates do not hold the text status: gebouwd', () => {
    const bestanden = GEEN.flatMap(bestandenOnder);
    expect(bestanden.length, 'the files were read').toBeGreaterThan(10);
    const treffers = bestanden.filter((bestand) => lees(bestand).includes('status: gebouwd'));
    expect(treffers).toStrictEqual([]);
  });

  test('gebouwd-zonder-nummer/AC-28: in docs/framework.md status: gebouwd is only in R-WORK-08, as the old form that counts as goedgekeurd', () => {
    const regels = lees('docs/framework.md')
      .split('\n')
      .filter((regel) => regel.includes('status: gebouwd'));
    // CHANGED (english-conversion-expand/AC-30): the rulebook id is resolved through ruleId
    const id = ruleId('R-WERK-08');
    expect(regels.length, `${id} names the old form`).toBe(1);
    expect(regels[0]).toMatch(new RegExp(`^- \\*\\*${id}\\*\\*`));
    const regel = regels[0] ?? '';
    const vanaf = regel.slice(regel.indexOf('status: gebouwd'));
    // CHANGED (english-conversion-rulebook/AC-21): the framework line is English; was /goedgekeurd/, now the English
    // key word approved (the code span `goedgekeurd` may stay beside it)
    expect(vanaf.slice(0, 160), `${id} says that the old form counts as approved`).toMatch(/\bapproved\b/);
    // The old instruction is gone: nobody puts gebouwd in a build PR any more.
    expect(regel).not.toContain('in een gewone commit van de bouw-PR');
    // CHANGED (english-conversion-rulebook/AC-21): the English equivalent of the absence assertion above
    expect(regel).not.toContain('in a normal commit of the build PR');
  });
});

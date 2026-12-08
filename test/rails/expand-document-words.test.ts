import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';
import { WORDS } from '../../rails/hooks/lib/bilingual.mjs';
import { dekkingVanSpec, specNamen, vervallenAcs } from '../../rails/hooks/lib/ac-dekking.mjs';
import { acIds, beslisOvergang, documentInfo, MARKERING } from '../../rails/hooks/lib/document-state.mjs';
import { acTekstViolations } from '../../scripts/kit/ac-tekst.mjs';
import {
  acItems,
  geldigeToets,
  nederlandseWoorden,
  normaliseer,
  specViolations as acToetsViolations,
  toetsPadViolations,
} from '../../scripts/kit/ac-toets.mjs';
import { docsKrimp, docsViolations } from '../../scripts/kit/check-docs.mjs';
import { g2Copy } from '../../scripts/kit/g2-copy.mjs';
import { KOPPEN_MINI, KOPPEN_VOL, specKoppenViolations } from '../../scripts/kit/spec-koppen.mjs';
import { git, maakRepo, ruimOp } from './schaduw-kit';
import { expectNegativeTable } from '../support/negative-table';

// Spec english-conversion-expand, deel D (spec and ADR document words): AC-10 every reader of spec headings, the template key,
// n/a, Test: and the path markers; AC-11 Revised: and Withdrawn by ADR; AC-12 the double run of ac-toets and spec-koppen; AC-13
// norm words under How (not a norm); AC-31 CHANGED and AC text holds; AC-33 (not yet built); AC-34 both names at once.
// The Dutch and English test data lives in the fixture files of test/scripts/fixtures/english-conversion/expand/deel-d/; this
// file holds none. The ten deel D concepts do not exist in rails/hooks/lib/bilingual.mjs until the part is built, so a test
// that needs one fails on an assertion or on the unknown concept, never on an import.
const FIXTURES = path.resolve(import.meta.dirname, '../scripts/fixtures/english-conversion/expand/deel-d');
const fixture = (name: string): string => readFileSync(path.join(FIXTURES, name), 'utf8');
const data = (name: string): unknown => JSON.parse(fixture(name));

type Pair = [dutch: string, english: string];
interface ConceptRow {
  form: string;
  pairs: Pair[];
}
interface Constants {
  koppenVol: string[];
  koppenMini: string[];
  marker: string;
  markerEnglish: string;
  bareNotApplicable: string[];
  reasonedNotApplicable: string[];
}
const CONCEPTS = unsafeCast<Record<string, ConceptRow>>(data('concepts.json'), 'concepts.json maps names to rows');
const CONSTANTS = unsafeCast<Constants>(data('constants.json'), 'constants.json has the shape of Constants');
const DEEL_D = Object.keys(CONCEPTS);
const HEADINGS = CONCEPTS['specHeading']?.pairs ?? [];

function pair(concept: string, index: number): Pair {
  const found = CONCEPTS[concept]?.pairs[index];
  if (found === undefined) throw new Error(`fixture concepts.json has no pair ${String(index)} of ${concept}`);
  return found;
}
function heading(english: string): Pair {
  const found = HEADINGS.find(([, en]) => en === english);
  if (found === undefined) throw new Error(`fixture concepts.json has no heading ${english}`);
  return found;
}

/** A violation key with an English heading at its end written as the Dutch heading: keys embed the word they read. */
function canonicalKey(key: string): string {
  const found = HEADINGS.find(([, en]) => key.endsWith(`:${en}`));
  return found === undefined ? key : `${key.slice(0, key.length - found[1].length)}${found[0]}`;
}

type Lang = 'dutch' | 'english';
const english = (text: string): string => g2Copy(text, DEEL_D);
const side = (text: string, lang: Lang): string => (lang === 'dutch' ? text : english(text));
/** The three runs of Randgevallen "Double run": base and head language. */
const RUNS: [Lang, Lang][] = [
  ['dutch', 'dutch'],
  ['english', 'english'],
  ['dutch', 'english'],
];
const runName = ([base, head]: [Lang, Lang]): string => `${base} base and ${head} head`;

const tmpDirs: string[] = [];
/** A git repository with the files tracked (not committed), as check-docs reads a working tree. */
function bareRepo(files: Record<string, string>): string {
  const root = mkdtempSync(path.join(tmpdir(), 'expand-d-'));
  tmpDirs.push(root);
  for (const [file, content] of Object.entries({ 'package.json': JSON.stringify({ scripts: {} }), ...files })) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), content);
  }
  git(root, undefined, 'init', '-q');
  git(root, undefined, 'add', '-A');
  return root;
}
afterAll(() => {
  for (const dir of tmpDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  ruimOp();
});

function specText(options: { status: string; front?: string[]; sections: [title: string, body: string][] }): string {
  const front = [
    '---',
    `status: ${options.status}`,
    'namespace: demo',
    ...(options.front ?? []),
    '---',
    '',
    '# Demo',
    '',
  ];
  return [...front, ...options.sections.flatMap(([title, body]) => [`## ${title}`, '', body, ''])].join('\n');
}

/** `text` with the body of `## <title>` replaced. */
function withBody(text: string, title: string, body: string): string {
  const lines = text.split('\n');
  const start = lines.indexOf(`## ${title}`);
  expect(start, `the fixture has the heading ${title}`).toBeGreaterThan(-1);
  const next = lines.findIndex((line, index) => index > start && line.startsWith('## '));
  return [...lines.slice(0, start + 1), '', body, '', ...(next === -1 ? [] : lines.slice(next))].join('\n');
}

/** `text` without `## <title>` and its body. */
function withoutSection(text: string, title: string): string {
  const lines = text.split('\n');
  const start = lines.indexOf(`## ${title}`);
  expect(start, `the fixture has the heading ${title}`).toBeGreaterThan(-1);
  const next = lines.findIndex((line, index) => index > start && line.startsWith('## '));
  return [...lines.slice(0, start), ...(next === -1 ? [] : lines.slice(next))].join('\n');
}

// --- the table (AC-10, AC-11, AC-13, AC-31) -------------------------------------------------------------------------------

const sortedPairs = (pairs: readonly (readonly string[])[]): string[] => pairs.map((one) => one.join('\u0000')).sort();

function expectConcept(name: string): void {
  const concept = WORDS[name];
  const expected = CONCEPTS[name];
  expect(concept, `WORDS.${name} is in the table`).toBeDefined();
  expect(sortedPairs(concept?.pairs ?? []), `${name} holds exactly the pairs of D16`).toStrictEqual(
    sortedPairs(expected?.pairs ?? []),
  );
  const fields = new Map(Object.entries(concept ?? {}));
  expect(fields.get('form') ?? 'word', `${name} has the form of D16`).toBe(expected?.form);
  expect(concept?.kind, `${name} has no kind`).toBeUndefined();
  expect(
    Object.keys(concept ?? {}).filter((key) => key !== 'pairs' && key !== 'form'),
    `${name} has no other field`,
  ).toStrictEqual([]);
}

describe('english-conversion-expand/AC-10: the table of the spec words', () => {
  test.each(['specHeading', 'specFrontKey', 'testField', 'pathMarker', 'notApplicable'])(
    'english-conversion-expand/AC-10: %s holds the pairs, the form and no kind of D16',
    (name) => {
      expectConcept(name);
    },
  );
});

describe('english-conversion-expand/AC-11: the table of the ADR and AC words', () => {
  test.each(['revisionLabel', 'acWithdrawal'])(
    'english-conversion-expand/AC-11: %s holds the pairs, the form and no kind of D16',
    (name) => {
      expectConcept(name);
    },
  );
});

describe('english-conversion-expand/AC-13: the table of the norm heading', () => {
  test('english-conversion-expand/AC-13: normHeading holds the pair, the form and no kind of D16', () => {
    expectConcept('normHeading');
  });
});

describe('english-conversion-expand/AC-31: the table of the test comment words', () => {
  test.each(['testChangeMarker', 'acTextHolds'])(
    'english-conversion-expand/AC-31: %s holds the pairs, the form and no kind of D16',
    (name) => {
      expectConcept(name);
    },
  );
});

// --- spec-koppen (AC-10) --------------------------------------------------------------------------------------------------

const SPEC_FILE = 'docs/template/specs/demo.md';
const kopKey = (kind: string, dutchHeading: string): string => `docs:${SPEC_FILE}:${kind}:${dutchHeading}`;
const koppen = (text: string): string[] =>
  specKoppenViolations({ file: SPEC_FILE, text, oud: null })
    .map((violation) => canonicalKey(violation.key))
    .sort();

describe('english-conversion-expand/AC-10: spec-koppen reads the English headings', () => {
  test('english-conversion-expand/AC-10: KOPPEN_VOL and KOPPEN_MINI stay the Dutch lists in their current order', () => {
    expect([...KOPPEN_VOL]).toStrictEqual(CONSTANTS.koppenVol);
    expect([...KOPPEN_MINI]).toStrictEqual(CONSTANTS.koppenMini);
  });

  test.each(['spec-full-nl.md', 'spec-full-en.md', 'spec-full-mixed.md'])(
    'english-conversion-expand/AC-10: a full spec %s has no missing or empty heading',
    (name) => {
      expect(koppen(fixture(name))).toStrictEqual([]);
    },
  );

  test.each(['spec-mini-nl.md', 'spec-mini-en.md'])(
    'english-conversion-expand/AC-10: a mini spec %s is read with the mini headings only',
    (name) => {
      expect(koppen(fixture(name))).toStrictEqual([]);
    },
  );

  test('english-conversion-expand/AC-10: a mini spec with the Dutch key and English headings, and the reverse, is read as mini', () => {
    const [key, english] = pair('specFrontKey', 0);
    expect(koppen(fixture('spec-mini-en.md').replace(`${english}: mini`, `${key}: mini`))).toStrictEqual([]);
    expect(koppen(fixture('spec-mini-nl.md').replace(`${key}: mini`, `${english}: mini`))).toStrictEqual([]);
  });

  test('english-conversion-expand/AC-10: without the template key the mini spec needs all headings of a full spec', () => {
    const [, english] = pair('specFrontKey', 0);
    const full = koppen(fixture('spec-mini-en.md').replace(`${english}: mini\n`, ''));
    expect(full).toContain(kopKey('kop-ontbreekt', heading('Integration')[0]));
  });

  test.each(HEADINGS)(
    'english-conversion-expand/AC-10: a spec without the heading %s is refused as without %s',
    (dutch, englishHeading) => {
      expect(koppen(withoutSection(fixture('spec-full-nl.md'), dutch))).toStrictEqual([kopKey('kop-ontbreekt', dutch)]);
      expect(koppen(withoutSection(fixture('spec-full-en.md'), englishHeading))).toStrictEqual([
        kopKey('kop-ontbreekt', dutch),
      ]);
    },
  );

  test('english-conversion-expand/AC-10: a heading with parentheses is matched literally, with or without them', () => {
    const [dutch, englishHeading] = heading('Data changes (with grants)');
    const text = fixture('spec-full-en.md');
    expect(koppen(text.replace(`## ${englishHeading}`, `## ${englishHeading.replace(/[()]/g, '')}`))).toStrictEqual([
      kopKey('kop-ontbreekt', dutch),
    ]);
  });
});

describe('english-conversion-expand/AC-10: spec-koppen refuses a bare n/a as it refuses a bare n.v.t.', () => {
  const goal = heading('Goal');
  const cases = (): [string, string][] =>
    ['spec-full-nl.md', 'spec-full-en.md'].flatMap((name) =>
      CONSTANTS.bareNotApplicable.map((value): [string, string] => [name, value]),
    );

  test('english-conversion-expand/AC-10: a heading that holds only n/a, N/A, n/a. or n.v.t. is empty, in either heading language', () => {
    for (const [name, value] of cases()) {
      const title = name.includes('-nl') ? goal[0] : goal[1];
      expect(koppen(withBody(fixture(name), title, value)), `${name} with "${value}"`).toStrictEqual([
        kopKey('kop-leeg', goal[0]),
      ]);
    }
  });

  test('english-conversion-expand/AC-10: n/a with a reason is content, as n.v.t. with a reason is', () => {
    for (const value of CONSTANTS.reasonedNotApplicable) {
      expect(koppen(withBody(fixture('spec-full-en.md'), goal[1], value)), value).toStrictEqual([]);
      expect(koppen(withBody(fixture('spec-full-nl.md'), goal[0], value)), value).toStrictEqual([]);
    }
  });

  test('english-conversion-expand/AC-10: an HTML comment only is empty under an English heading as under a Dutch one', () => {
    expect(koppen(withBody(fixture('spec-full-en.md'), goal[1], '<!-- fill in -->'))).toStrictEqual([
      kopKey('kop-leeg', goal[0]),
    ]);
  });
});

// --- ac-toets (AC-10) -----------------------------------------------------------------------------------------------------

const [TOETS_NL, TOETS_EN] = pair('testField', 0);
const [NEW_NL, NEW_EN] = pair('pathMarker', 0);
const [EXAMPLE_NL, EXAMPLE_EN] = pair('pathMarker', 1);
const [WITHDRAWN_NL, WITHDRAWN_EN] = pair('pathMarker', 2);
const [UNBUILT_NL, UNBUILT_EN] = pair('pathMarker', 3);
const TEST_PATH = '`test/demo.test.ts`';

describe('english-conversion-expand/AC-10: ac-toets reads Test: and the English markers', () => {
  test('english-conversion-expand/AC-10: Test: with a backticked test path is a field as Toets: is', () => {
    for (const label of [TOETS_NL, TOETS_EN]) {
      expect(geldigeToets(`Given something. ${label} ${TEST_PATH}`), label).toBe(true);
      expect(geldigeToets(`Given something.\n  ${label}\n  ${TEST_PATH}`), `${label} then a line break`).toBe(true);
    }
  });

  test('english-conversion-expand/AC-10: Test: without a backticked path is no field, as Toets: is not', () => {
    for (const label of [TOETS_NL, TOETS_EN]) {
      expect(geldigeToets(`Given something. ${label} it works`), `${label} a word`).toBe(false);
      expect(geldigeToets(`Given something. ${label}`), `${label} alone`).toBe(false);
      expect(geldigeToets(`Given something. ${label} \`src/demo.ts\``), `${label} a path that is no test`).toBe(false);
      expect(geldigeToets(`The field \`${label}\` ${TEST_PATH}`), `${label} as code`).toBe(false);
    }
  });

  test('english-conversion-expand/AC-10: normaliseer reads Test: as Toets: and drops (new), (example) and (withdrawn)', () => {
    for (const [dutch, englishMarker] of [
      [NEW_NL, NEW_EN],
      [EXAMPLE_NL, EXAMPLE_EN],
      [WITHDRAWN_NL, WITHDRAWN_EN],
    ] as const) {
      const bare = normaliseer(`Given something. ${TOETS_NL} ${TEST_PATH}`);
      expect(normaliseer(`Given something. ${TOETS_NL} ${TEST_PATH} ${dutch}`), dutch).toBe(bare);
      expect(normaliseer(`Given something. ${TOETS_EN} ${TEST_PATH} ${englishMarker}`), englishMarker).toBe(bare);
      expect(normaliseer(`Given something. ${TOETS_EN} ${TEST_PATH} ${dutch}`), `Test: with ${dutch}`).toBe(bare);
      expect(
        normaliseer(`Given something. ${TOETS_NL} ${TEST_PATH} ${englishMarker}`),
        `Toets: with ${englishMarker}`,
      ).toBe(bare);
    }
  });

  test('english-conversion-expand/AC-10: normaliseer keeps (not yet built) as it keeps the Dutch marker, in one canonical form', () => {
    const [dutch, englishMarker] = [`Given something. ${UNBUILT_NL}`, `Given something. ${UNBUILT_EN}`];
    expect(normaliseer(dutch)).not.toBe(normaliseer('Given something.'));
    expect(normaliseer(englishMarker)).not.toBe(normaliseer('Given something.'));
    expect(normaliseer(englishMarker)).toBe(normaliseer(dutch));
  });

  test('english-conversion-expand/AC-10: a new AC needs a Test: path, and Test: without one still fails', () => {
    const ac = (end: string) =>
      `---\nstatus: approved\nnamespace: demo\n---\n\n- **demo/AC-1** — Given something.\n  ${end}\n`;
    const keys = (end: string) =>
      acToetsViolations({ file: SPEC_FILE, nu: ac(end), toen: null }, new Set()).map((violation) => violation.key);
    expect(keys(`${TOETS_NL} ${TEST_PATH}`)).toStrictEqual([]);
    expect(keys(`${TOETS_EN} ${TEST_PATH}`)).toStrictEqual([]);
    expect(keys(`${TOETS_EN} ${TEST_PATH} ${NEW_EN}`)).toStrictEqual([]);
    expect(keys(`${TOETS_EN} it works`)).toStrictEqual([`docs:ac-toets:${SPEC_FILE}:6:AC-1`]);
    expect(keys(`${TOETS_NL} it works`)).toStrictEqual([`docs:ac-toets:${SPEC_FILE}:6:AC-1`]);
  });

  test('english-conversion-expand/AC-10: the Toets path check reads the label and the marker in either language', () => {
    const text = (label: string, marker: string) =>
      `---\nstatus: approved\nnamespace: demo\n---\n\n- **demo/AC-1** — Given something.\n  ${label} ${TEST_PATH}${marker === '' ? '' : ` ${marker}`}\n`;
    const keys = (label: string, marker: string) =>
      toetsPadViolations(
        { file: SPEC_FILE, nu: text(label, marker), toen: null },
        { gebouwdNu: new Set(['AC-1']), gebouwdToen: new Set(), lees: () => null },
      ).map((violation) => violation.key);
    const fresh = `docs:ac-toets:${SPEC_FILE}:AC-1:nieuw:test/demo.test.ts`;
    const missing = `docs:ac-toets:${SPEC_FILE}:AC-1:bestaat-niet:test/demo.test.ts`;
    for (const label of [TOETS_NL, TOETS_EN]) {
      expect(keys(label, NEW_NL), `${label} ${NEW_NL}`).toStrictEqual([fresh]);
      expect(keys(label, NEW_EN), `${label} ${NEW_EN}`).toStrictEqual([fresh]);
      expect(keys(label, ''), `${label} without a marker`).toStrictEqual([missing]);
      for (const marker of [EXAMPLE_NL, EXAMPLE_EN, WITHDRAWN_NL, WITHDRAWN_EN])
        expect(keys(label, marker), `${label} ${marker}`).toStrictEqual([]);
    }
  });
});

// --- check-docs (AC-10) ---------------------------------------------------------------------------------------------------

const CHECK_KINDS = /^(?:sjabloon|hergebruik|open-vraag|vorm|dood-pad:.+)$/;
const checkFile = (name: string): string => `docs/specs/${name}.md`;

interface CheckCase {
  name: string;
  text: string;
  expected: string[];
}

function checkCases(): CheckCase[] {
  const [key, keyEnglish] = pair('specFrontKey', 0);
  const [goalNl, goalEn] = heading('Goal');
  const [reuseNl, reuseEn] = heading('Reuse and UX');
  const [openNl, openEn] = heading('Open questions');
  const [shapeNl, shapeEn] = heading('Copy the shape of');
  const mini = (name: string, front: string) =>
    fixture(name).replace(new RegExp(`^(?:${key}|${keyEnglish}): mini$`, 'm'), front);
  const reuse = (title: string, body: string): [string, string][] => [
    [goalEn, 'Text.'],
    [title, body],
  ];
  const open = (title: string, body: string): [string, string][] => [
    [reuseEn, 'Existing kit.'],
    [title, body],
  ];
  const bad = '- ⚠ open: Which one?';
  return [
    { name: 'mini-nl', text: fixture('spec-mini-nl.md'), expected: [] },
    { name: 'mini-en', text: fixture('spec-mini-en.md'), expected: [] },
    { name: 'mini-key-en-headings-nl', text: mini('spec-mini-nl.md', `${keyEnglish}: mini`), expected: [] },
    { name: 'mini-key-nl-headings-en', text: mini('spec-mini-en.md', `${key}: mini`), expected: [] },
    { name: 'mini-en-no-reuse', text: withoutSection(fixture('spec-mini-en.md'), reuseEn), expected: ['sjabloon'] },
    { name: 'mini-nl-no-reuse', text: withoutSection(fixture('spec-mini-nl.md'), reuseNl), expected: ['sjabloon'] },
    { name: 'mini-en-no-goal', text: withoutSection(fixture('spec-mini-en.md'), goalEn), expected: ['sjabloon'] },
    { name: 'mini-en-unknown', text: mini('spec-mini-en.md', `${keyEnglish}: short`), expected: ['sjabloon'] },
    { name: 'mini-nl-unknown', text: mini('spec-mini-nl.md', `${key}: short`), expected: ['sjabloon'] },
    {
      name: 'reuse-en',
      text: specText({ status: 'approved', sections: reuse(reuseEn, 'Existing kit.') }),
      expected: [],
    },
    {
      name: 'reuse-nl',
      text: specText({ status: 'approved', sections: reuse(reuseNl, 'Existing kit.') }),
      expected: [],
    },
    {
      name: 'reuse-en-empty',
      text: specText({ status: 'approved', sections: reuse(reuseEn, '') }),
      expected: ['hergebruik'],
    },
    {
      name: 'reuse-nl-empty',
      text: specText({ status: 'approved', sections: reuse(reuseNl, '') }),
      expected: ['hergebruik'],
    },
    {
      name: 'reuse-absent',
      text: specText({ status: 'approved', sections: [[goalNl, 'Text.']] }),
      expected: ['hergebruik'],
    },
    { name: 'open-en', text: specText({ status: 'approved', sections: open(openEn, bad) }), expected: ['open-vraag'] },
    { name: 'open-nl', text: specText({ status: 'approved', sections: open(openNl, bad) }), expected: ['open-vraag'] },
    {
      name: 'open-en-closed',
      text: specText({ status: 'approved', sections: open(openEn, '- Settled.') }),
      expected: [],
    },
    {
      name: 'shape-en',
      text: specText({ status: 'proposed', sections: [[shapeEn, '- `src/missing/shape.ts`']] }),
      expected: ['vorm'],
    },
    {
      name: 'shape-nl',
      text: specText({ status: 'proposed', sections: [[shapeNl, '- `src/missing/shape.ts`']] }),
      expected: ['vorm'],
    },
    {
      name: 'shape-en-exists',
      text: specText({ status: 'proposed', sections: [[shapeEn, '- `src/exists.ts`']] }),
      expected: [],
    },
    {
      name: 'shape-nl-exists',
      text: specText({ status: 'proposed', sections: [[shapeNl, '- `src/exists.ts`']] }),
      expected: [],
    },
  ];
}

describe('english-conversion-expand/AC-10: check-docs reads the English headings and key', () => {
  let kinds: Map<string, string[]>;
  beforeAll(async () => {
    const files: Record<string, string> = { 'src/exists.ts': 'export {};\n' };
    for (const { name, text } of checkCases()) files[checkFile(name)] = text;
    kinds = new Map();
    for (const { key } of await docsViolations(bareRepo(files))) {
      const [, file = '', kind = ''] = /^docs:(docs\/specs\/[^:]+\.md):(.+)$/.exec(key) ?? [];
      if (CHECK_KINDS.test(kind)) kinds.set(file, [...(kinds.get(file) ?? []), kind].sort());
    }
  }, 120_000);

  test.each(checkCases().map(({ name, expected }): [string, string[]] => [name, expected]))(
    'english-conversion-expand/AC-10: the check-docs sheet of %s',
    (name, expected) => {
      expect(kinds.get(checkFile(name)) ?? []).toStrictEqual(expected);
    },
  );
});

// --- check-docs path markers (AC-10) --------------------------------------------------------------------------------------

const deadPath = (name: string): string => `\`src/missing/${name}.ts\``;

function deadPathSpec(markers: [string, string, string]): string {
  const [fresh, example, withdrawn] = markers;
  const marked = [
    `${deadPath('one')} ${fresh}`,
    `${deadPath('two')} ${example}`,
    `${deadPath('three')} ${withdrawn}`,
  ].join(', ');
  const body = `Mentions ${marked}, ${deadPath('plain')} and\n${deadPath('next')}\n  ${withdrawn}.`;
  return specText({
    status: 'approved',
    sections: [
      [heading('Goal')[1], body],
      [heading('Reuse and UX')[1], 'Existing kit.'],
      [heading('Acceptance criteria')[1], '- **dead/AC-1** — Given something.'],
    ],
  });
}

describe('english-conversion-expand/AC-10: check-docs reads the English path markers', () => {
  let paths: Map<string, string[]>;
  const markers: Record<string, [string, string, string]> = {
    dutch: [NEW_NL, EXAMPLE_NL, WITHDRAWN_NL],
    english: [NEW_EN, EXAMPLE_EN, WITHDRAWN_EN],
    mixed: [NEW_EN, EXAMPLE_NL, WITHDRAWN_EN],
  };
  beforeAll(async () => {
    const files: Record<string, string> = {
      'test/dead.test.ts': '// dead-dutch/AC-1 dead-english/AC-1 dead-mixed/AC-1\n',
    };
    for (const [name, set] of Object.entries(markers))
      files[checkFile(`dead-${name}`)] = deadPathSpec(set).replace('dead/AC-1', `dead-${name}/AC-1`);
    paths = new Map();
    for (const { key } of await docsViolations(bareRepo(files))) {
      const [, file = '', dead = ''] = /^docs:(docs\/specs\/[^:]+\.md):dood-pad:(.+)$/.exec(key) ?? [];
      if (dead !== '') paths.set(file, [...(paths.get(file) ?? []), dead].sort());
    }
  }, 120_000);

  test.each(['dutch', 'english', 'mixed'])(
    'english-conversion-expand/AC-10: a %s marker after a path excuses it, also on the next line, and only the plain path is dead',
    (name) => {
      expect(paths.get(checkFile(`dead-${name}`)) ?? []).toStrictEqual(['src/missing/plain.ts']);
    },
  );
});

// --- AC-11: ADR revision lines and withdrawn ACs --------------------------------------------------------------------------

interface RevisionSide {
  body: string;
  revisions: string[];
}
interface RevisionCase {
  name: string;
  base: RevisionSide;
  head: RevisionSide;
  expected: string;
}
interface RevisionCases {
  dutchStatus: string;
  runs: RevisionCase[];
  labelled: RevisionCase[];
}
const REVISIONS = unsafeCast<RevisionCases>(
  data('revision-cases.json'),
  'revision-cases.json has the shape of RevisionCases',
);
const ADR = 'docs/template/adr/0012-demo.md';
const adrText = (status: string, { body, revisions }: RevisionSide): string =>
  fixture('adr-template.md')
    .replace('{{status}}', status)
    .replace('{{body}}', body)
    .replace('{{revisions}}', revisions.join('\n'));
const transition = (base: string, head: string): string => beslisOvergang(ADR, base, head).uitslag;

describe('english-conversion-expand/AC-11: nieuweHerzieningsregel through beslisOvergang', () => {
  test.each(REVISIONS.runs)('english-conversion-expand/AC-11: $name gives $expected in the three runs', (one) => {
    const dutch = (side: RevisionSide) => adrText(REVISIONS.dutchStatus, side);
    expect(transition(dutch(one.base), dutch(one.head)), 'Dutch base and Dutch head').toBe(one.expected);
    const copy = (side: RevisionSide) => g2Copy(dutch(side), ['adrStatus', ...DEEL_D]);
    expect(transition(copy(one.base), copy(one.head)), 'English base and English head').toBe(one.expected);
    expect(transition(dutch(one.base), copy(one.head)), 'Dutch base and English head').toBe(one.expected);
  });

  test('english-conversion-expand/AC-11: the English copy of a revision line is a Revised: line', () => {
    const [label, englishLabel] = pair('revisionLabel', 0);
    const side = REVISIONS.runs[0]?.head ?? { body: '', revisions: [] };
    const copy = g2Copy(adrText(REVISIONS.dutchStatus, side), ['adrStatus', ...DEEL_D]);
    expect(copy).toContain(`\n${englishLabel} `);
    expect(copy).not.toContain(`\n${label} `);
  });

  test.each(REVISIONS.labelled)('english-conversion-expand/AC-11: $name gives $expected', (one) => {
    const text = (side: RevisionSide) => adrText('accepted', side);
    expect(transition(text(one.base), text(one.head))).toBe(one.expected);
  });
});

describe('english-conversion-expand/AC-11: Withdrawn by ADR in ac-dekking', () => {
  const leads = unsafeCast<{ leads: Record<string, string> }>(
    data('withdrawn-cases.json'),
    'withdrawn-cases.json holds leads',
  ).leads;
  const text = (lead: string): string => fixture('spec-withdrawn.md').replace('{{lead}}', lead);
  const withdrawn = (lead: string, status: string): string[] => {
    const spec = text(lead);
    const adr = adrText(status, { body: 'Text.', revisions: [] });
    const eigen = specNamen(SPEC_FILE, spec).eigen;
    return [
      ...vervallenAcs({ file: SPEC_FILE, text: spec, eigen }, [SPEC_FILE, ADR], (file) => (file === ADR ? adr : spec)),
    ];
  };

  test('english-conversion-expand/AC-11: an AC withdrawn by an accepted ADR counts as withdrawn in either language', () => {
    for (const status of [REVISIONS.dutchStatus, 'accepted']) {
      expect(withdrawn(leads['dutch'] ?? '', status), `Dutch AC, ${status} ADR`).toStrictEqual(['AC-1']);
      expect(withdrawn(leads['english'] ?? '', status), `English AC, ${status} ADR`).toStrictEqual(['AC-1']);
    }
  });

  test('english-conversion-expand/AC-11: a proposed ADR, another number, a missing number or a misplaced phrase withdraws nothing', () => {
    expect(withdrawn(leads['english'] ?? '', 'proposed')).toStrictEqual(withdrawn(leads['dutch'] ?? '', 'proposed'));
    for (const name of ['misplaced', 'misplacedEnglish', 'withoutNumber', 'otherNumber'])
      expect(withdrawn(leads[name] ?? '', 'accepted'), name).toStrictEqual([]);
  });

  test('english-conversion-expand/AC-11: dekkingVanSpec leaves a withdrawn AC out of the living ones in either language', () => {
    const coverage = (lead: string) => {
      const spec = text(lead);
      const adr = adrText('accepted', { body: 'Text.', revisions: [] });
      const boom = {
        bestanden: [SPEC_FILE, ADR],
        lees: (file: string) => (file === ADR ? adr : file === SPEC_FILE ? spec : null),
      };
      return dekkingVanSpec({ file: SPEC_FILE, text: spec }, boom);
    };
    expect(coverage(leads['english'] ?? '').vervallen).toStrictEqual(['AC-1']);
    expect(coverage(leads['english'] ?? '').levend).toStrictEqual(['AC-2']);
    expect(coverage(leads['english'] ?? '')).toStrictEqual(coverage(leads['dutch'] ?? ''));
  });
});

// --- AC-12: the double run of ac-toets and spec-koppen --------------------------------------------------------------------

const CORPUS_FILE = 'docs/template/specs/corp.md';
const acIdsUpTo = (count: number): string[] => Array.from({ length: count }, (_, index) => `AC-${String(index + 1)}`);

interface Readings {
  acToets: string[];
  toetsPad: string[];
  koppen: string[];
}

function readings(base: string, head: string, built: [before: number, now: number]): Readings {
  const toen = { file: CORPUS_FILE, tekst: base };
  const named = acIdsUpTo(built[1])
    .map((id) => `corp/${id}`)
    .join(' ');
  return {
    acToets: acToetsViolations({ file: CORPUS_FILE, nu: head, toen }, new Set()).map((violation) => violation.key),
    toetsPad: toetsPadViolations(
      { file: CORPUS_FILE, nu: head, toen },
      { gebouwdNu: new Set(acIdsUpTo(built[1])), gebouwdToen: new Set(acIdsUpTo(built[0])), lees: () => named },
    ).map((violation) => violation.key),
    koppen: specKoppenViolations({ file: CORPUS_FILE, text: head, oud: base })
      .map((violation) => canonicalKey(violation.key))
      .sort(),
  };
}

const runReadings = (head: string, built: [number, number], [baseLang, headLang]: [Lang, Lang]): Readings =>
  readings(side(fixture('corpus-base.md'), baseLang), side(head, headLang), built);

describe('english-conversion-expand/AC-12: the double run of ac-toets and spec-koppen', () => {
  const expectation = unsafeCast<{ contains: string[]; absent: string[]; quoted: string }>(
    data('corpus-expect.json'),
    'corpus-expect.json has the declared shape',
  );

  test('english-conversion-expand/AC-12: the copy writes the English forms in their positions and leaves a quoted heading alone', () => {
    const copy = english(fixture('corpus-base.md'));
    for (const found of expectation.contains) expect(copy, found).toContain(found);
    for (const gone of expectation.absent) expect(copy, gone).not.toContain(gone);
    expect(copy).toContain(expectation.quoted);
  });

  test('english-conversion-expand/AC-12: acItems gives the same normalised AC text for the Dutch spec and its copy', () => {
    const eigen = new Set(['corp']);
    const dutch = acItems(fixture('corpus-base.md'), eigen).map((item) => item.tekst);
    expect(dutch).toHaveLength(5);
    expect(acItems(english(fixture('corpus-base.md')), eigen).map((item) => item.tekst)).toStrictEqual(dutch);
  });

  test('english-conversion-expand/AC-12: normaliseer maps Withdrawn by ADR 0012 to Vervallen door ADR 0012 in an AC item', () => {
    const eigen = new Set(['corp']);
    const item = (marker: string): string => `- **corp/AC-1** — ${marker} 0012 — the old rule. Was: something.`;
    const dutch = acItems(item('Vervallen door ADR'), eigen).map((one) => one.tekst);
    expect(dutch).toHaveLength(1);
    expect(acItems(item('Withdrawn by ADR'), eigen).map((one) => one.tekst)).toStrictEqual(dutch);
    expect(normaliseer('Withdrawn by ADR 0012')).toBe(normaliseer('Vervallen door ADR 0012'));
  });

  test('english-conversion-expand/AC-12: normaliseer does not map a lower-case withdrawn by ADR', () => {
    const lower = 'withdrawn by ADR 0012';
    expect(normaliseer(lower)).toBe(lower);
    expect(normaliseer(lower)).not.toBe(normaliseer('Vervallen door ADR 0012'));
  });

  test.each(RUNS)(
    'english-conversion-expand/AC-12: an unchanged spec reports nothing, %s and %s',
    (baseLang, headLang) => {
      const found = runReadings(fixture('corpus-base.md'), [5, 5], [baseLang, headLang]);
      expect(found, runName([baseLang, headLang])).toStrictEqual({ acToets: [], toetsPad: [], koppen: [] });
    },
  );

  test('english-conversion-expand/AC-12: the Dutch run on a changed spec finds the new AC, the new Toets path and the headings', () => {
    const head = fixture('corpus-head.md');
    const line = head.split('\n').findIndex((one) => one.startsWith('- **corp/AC-6**')) + 1;
    expect(runReadings(head, [5, 7], ['dutch', 'dutch'])).toStrictEqual({
      acToets: [`docs:ac-toets:${CORPUS_FILE}:${String(line)}:AC-6`],
      toetsPad: [`docs:ac-toets:${CORPUS_FILE}:AC-7:nieuw:test/corp.test.ts`],
      koppen: [kopKeyOf('kop-leeg', 'Also affects'), kopKeyOf('kop-ontbreekt', 'Open questions')],
    });
  });

  test.each(RUNS)(
    'english-conversion-expand/AC-12: a changed spec gives the Dutch result, %s and %s',
    (baseLang, headLang) => {
      const head = fixture('corpus-head.md');
      const expected = runReadings(head, [5, 7], ['dutch', 'dutch']);
      expect(expected.acToets, 'the Dutch run is not vacuous').toHaveLength(1);
      expect(runReadings(head, [5, 7], [baseLang, headLang]), runName([baseLang, headLang])).toStrictEqual(expected);
    },
  );
});

function kopKeyOf(kind: string, englishHeading: string): string {
  return `docs:${CORPUS_FILE}:${kind}:${heading(englishHeading)[0]}`;
}

// --- AC-13: norm words under How (not a norm) -----------------------------------------------------------------------------

interface HoeCases {
  dutchHead: string;
  englishHeads: string[];
  normWords: [string, string][];
  descriptive: string[];
  fencedBody: string;
  afterSection: string;
}
const HOE = unsafeCast<HoeCases>(data('hoe-cases.json'), 'hoe-cases.json has the shape of HoeCases');
const RULES = '.claude/rules/api.md';

async function hoeNorm(head: string, body: string, after = ''): Promise<string[]> {
  const text = fixture('rules-template.md').replace('{{head}}', head).replace('{{body}}', body);
  const violations = await docsViolations(bareRepo({ [RULES]: `${text}${after}` }));
  return violations.filter(({ key }) => key.includes(':hoe-norm:')).map(({ key }) => key);
}
const hoeKey = (word: string): string => `docs:${RULES}:hoe-norm:${word}`;

describe('english-conversion-expand/AC-13: check-docs rule 12 reads the English heading and norm words', () => {
  test.each(HOE.englishHeads)(
    'english-conversion-expand/AC-13: the heading %s opens a section that is checked',
    async (head) => {
      expect(await hoeNorm(head, '- Handlers must be thin.')).toStrictEqual([hoeKey('must')]);
    },
  );

  test('english-conversion-expand/AC-13: each norm word is reported under the English heading, with its raw word in the key', async () => {
    for (const [word, line] of HOE.normWords)
      expect(await hoeNorm(HOE.englishHeads[0] ?? '', line), line).toStrictEqual([hoeKey(word)]);
  });

  test('english-conversion-expand/AC-13: may not and exclusively are reported under the Dutch heading too', async () => {
    for (const [word, line] of HOE.normWords)
      expect(await hoeNorm(HOE.dutchHead, line), line).toStrictEqual([hoeKey(word)]);
  });

  test('english-conversion-expand/AC-13: required and other descriptive words stay outside the norm words, under both headings', async () => {
    for (const head of [HOE.dutchHead, ...HOE.englishHeads])
      for (const line of HOE.descriptive) expect(await hoeNorm(head, line), `${head}: ${line}`).toStrictEqual([]);
  });

  test('english-conversion-expand/AC-13: the section ends at the next heading and a code block is not read', async () => {
    const head = HOE.englishHeads[2] ?? '';
    expect(await hoeNorm(head, '- Plain text.', HOE.afterSection)).toStrictEqual([]);
    expect(await hoeNorm(head, HOE.fencedBody)).toStrictEqual([]);
  });

  test('english-conversion-expand/AC-13: a file with a Dutch and an English section reports both', async () => {
    const dutch = await hoeNorm(
      HOE.dutchHead,
      '- Never call `x`.',
      `\n${HOE.englishHeads[0] ?? ''}\n\n- Exclusively via \`x\`.\n`,
    );
    expect(dutch.sort()).toStrictEqual([hoeKey('exclusively'), hoeKey('never')]);
  });
});

// --- AC-31: CHANGED and AC text holds in ac-tekst -------------------------------------------------------------------------

interface AcTextCase {
  name: string;
  base: string[];
  head: string[];
  expected: string[];
}
const AC_TEXT = unsafeCast<{ runs: AcTextCase[]; english: AcTextCase[] }>(
  data('ac-text-cases.json'),
  'ac-text-cases.json holds the run lists',
);
const AC_SPEC = 'docs/template/specs/x.md';
const AC_TEST = 'test/x.test.ts';

const testText = (lines: string[]): string => [...lines, "test('xn/AC-1: does something', () => {});", ''].join('\n');
function treeOf(files: Record<string, string>) {
  return { bestanden: Object.keys(files), lees: (file: string) => files[file] ?? null };
}
function acTextKeys(base: string[], head: string[], [baseLang, headLang]: [Lang, Lang]): string[] {
  const spec = fixture('ac-text-spec.md');
  const tree = (lines: string[], lang: Lang) =>
    treeOf({ [AC_SPEC]: side(spec, lang), [AC_TEST]: side(testText(lines), lang) });
  return acTekstViolations({ basis: tree(base, baseLang), nu: tree(head, headLang), hernoemd: {} }).map(
    (violation) => violation.key,
  );
}

describe('english-conversion-expand/AC-31: ac-tekst reads CHANGED and AC text holds', () => {
  // CHANGED (english-conversion-comments/AC-6): the case "an old marker relabelled with a translated remainder" now
  // expects no violation: a marker whose Dutch reason is translated is the same marker (spec english-conversion-comments,
  // D13, Check rule 5).
  test.each(AC_TEXT.english)('english-conversion-expand/AC-31: $name', (one) => {
    expect(acTextKeys(one.base, one.head, ['dutch', 'dutch'])).toStrictEqual(one.expected);
  });

  test.each(AC_TEXT.runs)('english-conversion-expand/AC-31: $name, in the three runs', (one) => {
    expect(acTextKeys(one.base, one.head, ['dutch', 'dutch']), 'Dutch base and Dutch head').toStrictEqual(one.expected);
    for (const run of RUNS.slice(1))
      expect(acTextKeys(one.base, one.head, run), runName(run)).toStrictEqual(one.expected);
  });

  test('english-conversion-expand/AC-31: the copy writes CHANGED and AC text holds', () => {
    const copy = english(testText(AC_TEXT.runs[1]?.head ?? []));
    const [, changed] = pair('testChangeMarker', 0);
    const [, holds] = pair('acTextHolds', 0);
    expect(copy).toContain(holds);
    expect(copy).not.toContain(pair('acTextHolds', 0)[0]);
    expect(english(testText(AC_TEXT.runs[0]?.head ?? []))).toContain(`${changed} (xn/AC-1)`);
  });
});

// --- AC-33: (not yet built) -----------------------------------------------------------------------------------------------

const MARKED_SPEC = 'docs/template/specs/mk.md';
const withMarker = (marker: string): string => fixture('marker-spec.md').replace('{{marker}}', marker);

describe('english-conversion-expand/AC-33: the AC marker in document-state', () => {
  test('english-conversion-expand/AC-33: MARKERING, the form tools write, stays Dutch', () => {
    expect(MARKERING).toBe(CONSTANTS.marker);
  });

  test('english-conversion-expand/AC-33: acIds reports the Dutch and the English marker in gemarkeerd', () => {
    for (const marker of [CONSTANTS.marker, CONSTANTS.markerEnglish]) {
      const ids = acIds(withMarker(marker));
      expect([...ids.alle].sort(), marker).toStrictEqual(['mk/AC-1', 'mk/AC-2']);
      expect([...ids.gemarkeerd], marker).toStrictEqual(['mk/AC-1']);
    }
    expect([...acIds(withMarker('')).gemarkeerd]).toStrictEqual([]);
  });

  test('english-conversion-expand/AC-33: a marker without its space, or not directly after the id, is no marker in either language', () => {
    for (const marker of [CONSTANTS.marker, CONSTANTS.markerEnglish]) {
      expect([...acIds(withMarker(marker.trim())).gemarkeerd], `${marker.trim()} without a space`).toStrictEqual([]);
      const late = fixture('marker-late.md').replace('{{marker}}', marker);
      expect([...acIds(late).gemarkeerd], `${marker} late in the line`).toStrictEqual([]);
    }
  });

  test('english-conversion-expand/AC-33: the digest drops either marker, so adding or removing one is no content change', () => {
    const plain = documentInfo(MARKED_SPEC, withMarker(''));
    expect(plain, 'the spec without a marker is a valid document').not.toBeNull();
    for (const marker of [CONSTANTS.marker, CONSTANTS.markerEnglish]) {
      const info = documentInfo(MARKED_SPEC, withMarker(marker));
      expect(info?.digest, marker).toBe(plain?.digest);
      expect(info?.canonical, marker).toBe(plain?.canonical);
    }
  });

  test('english-conversion-expand/AC-33: adding or removing the English marker on an approved spec is free', () => {
    const [plain, dutch, englishMarked] = [
      withMarker(''),
      withMarker(CONSTANTS.marker),
      withMarker(CONSTANTS.markerEnglish),
    ];
    expect(beslisOvergang(MARKED_SPEC, plain, dutch).uitslag).toBe('vrij');
    expect(beslisOvergang(MARKED_SPEC, plain, englishMarked).uitslag).toBe('vrij');
    expect(beslisOvergang(MARKED_SPEC, englishMarked, plain).uitslag).toBe('vrij');
    expect(beslisOvergang(MARKED_SPEC, dutch, englishMarked).uitslag).toBe('vrij');
  });
});

describe('english-conversion-expand/AC-33: check-docs reads the marker', () => {
  const rulebookKeys = async (): Promise<string[]> => {
    const files = { 'docs/framework.md': fixture('rulebook.md'), 'src/leeg.ts': 'export {};\n' };
    const violations = await docsViolations(bareRepo(files));
    return violations
      .map(({ key }) => key)
      .filter((key) => key.startsWith('docs:docs/framework.md:') && /:(?:markering|pad):/.test(key))
      .sort();
  };

  test('english-conversion-expand/AC-33: rule 9 accepts (not yet built) after a missing path and refuses it after an existing one', async () => {
    expect(await rulebookKeys()).toStrictEqual([
      'docs:docs/framework.md:markering:package.json',
      'docs:docs/framework.md:markering:src/leeg.ts',
      'docs:docs/framework.md:pad:src/komt/zonder.ts',
    ]);
  });

  test('english-conversion-expand/AC-33: a new AC line with (not yet built) is refused as the Dutch form is, an old one is not', async () => {
    const dir = maakRepo({ extraBestanden: { [MARKED_SPEC]: fixture('marker-base.md') } });
    writeFileSync(path.join(dir, MARKED_SPEC), fixture('marker-head.md'));
    git(dir, undefined, 'add', '-A');
    git(dir, '2026-11-05T12:00:00Z', 'commit', '-q', '-m', 'head tree');
    const keys = (await docsKrimp(dir)).map(({ key }) => key).filter((key) => key.includes(':merkteken:'));
    expect(keys.sort()).toStrictEqual([`docs:${MARKED_SPEC}:merkteken:AC-2`, `docs:${MARKED_SPEC}:merkteken:AC-3`]);
  }, 120_000);
});

// --- AC-34: both names at once --------------------------------------------------------------------------------------------

interface Outcome {
  refused: boolean;
  message: string | undefined;
}
/** documentInfo refuses by returning null or by throwing; either is an error, a throw carries its message. */
function outcomeOf(run: () => unknown): Outcome {
  try {
    return { refused: run() === null, message: undefined };
  } catch (error) {
    return { refused: true, message: error instanceof Error ? error.message : String(error) };
  }
}

const bothKey = (file: string): string =>
  `${file}: key "${pair('specFrontKey', 0)[0]}" and "${pair('specFrontKey', 0)[1]}" both present`;
const bothHeading = (file: string, [dutch, englishHeading]: Pair): string =>
  `${file}: heading "## ${dutch}" and "## ${englishHeading}" both present`;
/** A spec with both the Dutch and the English front-matter key. */
const bothKeys = (value: string): string =>
  fixture('spec-mini-nl.md').replace(
    `${pair('specFrontKey', 0)[0]}: mini`,
    `${pair('specFrontKey', 0)[0]}: mini\n${pair('specFrontKey', 0)[1]}: ${value}`,
  );
/** The Dutch full spec with the English heading of the pair added after the Dutch one. */
const bothHeadings = ([dutch, englishHeading]: Pair): string =>
  fixture('spec-full-nl.md').replace(`## ${dutch}\n`, `## ${englishHeading}\n\nText.\n\n## ${dutch}\n`);

describe('english-conversion-expand/AC-34: spec-koppen refuses both names', () => {
  const messages = (text: string): string[] =>
    specKoppenViolations({ file: SPEC_FILE, text, oud: null }).map((violation) => violation.message);

  test.each(['mini', 'short'])(
    'english-conversion-expand/AC-34: both template keys with the value %s are an error',
    (value) => {
      expect(messages(bothKeys(value))).toContain(bothKey(SPEC_FILE));
    },
  );

  test.each(HEADINGS)(
    'english-conversion-expand/AC-34: both headings %s and %s are an error',
    (dutch, englishHeading) => {
      expect(messages(bothHeadings([dutch, englishHeading]))).toContain(
        bothHeading(SPEC_FILE, [dutch, englishHeading]),
      );
    },
  );

  test('english-conversion-expand/AC-34: a spec with one name per heading and key, in either language, has no such error', () => {
    for (const name of [
      'spec-full-nl.md',
      'spec-full-en.md',
      'spec-full-mixed.md',
      'spec-mini-nl.md',
      'spec-mini-en.md',
    ])
      expect(
        messages(fixture(name)).filter((message) => message.includes('both present')),
        name,
      ).toStrictEqual([]);
  });

  test('english-conversion-expand/AC-34: the full Dutch heading does not hide an empty English twin', () => {
    const text = `${fixture('spec-full-nl.md')}\n## ${heading('Goal')[1]}\n\nn/a\n`;
    expect(messages(text)).toContain(bothHeading(SPEC_FILE, heading('Goal')));
  });
});

describe('english-conversion-expand/AC-34: check-docs refuses both names', () => {
  const pairs: Pair[] = [
    heading('Goal'),
    heading('Reuse and UX'),
    heading('Open questions'),
    heading('Copy the shape of'),
  ];
  let messages: Map<string, string[]>;
  const files = (): Record<string, string> => ({
    [checkFile('both-key')]: bothKeys('mini'),
    ...Object.fromEntries(pairs.map((one) => [checkFile(`both-${one[1].replaceAll(' ', '-')}`), bothHeadings(one)])),
  });
  beforeAll(async () => {
    messages = new Map();
    for (const { message } of await docsViolations(bareRepo(files()))) {
      const file = /^(docs\/specs\/[^:]+\.md):/.exec(message)?.[1] ?? '';
      messages.set(file, [...(messages.get(file) ?? []), message]);
    }
  }, 120_000);

  test('english-conversion-expand/AC-34: both template keys are an error with the exact message', () => {
    expect(messages.get(checkFile('both-key'))).toContain(bothKey(checkFile('both-key')));
  });

  test.each(pairs)(
    'english-conversion-expand/AC-34: both headings %s and %s are an error with the exact message',
    (dutch, englishHeading) => {
      const file = checkFile(`both-${englishHeading.replaceAll(' ', '-')}`);
      expect(messages.get(file)).toContain(bothHeading(file, [dutch, englishHeading]));
    },
  );
});

describe('english-conversion-expand/AC-34: documentInfo refuses both names', () => {
  const file = 'docs/template/specs/both.md';

  test('english-conversion-expand/AC-34: a spec with one name per key and heading is a valid document in either language', () => {
    for (const name of ['spec-full-nl.md', 'spec-full-en.md', 'spec-mini-nl.md', 'spec-mini-en.md'])
      expect(documentInfo(file, fixture(name))?.kind, name).toBe('spec');
  });

  test('english-conversion-expand/AC-34: both template keys are an error', () => {
    const outcome = outcomeOf(() => documentInfo(file, bothKeys('mini')));
    expect(outcome.refused, 'documentInfo refuses a spec with both keys').toBe(true);
    if (outcome.message !== undefined) expect(outcome.message).toBe(bothKey(file));
  });

  test.each([heading('Goal'), heading('Edge cases'), heading('Reuse and UX')])(
    'english-conversion-expand/AC-34: both headings %s and %s are an error',
    (dutch, englishHeading) => {
      const outcome = outcomeOf(() => documentInfo(file, bothHeadings([dutch, englishHeading])));
      expect(outcome.refused, 'documentInfo refuses a spec with both headings').toBe(true);
      if (outcome.message !== undefined) expect(outcome.message).toBe(bothHeading(file, [dutch, englishHeading]));
    },
  );
});

// --- AC-10 (D9): Test: needs no letter, digit or underscore before it -----------------------------------------------------

describe('english-conversion-expand/AC-10: Test: directly after a word character is no field', () => {
  const glued = ['UnitTest:', 'a_Test:', '9Test:'];
  const itemWith = (label: string): string =>
    `---\nstatus: approved\nnamespace: demo\n---\n\n- **demo/AC-1** — Given something.\n  ${label} ${TEST_PATH}\n`;

  test('english-conversion-expand/AC-10: geldigeToets refuses UnitTest:, a_Test: and 9Test: before a backticked test path', () => {
    expectNegativeTable({
      base: `Given something. ${TOETS_EN} ${TEST_PATH}`,
      check: geldigeToets,
      cases: glued.map((label) => ({
        name: `${label} glued to a word character`,
        change: (base: string) => base.replace(TOETS_EN, label),
      })),
    });
  });

  test.each(glued)('english-conversion-expand/AC-10: acToets reports an AC whose only %s is no Toets path', (label) => {
    const keys = acToetsViolations({ file: SPEC_FILE, nu: itemWith(label), toen: null }, new Set()).map(
      (violation) => violation.key,
    );
    expect(keys).toStrictEqual([`docs:ac-toets:${SPEC_FILE}:6:AC-1`]);
  });

  test.each(glued)(
    'english-conversion-expand/AC-10: toetsPad treats %s as no Toets path, as it does a loose Test:',
    (label) => {
      const keys = (text: string) =>
        toetsPadViolations(
          { file: SPEC_FILE, nu: text, toen: null },
          { gebouwdNu: new Set(['AC-1']), gebouwdToen: new Set(), lees: () => null },
        ).map((violation) => violation.key);
      expect(keys(itemWith(label))).toStrictEqual([]);
      expect(keys(itemWith(TOETS_EN)), 'control: a loose Test: with a missing file is reported').toStrictEqual([
        `docs:ac-toets:${SPEC_FILE}:AC-1:bestaat-niet:test/demo.test.ts`,
      ]);
    },
  );

  test.each(glued)('english-conversion-expand/AC-10: normaliseer leaves %s unchanged', (label) => {
    const text = `Given something. ${label} ${TEST_PATH}`;
    expect(normaliseer(text)).toBe(text);
    expect(normaliseer(text)).not.toContain('Toets:');
  });

  test('english-conversion-expand/AC-10: the Dutch Toets: keeps its reading after a word character', () => {
    expect(geldigeToets(`Given something. UnitToets: ${TEST_PATH}`)).toBe(true);
    expect(geldigeToets(`Given something. a_Toets: ${TEST_PATH}`)).toBe(true);
    expect(geldigeToets(`The field \`${TOETS_NL}\` ${TEST_PATH}`)).toBe(false);
  });
});

// --- AC-12 (D9): the English markers are dropped only directly after a closing backtick -----------------------------------

describe('english-conversion-expand/AC-12: (new), (example) and (withdrawn) are markers only after a closing backtick', () => {
  const markers = [NEW_EN, EXAMPLE_EN, WITHDRAWN_EN];
  const spec = (body: string): string =>
    `---\nstatus: approved\nnamespace: demo\n---\n\n- **demo/AC-1** — ${body}\n  ${TOETS_NL} ${TEST_PATH}\n`;

  test.each(markers)('english-conversion-expand/AC-12: %s inside AC prose stays in the normalised text', (marker) => {
    const prose = normaliseer(`Given a ${marker} member. ${TOETS_NL} ${TEST_PATH}`);
    expect(prose).toContain(marker);
    expect(prose).not.toBe(normaliseer(`Given a member. ${TOETS_NL} ${TEST_PATH}`));
  });

  test.each(markers)('english-conversion-expand/AC-12: removing %s from AC prose is a changed AC item', (marker) => {
    // Both items name no test file, so an item is reported exactly when its normalised text differs from the base.
    const item = (body: string): string => spec(body).replace(`${TOETS_NL} ${TEST_PATH}`, `${TOETS_NL} it works`);
    const reported = (dutch: string) =>
      acToetsViolations(
        {
          file: SPEC_FILE,
          nu: item('Given a member.'),
          toen: { file: SPEC_FILE, tekst: item(`Given a ${dutch} member.`) },
        },
        new Set(),
      ).map((violation) => violation.key);
    expect(reported(marker)).toStrictEqual([`docs:ac-toets:${SPEC_FILE}:6:AC-1`]);
  });

  test.each([NEW_NL, EXAMPLE_NL, WITHDRAWN_NL])(
    'english-conversion-expand/AC-12: removing the Dutch %s from AC prose is no changed item',
    (marker) => {
      const item = (body: string): string => spec(body).replace(`${TOETS_NL} ${TEST_PATH}`, `${TOETS_NL} it works`);
      expect(
        acToetsViolations(
          {
            file: SPEC_FILE,
            nu: item('Given a member.'),
            toen: { file: SPEC_FILE, tekst: item(`Given a ${marker} member.`) },
          },
          new Set(),
        ),
      ).toStrictEqual([]);
    },
  );

  test.each(markers)('english-conversion-expand/AC-12: %s directly after a backticked path is dropped', (marker) => {
    const bare = normaliseer(`Given something. ${TOETS_NL} ${TEST_PATH}`);
    expect(normaliseer(`Given something. ${TOETS_NL} ${TEST_PATH} ${marker}`), 'a space').toBe(bare);
    expect(normaliseer(`Given something. ${TOETS_NL} ${TEST_PATH}${marker}`), 'no space').toBe(bare);
    expect(normaliseer(`Given something. ${TOETS_NL} ${TEST_PATH}\n  ${marker}`), 'one line break').toBe(bare);
  });

  test('english-conversion-expand/AC-12: the Dutch (nieuw) in prose is still dropped wherever it stands', () => {
    expect(normaliseer(`Given a ${NEW_NL} member.`)).toBe(normaliseer('Given a member.'));
    expect(normaliseer(`Given a ${EXAMPLE_NL} member.`)).toBe(normaliseer('Given a member.'));
    expect(normaliseer(`Given a ${WITHDRAWN_NL} member.`)).toBe(normaliseer('Given a member.'));
  });
});

// --- AC-31: a relabelled Toets: with a new CHANGED line is still reported ------------------------------------------------

describe('english-conversion-expand/AC-31: relabelling the Toets: of an item does not hide a new CHANGED line', () => {
  const spec = (label: string): string =>
    `---\nstatus: goedgekeurd\nnamespace: xn\n---\n\n# X\n\n## Acceptatiecriteria\n\n- **xn/AC-1** — Given something.\n  ${label} \`${AC_TEST}\`\n- **xn/AC-2** — Something else.\n`;
  const keys = (headLabel: string, headLines: string[]): string[] =>
    acTekstViolations({
      basis: treeOf({ [AC_SPEC]: spec(TOETS_NL), [AC_TEST]: testText([]) }),
      nu: treeOf({ [AC_SPEC]: spec(headLabel), [AC_TEST]: testText(headLines) }),
      hernoemd: {},
    }).map((violation) => violation.key);
  const [, changed] = pair('testChangeMarker', 0);
  const [, holds] = pair('acTextHolds', 0);

  test('english-conversion-expand/AC-31: Toets: relabelled to Test: with a new CHANGED line is reported as without the relabel', () => {
    const lines = [`// ${changed} (xn/AC-1): also update.`];
    expect(keys(TOETS_NL, lines), 'without the relabel').toStrictEqual(['docs:ac-tekst:x:AC-1']);
    expect(keys(TOETS_EN, lines), 'with the relabel').toStrictEqual(['docs:ac-tekst:x:AC-1']);
  });

  test('english-conversion-expand/AC-31: the relabel with a new CHANGED line and AC text holds is not reported', () => {
    expect(keys(TOETS_EN, [`// ${changed} (xn/AC-1): only the name; ${holds}.`])).toStrictEqual([]);
  });
});

// --- AC-34: both names at once, strict ------------------------------------------------------------------------------------

describe('english-conversion-expand/AC-34: documentInfo returns null and the gate fails closed', () => {
  const file = 'docs/template/specs/both.md';
  const approved = (text: string): string => text.replace('status: voorstel', 'status: goedgekeurd');
  const [goalNl, goalEn] = heading('Goal');

  test('english-conversion-expand/AC-34: both template keys give null, not a throw', () => {
    expect(documentInfo(file, bothKeys('mini'))).toBeNull();
  });

  test.each([heading('Goal'), heading('Edge cases'), heading('Reuse and UX')])(
    'english-conversion-expand/AC-34: both headings %s and %s give null, not a throw',
    (dutch, englishHeading) => {
      expect(documentInfo(file, bothHeadings([dutch, englishHeading]))).toBeNull();
    },
  );

  test('english-conversion-expand/AC-34: beslisOvergang refuses an approved spec whose head gains both Doel and Goal', () => {
    const base = approved(fixture('spec-full-nl.md'));
    const head = approved(bothHeadings([goalNl, goalEn]));
    expect(documentInfo(file, base)?.status).toBe('goedgekeurd');
    expect(beslisOvergang(file, base, head).uitslag).toBe('geweigerd');
    expect(beslisOvergang(file, base, base).uitslag, 'control: no change is free').toBe('vrij');
  });

  const hidden: [string, string][] = [
    ['both in a backtick fence', `\`\`\`\n## ${goalNl}\n## ${goalEn}\n\`\`\``],
    ['both in a tilde fence', `~~~\n## ${goalNl}\n## ${goalEn}\n~~~`],
    ['the English one in a backtick fence', `\`\`\`md\n## ${goalEn}\n\`\`\``],
    ['the English one in a tilde fence', `~~~\n## ${goalEn}\n~~~`],
    ['the English one in a multi-line closed comment', `<!--\n## ${goalEn}\n-->`],
    ['both in a multi-line closed comment', `<!--\n## ${goalNl}\n## ${goalEn}\n-->`],
  ];
  test.each(hidden)(
    'english-conversion-expand/AC-34: %s is no heading, so no kop-dubbel and a valid document',
    (_name, block) => {
      const text = `${fixture('spec-full-nl.md')}\n${block}\n`;
      const both = specKoppenViolations({ file, text, oud: null }).filter((violation) =>
        violation.key.includes('kop-dubbel'),
      );
      expect(both).toStrictEqual([]);
      expect(documentInfo(file, text)).not.toBeNull();
    },
  );

  test('english-conversion-expand/AC-34: a real English heading beside the Dutch one is still refused after a fenced example', () => {
    const text = `${fixture('spec-full-nl.md')}\n\`\`\`\n## ${goalEn}\n\`\`\`\n\n## ${goalEn}\n\nText.\n`;
    expect(documentInfo(file, text)).toBeNull();
    expect(specKoppenViolations({ file, text, oud: null }).map((violation) => canonicalKey(violation.key))).toContain(
      `docs:${file}:kop-dubbel:${goalNl}`,
    );
  });

  const violationKeys = (text: string): string[] =>
    specKoppenViolations({ file, text, oud: null }).map((violation) => canonicalKey(violation.key));

  test('english-conversion-expand/AC-34: a comment that nothing closes hides nothing, so the later English heading counts', () => {
    const text = `${fixture('spec-full-nl.md')}\n<!-- concept\n\n## ${goalEn}\n\nText.\n`;
    expect(violationKeys(text)).toContain(`docs:${file}:kop-dubbel:${goalNl}`);
    expect(documentInfo(file, text)).toBeNull();
  });

  test('english-conversion-expand/AC-34: a second comment opened on the closing line of the first hides the heading inside it', () => {
    const text = `${fixture('spec-full-nl.md')}\n<!-- a\n--> b <!-- c\n## ${goalEn}\n-->\n`;
    expect(violationKeys(text).filter((key) => key.includes('kop-dubbel'))).toStrictEqual([]);
    expect(documentInfo(file, text)).not.toBeNull();
  });

  test('english-conversion-expand/AC-34: a second comment opened on the closing line and never closed hides nothing', () => {
    const text = `${fixture('spec-full-nl.md')}\n<!-- a\n--> b <!-- c\n## ${goalEn}\n`;
    expect(violationKeys(text)).toContain(`docs:${file}:kop-dubbel:${goalNl}`);
    expect(documentInfo(file, text)).toBeNull();
  });
});

// --- AC-12 (D9): an English marker after the OPENING backtick of an inline literal is prose ------------------------------

describe('english-conversion-expand/AC-12: a marker counts only after the closing backtick of a literal', () => {
  const item = (body: string): string => `---\nstatus: approved\nnamespace: demo\n---\n\n- **demo/AC-1** — ${body}\n`;
  const reported = (base: string, head: string): string[] =>
    acToetsViolations({ file: SPEC_FILE, nu: item(head), toen: { file: SPEC_FILE, tekst: item(base) } }, new Set()).map(
      (violation) => violation.key,
    );

  test('english-conversion-expand/AC-12: normaliseer keeps an inline literal (new) apart from (example)', () => {
    expect(normaliseer(`Display \`${NEW_EN}\` for a new user`)).not.toBe(
      normaliseer(`Display \`${EXAMPLE_EN}\` for a new user`),
    );
  });

  test.each([NEW_EN, EXAMPLE_EN, WITHDRAWN_EN])(
    'english-conversion-expand/AC-12: nederlandseWoorden keeps the inline literal %s byte for byte',
    (marker) => {
      const text = `Display \`${marker}\` for a new user`;
      expect(nederlandseWoorden(text)).toBe(text);
    },
  );

  test('english-conversion-expand/AC-12: nederlandseWoorden keeps (new) in a literal after an earlier literal on the line', () => {
    const text = `Show \`a\` and \`${NEW_EN}\` here`;
    expect(nederlandseWoorden(text)).toBe(text);
  });

  test('english-conversion-expand/AC-12: (new) after the closing backtick of a path still normalises as (nieuw)', () => {
    expect(normaliseer(`Test: \`test/x.test.ts\` ${NEW_EN}`)).toBe(normaliseer(`Toets: \`test/x.test.ts\` ${NEW_NL}`));
  });

  test('english-conversion-expand/AC-12: changing an inline literal from (new) to (example) is a changed AC item', () => {
    expect(reported('Display `(new)`', 'Display `(example)`')).toStrictEqual([`docs:ac-toets:${SPEC_FILE}:6:AC-1`]);
    expect(reported('Display `(new)`', 'Display `(new)`'), 'control: unchanged').toStrictEqual([]);
  });
});

// --- AC-34 (D9): a heading counts for both names when ## <name> ends at a non-word character -----------------------------

describe('english-conversion-expand/AC-34: both names with a suffix after the heading', () => {
  const file = 'docs/template/specs/both.md';
  const base = fixture('spec-full-nl.md');
  const keys = (text: string): string[] =>
    specKoppenViolations({ file, text, oud: null })
      .map((violation) => canonicalKey(violation.key))
      .filter((key) => key.includes('kop-dubbel'));
  const key = (dutch: string): string => `docs:${file}:kop-dubbel:${dutch}`;
  /** The Dutch spec with an extra line right before the given Dutch heading. */
  const before = (dutch: string, line: string): string =>
    base.replace(`## ${dutch}\n`, `${line}\n\nText.\n\n## ${dutch}\n`);

  test('english-conversion-expand/AC-34: an English heading with a closed HTML comment after it still counts', () => {
    const text = before('Open vragen', '## Open questions <!-- summary -->');
    expect(keys(text)).toContain(key('Open vragen'));
    expect(documentInfo(file, text)).toBeNull();
  });

  test('english-conversion-expand/AC-34: a Dutch heading with a parenthesis suffix counts against the English one', () => {
    const text = `${base.replace('## Doel\n', '## Doel (concept)\n')}\n## Goal\n\nText.\n`;
    expect(keys(text)).toContain(key('Doel'));
    expect(documentInfo(file, text)).toBeNull();
  });

  test('english-conversion-expand/AC-34: a name ending in a parenthesis still counts as before', () => {
    const text = `${base}\n## Data changes (with grants)\n\nText.\n`;
    expect(keys(text)).toContain(key('Datawijzigingen (met grants)'));
    expect(documentInfo(file, text)).toBeNull();
  });

  test.each([
    ['## Goalkeeper', 'Goal'],
    ['## Open questionsX', 'Open questions'],
    ['## Goal_2', 'Goal'],
  ])('english-conversion-expand/AC-34: %s is no heading of %s, so no kop-dubbel', (line) => {
    const text = `${base}\n${line}\n\nText.\n`;
    expect(keys(text)).toStrictEqual([]);
  });

  test('english-conversion-expand/AC-34: a suffixed English heading inside a fence does not count', () => {
    const text = `${base}\n\`\`\`\n## Open questions <!-- summary -->\n\`\`\`\n`;
    expect(keys(text)).toStrictEqual([]);
    expect(documentInfo(file, text)).not.toBeNull();
  });
});

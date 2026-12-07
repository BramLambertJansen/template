// Table-driven guard for the specs of deel G of the English conversion (spec english-conversion-docs, AC-8, D7, D9, D10,
// D13, D15, D16): the same checks as AC-7 over the fixed list of 11 specs in docs/template/specs/ (byte order).
//
// Per spec, seven assertions:
//   1. the front-matter `status:` value is an English status word, and the text after it (the legacy `#` comment) is
//      the comment of the base: pinned as the sha256 of the trimmed text after the word (`null`: no comment). The
//      comments hold Dutch prose, so they are pinned by hash, never quoted here (check:language),
//   2. every heading of the full spec template is a `## ` line in English with content, and no `## ` line is a Dutch
//      spec heading (`specKoppenViolations` with `oud: null` reports nothing, so no heading holds both languages either),
//   3. every own AC item that is not withdrawn holds a valid `Test:` path,
//   4. outside code spans and fenced blocks none of the Dutch field label, markers and `n.v.t.` occurs,
//   5. no heading of any level is Dutch by the detector,
//   6. the verbatim file exists and holds `{ "units": string[] }`,
//   7. every AC id pinned below (built at the base, from `acDekking` on 1b1df40) is still built over the tracked tree.
// The red cases are built from the English forms and mapped back to Dutch through the word table of bilingual.mjs, so no
// Dutch prose is quoted here (see english-docs-ui.test.ts and AC-19 of rulebook-english.test.ts).
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { dekkingVanSpec, dekt, specNamen, TESTBESTAND } from '../../rails/hooks/lib/ac-dekking.mjs';
import { canonical, conceptOf } from '../../rails/hooks/lib/bilingual.mjs';
import { canonicalHeadingLine, namesOf } from '../../rails/hooks/lib/document-words.mjs';
import { isDutch, readParserKeywords } from '../../scripts/kit/language-detector.mjs';
import { acItems } from '../../scripts/kit/ac-toets.mjs';
import { KOPPEN_VOL, specKoppenViolations } from '../../scripts/kit/spec-koppen.mjs';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';

const ROOT = path.resolve(import.meta.dirname, '../..');
const SPEC_DIR = 'docs/template/specs';
/** The part's base on `main` (D7): the Dutch text of every listed spec. */
const BASE = '1b1df40b8008448fbd2daffe19217b9876d90067';
const VERBATIM = path.join(ROOT, 'test/scripts/fixtures/english-conversion/rulebook/verbatim');

type Pair = readonly [string, string];
interface Violation {
  key: string;
  message: string;
}
interface Boom {
  bestanden: readonly string[];
  lees: (file: string) => string | null;
}

const koppen = unsafeCast<(spec: { file: string; text: string; oud: string | null }) => Violation[]>(
  specKoppenViolations,
  'JS module without types',
);
const koppenVol = unsafeCast<readonly string[]>(KOPPEN_VOL, 'JS module without types');
const items = unsafeCast<(text: string, eigen: ReadonlySet<string | undefined>) => { id: string; regel: number }[]>(
  acItems,
  'JS module without types',
);
const pairsOf = unsafeCast<(name: string) => { pairs: readonly Pair[] }>(conceptOf, 'JS module without types');
const namesOfWord = unsafeCast<(concept: string, dutch: string) => Pair>(namesOf, 'JS module without types');
const canonicalWord = unsafeCast<(concept: string, word: string) => string | undefined>(
  canonical,
  'JS module without types',
);
const canonicalLine = unsafeCast<(line: string) => string>(canonicalHeadingLine, 'JS module without types');
const namesOfSpec = unsafeCast<(file: string, text: string) => { naam: string; namespace: string | undefined; eigen: Set<string | undefined> }>(
  specNamen,
  'JS module without types',
);
const coverageOf = unsafeCast<(spec: { file: string; text: string }, boom: Boom) => { gebouwd: string[] }>(
  dekkingVanSpec,
  'JS module without types',
);
const covers = unsafeCast<(text: string, spec: { naam: string; namespace: string | undefined }, ac: string) => boolean>(
  dekt,
  'JS module without types',
);
const isTestFile = unsafeCast<RegExp>(TESTBESTAND, 'JS module without types');
const dutch = unsafeCast<(text: string, keywords: readonly string[]) => boolean>(isDutch, 'JS module without types');
const keywordsOf = unsafeCast<(root: string) => string[]>(readParserKeywords, 'JS module without types');
const KEYWORDS: readonly string[] = keywordsOf(ROOT);

interface Spec {
  name: string;
  /** The English status word of the translation (the base holds its Dutch form). */
  status: string;
  /** The sha256 of the trimmed text after the status word at the base, or null when the line has none. */
  comment: string | null;
  /** The AC ids built at the base (acDekking on 1b1df40), written out. */
  ids: readonly string[];
}

const acs = (from: number, to: number): string[] => Array.from({ length: to - from + 1 }, (_, i) => `AC-${String(from + i)}`);
/** The spec name from its path (the names are Dutch file names until phase 8). */
const nameOf = (file: string): string => path.basename(file, '.md');
const SHARED_COMMENT ='566d95b3cb1f8636deb8f38b05a91297af46ad468e39c0d7872a576c1cb250ce';

/** The fixed list of D7 in byte order, with what the base pins. */
const SPECS: readonly Spec[] = [
  { name: nameOf('docs/template/specs/app-thema.md'), status: 'approved', comment: SHARED_COMMENT, ids: acs(1, 19) },
  { name: nameOf('docs/template/specs/audit-log.md'), status: 'approved', comment: null, ids: [...acs(1, 20), ...acs(22, 31)] },
  { name: nameOf('docs/template/specs/back-up-en-herstel.md'), status: 'proposed', comment: SHARED_COMMENT, ids: [] },
  { name: nameOf('docs/template/specs/beheeroverzichten.md'), status: 'approved', comment: SHARED_COMMENT, ids: [] },
  {
    name: nameOf('docs/template/specs/bestandsopslag.md'),
    status: 'approved',
    comment: 'a54603f9ca2fc21a7ca137e11d28b01e64ee5a57b3b19c267a338c90fd43995a',
    ids: acs(1, 33),
  },
  {
    name: nameOf('docs/template/specs/bewaking-zichtbaar.md'),
    status: 'approved',
    comment: '188ca6fb3de71451175ae6325ff2fe2af5f1f97d09451e88724d51a8932a4114',
    ids: acs(1, 6),
  },
  { name: nameOf('docs/template/specs/bijhalen.md'), status: 'approved', comment: null, ids: acs(1, 14) },
  { name: nameOf('docs/template/specs/botgesprekken-sluiten.md'), status: 'approved', comment: null, ids: [...acs(1, 11), 'AC-13'] },
  { name: nameOf('docs/template/specs/ci-bewijs.md'), status: 'approved', comment: null, ids: acs(1, 7) },
  {
    name: nameOf('docs/template/specs/ci-in-delen.md'),
    status: 'approved',
    comment: '68ec5adc06f4e6b9d4c2cd1e866df325af7e0a11e8daa3552d41452c16f57ce1',
    ids: acs(1, 8),
  },
  { name: nameOf('docs/template/specs/ci-log.md'), status: 'approved', comment: null, ids: acs(1, 9) },
];
function specOf(name: string): Spec {
  const found = SPECS.find((entry) => entry.name === name);
  if (found === undefined) throw new Error(`no spec ${name}`);
  return found;
}
const NAMES = SPECS.map((spec) => spec.name);
const WITH_IDS = SPECS.filter((spec) => spec.ids.length > 0);

const fileOf = (name: string): string => `${SPEC_DIR}/${name}.md`;
const read = (file: string): string => readFileSync(path.join(ROOT, file), 'utf8');
const sha = (text: string): string => createHash('sha256').update(text).digest('hex');
const verbatimPath = (name: string): string => path.join(VERBATIM, `${fileOf(name).replaceAll('/', '__')}.json`);

// The words, taken from the table of bilingual.mjs.
const STATUS_WORDS = pairsOf('specStatus').pairs.map(([, en]) => en);
const DUTCH_HEADINGS = pairsOf('specHeading').pairs.map(([nl]) => nl);
const [TEST_NL, TEST_EN] = pairsOf('testField').pairs[0] ?? ['', ''];
const FORBIDDEN = [
  TEST_NL,
  ...pairsOf('pathMarker')
    .pairs.slice(0, 3)
    .map(([nl]) => nl),
  ...pairsOf('notApplicable').pairs.map(([nl]) => nl),
];
const WITHDRAWAL = pairsOf('acWithdrawal').pairs[0] ?? ['', ''];

/** The lines of a Markdown text outside fenced code. */
function proseLines(text: string): string[] {
  let fenced = false;
  return text.split('\n').filter((line) => {
    if (/^\s*(```|~~~)/.test(line)) fenced = !fenced;
    return !fenced && !/^\s*(```|~~~)/.test(line);
  });
}

/** The ATX headings of any level outside fenced code. */
const headingTexts = (text: string): string[] =>
  proseLines(text).flatMap((line) => {
    const match = /^#{1,6} (.*?)\s*#*\s*$/.exec(line);
    return match === null ? [] : [match[1] ?? ''];
  });

/** The text outside fenced blocks and code spans. */
const withoutCode = (text: string): string => proseLines(text).join('\n').replace(/`[^`\n]*`/g, ' ');

/** 1: the status word and the pinned comment of the front matter. */
function statusProblems(spec: Spec, text: string): string[] {
  const front = text.split(/^---[ \t]*$/m)[1] ?? '';
  const match = /^status:[ \t]*(\S+)(.*)$/m.exec(front);
  const [word, rest] = [match?.[1] ?? '', (match?.[2] ?? '').trim()];
  const comment = rest === '' ? null : sha(rest);
  return [
    ...(STATUS_WORDS.includes(word) && word === spec.status ? [] : [`${spec.name}: status word "${word}" is not "${spec.status}"`]),
    ...(comment === spec.comment ? [] : [`${spec.name}: the status comment differs from the base`]),
  ];
}

/** 2: the English template headings with content, and no Dutch spec heading. */
function headingProblems(name: string, text: string): string[] {
  const lines = new Set(proseLines(text).map((line) => line.trimEnd()));
  const missing = koppenVol
    .map((nl) => namesOfWord('specHeading', nl)[1])
    .filter((en) => !lines.has(`## ${en}`))
    .map((en) => `${name}: heading "## ${en}" is missing`);
  const left = DUTCH_HEADINGS.filter((nl) => lines.has(`## ${nl}`)).map((nl) => `${name}: Dutch heading "## ${nl}"`);
  const reported = koppen({ file: fileOf(name), text, oud: null }).map((violation) => violation.key);
  return [...missing, ...left, ...reported];
}

/** The own AC items of a spec as raw text from the item line to the next item, heading or blank line. */
function ownItems(name: string, text: string): { id: string; raw: string }[] {
  const lines = text.replaceAll('\r\n', '\n').split('\n');
  return items(text.replaceAll('\r\n', '\n'), namesOfSpec(fileOf(name), text).eigen).map(({ id, regel }) => {
    const rest = lines.slice(regel);
    const end = rest.findIndex((line) => /^[-#]/.test(line) || /^[ \t]*$/.test(line));
    return { id, raw: [lines[regel - 1] ?? '', ...(end === -1 ? rest : rest.slice(0, end))].join('\n') };
  });
}

const TEST_PATH = new RegExp(`(?<![\\p{L}\\p{N}_\`])${TEST_EN}\\s+\`([^\`\\n]*)\``, 'gu');
const validTest = (raw: string): boolean =>
  [...raw.matchAll(TEST_PATH)].some(([, file = '']) => !file.includes('<') && isTestFile.test(file) && /[^/]+\.[a-z0-9]+$/i.test(file));
const withdrawn = (raw: string): boolean => WITHDRAWAL.some((word) => raw.includes(`${word} `));

/** 3: every own AC that is not withdrawn holds a valid `Test:` path; the pinned ids are all own items. */
function acProblems(spec: Spec, text: string): string[] {
  const own = ownItems(spec.name, text);
  const unknown = spec.ids.filter((id) => !own.some((item) => item.id === id)).map((id) => `${spec.name}/${id} is no own AC item`);
  const bare = own.filter((item) => !withdrawn(item.raw) && !validTest(item.raw)).map((item) => `${spec.name}/${item.id} has no valid ${TEST_EN} path`);
  return [...unknown, ...bare];
}

/** 4: none of the Dutch label, markers or `n.v.t.` outside code. */
const residueProblems = (name: string, text: string): string[] =>
  FORBIDDEN.filter((word) => withoutCode(text).includes(word)).map((word) => `${name}: "${word}" outside code`);

/** 5: headings of any level that the detector classes as Dutch. */
const dutchHeadingProblems = (name: string, text: string): string[] =>
  headingTexts(text)
    .filter((title) => dutch(title, KEYWORDS))
    .map((title) => `${name}: Dutch heading "${title}"`);

const headProblems = (spec: Spec, text: string): string[] => [
  ...statusProblems(spec, text),
  ...headingProblems(spec.name, text),
  ...acProblems(spec, text),
  ...residueProblems(spec.name, text),
  ...dutchHeadingProblems(spec.name, text),
];

/** 6: the verbatim file lists `{ "units": string[] }`. */
function verbatimProblems(name: string): string[] {
  if (!existsSync(verbatimPath(name))) return [`${name}: verbatim file missing`];
  const parsed = unsafeCast<{ units?: unknown }>(JSON.parse(readFileSync(verbatimPath(name), 'utf8')), 'JSON object');
  const ok = Array.isArray(parsed.units) && parsed.units.every((unit: unknown) => typeof unit === 'string');
  return ok ? [] : [`${name}: verbatim file does not hold { "units": string[] }`];
}

/** The tracked tree, read lazily and once per file. */
function trackedTree(): Boom {
  const out = execFileSync('git', ['ls-files', '-z'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const cache = new Map<string, string | null>();
  const lees = (file: string): string | null => {
    if (!cache.has(file)) cache.set(file, existsSync(path.join(ROOT, file)) ? read(file) : null);
    return cache.get(file) ?? null;
  };
  return { bestanden: out.split('\0').filter((file) => file !== ''), lees };
}

/** 7: the pinned ids that the tree no longer builds. */
function coverageProblems(spec: Spec, text: string, boom: Boom): string[] {
  const built = coverageOf({ file: fileOf(spec.name), text }, boom).gebouwd;
  return spec.ids.filter((id) => !built.includes(id)).map((id) => `${spec.name}/${id} is no longer built`);
}

/** A tree without the test files that name `<spec>/<id>`. */
function withoutCoverage(boom: Boom, target: { spec: Spec; text: string }, id: string): Boom {
  const { spec, text } = target;
  const names = namesOfSpec(fileOf(spec.name), text);
  const kept = boom.bestanden.filter((file) => !isTestFile.test(file) || !covers(boom.lees(file) ?? '', names, id));
  return { bestanden: kept, lees: boom.lees };
}

// ---- Synthetic specs for the red cases -------------------------------------------------------------------------

const TEST_FILE = 'test/docs/example.test.ts';

/** An English spec of the shape the translation must have: every template heading with content, an AC list with tests. */
function englishSpec(spec: Spec): { spec: Spec; text: string } {
  const comment = spec.comment === null ? '' : ' # legacy';
  const pinned: Spec = { ...spec, comment: spec.comment === null ? null : sha('# legacy') };
  const ids = spec.ids.length > 0 ? spec.ids : ['AC-1'];
  const body = koppenVol.map((nl) => `## ${namesOfWord('specHeading', nl)[1]}\n\nSome content.\n`).join('\n');
  const list = ids.map((id) => `- **${spec.name}/${id}** It works. ${TEST_EN} \`${TEST_FILE}\`\n`).join('');
  const text = `---\nstatus: ${spec.status}${comment}\nnamespace: ${spec.name}\n---\n\n# Title\n\n${body}\n${list}`;
  return { spec: pinned, text };
}

/** The same spec with its headings, test label and status word in their Dutch form. */
function dutchForm(text: string): string {
  const lines = text.split('\n').map((line) => canonicalLine(line));
  return lines
    .join('\n')
    .replace(/^status:[ \t]*(\S+)/m, (_match: string, word: string) => `status: ${canonicalWord('specStatus', word) ?? word}`)
    .replaceAll(TEST_EN, TEST_NL);
}

describe('english-conversion-docs/AC-8: the specs of deel G against the pinned list', () => {
  const boom = trackedTree();

  test('english-conversion-docs/AC-8: the fixed list holds the 11 specs of D7 in byte order', () => {
    expect(NAMES).toHaveLength(11);
    expect(NAMES).toEqual([...NAMES].sort());
    for (const name of NAMES) expect(existsSync(path.join(ROOT, fileOf(name))), name).toBe(true);
  });

  test.each(NAMES)('english-conversion-docs/AC-8: %s has an English status and its base comment', (name) => {
    expect(statusProblems(specOf(name), read(fileOf(name)))).toEqual([]);
  });

  test.each(NAMES)('english-conversion-docs/AC-8: %s holds every template heading in English and none in Dutch', (name) => {
    expect(headingProblems(name, read(fileOf(name)))).toEqual([]);
  });

  test.each(NAMES)('english-conversion-docs/AC-8: %s gives every own AC a valid Test: path', (name) => {
    expect(acProblems(specOf(name), read(fileOf(name)))).toEqual([]);
  });

  test.each(NAMES)('english-conversion-docs/AC-8: %s keeps no Dutch label or marker outside code', (name) => {
    expect(residueProblems(name, read(fileOf(name)))).toEqual([]);
  });

  test.each(NAMES)('english-conversion-docs/AC-8: %s has no Dutch heading', (name) => {
    expect(dutchHeadingProblems(name, read(fileOf(name)))).toEqual([]);
  });

  test.each(NAMES)('english-conversion-docs/AC-8: %s has its verbatim file', (name) => {
    expect(verbatimProblems(name)).toEqual([]);
  });

  test.each(WITH_IDS.map((spec) => spec.name))('english-conversion-docs/AC-8: %s still builds its pinned ACs', (name) => {
    expect(coverageProblems(specOf(name), read(fileOf(name)), boom)).toEqual([]);
  });
});

describe('english-conversion-docs/AC-8: red cases', () => {
  const boom = trackedTree();

  test.each(NAMES)('english-conversion-docs/AC-8: %s built in English is green', (name) => {
    const { spec, text } = englishSpec(specOf(name));
    expect(headProblems(spec, text)).toEqual([]);
  });

  test.each(NAMES)('english-conversion-docs/AC-8: %s with Dutch headings, label and status fails 1 to 4', (name) => {
    const { spec, text } = englishSpec(specOf(name));
    const back = dutchForm(text);
    expect(statusProblems(spec, back)).not.toEqual([]);
    expect(headingProblems(name, back)).not.toEqual([]);
    expect(acProblems(spec, back)).not.toEqual([]);
    expect(residueProblems(name, back)).not.toEqual([]);
  });

  // The real Dutch base of each listed spec (AC-7: the heading and keyword assertions are red on it), read from git.
  test.each(NAMES)('english-conversion-docs/AC-8: %s at the Dutch base fails the status, heading and keyword assertions', (name) => {
    const base = execFileSync('git', ['show', `${BASE}:${fileOf(name)}`], { cwd: ROOT, encoding: 'utf8' });
    expect(statusProblems(specOf(name), base)).not.toEqual([]);
    expect(headingProblems(name, base)).not.toEqual([]);
    expect(residueProblems(name, base)).not.toEqual([]);
  });

  test.each(WITH_IDS.map((spec) => spec.name))('english-conversion-docs/AC-8: %s without its covering test is red', (name) => {
    const spec = specOf(name);
    const text = read(fileOf(name));
    const id = spec.ids[0] ?? '';
    expect(coverageProblems(spec, text, withoutCoverage(boom, { spec, text }, id))).toContain(`${name}/${id} is no longer built`);
  });

  test('english-conversion-docs/AC-8: a spec with one heading in both languages is red', () => {
    const { spec, text } = englishSpec(specOf(NAMES[0] ?? ''));
    const [nl] = namesOfWord('specHeading', koppenVol[0] ?? '');
    const both = `${text}\n## ${nl}\n\nSome content.\n`;
    const found = headingProblems(spec.name, both);
    expect(found.some((problem) => problem.includes(`Dutch heading "## ${nl}"`))).toBe(true);
    expect(found.some((problem) => problem.includes(`:${nl}`))).toBe(true);
  });

  test('english-conversion-docs/AC-8: a missing, empty or not-applicable heading is red', () => {
    const { spec, text } = englishSpec(specOf(NAMES[0] ?? ''));
    const [, goal] = namesOfWord('specHeading', koppenVol[0] ?? '');
    expect(headingProblems(spec.name, text.replace(`## ${goal}\n`, '## Renamed\n'))).not.toEqual([]);
    const na = pairsOf('notApplicable').pairs[0]?.[1] ?? '';
    expect(headingProblems(spec.name, text.replace('Some content.', na))).not.toEqual([]);
  });

  test('english-conversion-docs/AC-8: an own AC without a Test: path is red, a withdrawn one is exempt', () => {
    const { spec, text } = englishSpec(specOf(NAMES[0] ?? ''));
    expect(acProblems(spec, `${text}\n- **${spec.name}/AC-99** It works.\n`)).toHaveLength(1);
    const gone = `${text}\n- **${spec.name}/AC-99** ${WITHDRAWAL[1]} 0123 and gone.\n`;
    expect(acProblems(spec, gone)).toEqual([]);
  });

  test('english-conversion-docs/AC-8: the forbidden words count outside code only', () => {
    const { spec, text } = englishSpec(specOf(NAMES[0] ?? ''));
    for (const word of FORBIDDEN) {
      expect(residueProblems(spec.name, `${text}\n${word}\n`), word).toHaveLength(1);
      expect(residueProblems(spec.name, `${text}\n\`${word}\`\n\n\`\`\`\n${word}\n\`\`\`\n`), word).toEqual([]);
    }
  });

  test('english-conversion-docs/AC-8: a changed status comment or status word is red', () => {
    const { spec, text } = englishSpec(specOf(NAMES[0] ?? ''));
    expect(statusProblems(spec, text.replace('# legacy', '# changed'))).toHaveLength(1);
    const wrong = STATUS_WORDS.find((word) => word !== spec.status) ?? '';
    expect(statusProblems(spec, text.replace(`status: ${spec.status}`, `status: ${wrong}`))).toHaveLength(1);
  });

  test('english-conversion-docs/AC-8: a heading in a code fence is not a heading', () => {
    expect(headingTexts('```\n# Not a heading\n```\n\n# A heading\n')).toEqual(['A heading']);
  });
});

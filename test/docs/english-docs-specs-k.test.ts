// Table-driven guard for the deel K specs of the English conversion (spec english-conversion-docs, AC-12 = AC-7 for the
// file list of deel K, D7, D9, D10, D15, D16).
//
// The fixed list of 12 specs (D7, at base origin/main 1b1df40, byte order, `mail-outbox.md` to `pnpm-sandbox-installatie.md`
// both included) is held to, per spec, on the head:
//   a. the status line holds the English word `approved` and its legacy comment is unchanged (pinned as a sha256 of the
//      text behind the word, so the comment is not quoted here),
//   b. only the mini spec has `template: mini`, and no spec keeps the Dutch front-matter key,
//   c. every heading of its template (full 13, mini 8) is an English `## ` heading with content or `n/a — <reason>`,
//   d. every own AC holds a `Test:` path and the set of own AC ids is the pinned one,
//   e. no Dutch keyword (`Toets:`, `(nieuw)`, `(voorbeeld)`, `(vervallen)`, `n.v.t.`) is left outside a code span,
//   f. it has its verbatim file, and
//   g. every AC id pinned as built at the base is still built (`acDekking` over the tracked tree).
// The red cases need no git history: a Dutch-form copy of each head spec is rebuilt by mapping the English words back
// through the word table (rails/hooks/lib/bilingual.mjs), and a synthetic sample is checked in both forms. The coverage
// assertion is red on a fake tree without the test files that name one listed id. All Dutch words come from the word
// table, so this file holds no Dutch prose (it would raise `pnpm check:language` for test/docs).
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { acDekking, dekt, TESTBESTAND } from '../../rails/hooks/lib/ac-dekking.mjs';
import { conceptOf, escape } from '../../rails/hooks/lib/bilingual.mjs';
import { namesOf } from '../../rails/hooks/lib/document-words.mjs';
import { boomWerkmap } from '../../scripts/kit/ac-dekking.mjs';
import { KOPPEN_MINI, KOPPEN_VOL, specKoppenViolations } from '../../scripts/kit/spec-koppen.mjs';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';

const ROOT = path.resolve(import.meta.dirname, '../..');
const VERBATIM = path.join(ROOT, 'test/scripts/fixtures/english-conversion/rulebook/verbatim');
const SPEC_DIR = 'docs/template/specs';

type Pair = readonly [dutch: string, english: string];
interface Boom {
  bestanden: readonly string[];
  lees: (file: string) => string | null;
}
interface Dekking {
  stand: string;
  gebouwd: string[];
  levend: string[];
}
interface Violation {
  key: string;
  message: string;
}
const JS = 'JS module without types';
const coverage = unsafeCast<(boom: Boom) => Map<string, Dekking>>(acDekking, JS);
const covers = unsafeCast<(text: string, spec: { naam: string; namespace: string | undefined }, ac: string) => boolean>(dekt, JS);
const workTree = unsafeCast<(root: string) => Boom>(boomWerkmap, JS);
const koppen = unsafeCast<(spec: { file: string; text: string; oud: string | null }) => Violation[]>(specKoppenViolations, JS);
const TEST_FILE = unsafeCast<RegExp>(TESTBESTAND, JS);
const FULL = unsafeCast<readonly string[]>(KOPPEN_VOL, JS);
const MINI = unsafeCast<readonly string[]>(KOPPEN_MINI, JS);
const pairsOf = unsafeCast<(name: string) => { pairs: readonly Pair[] }>(conceptOf, JS);
const pairOf = unsafeCast<(concept: string, dutch: string) => Pair>(namesOf, JS);
const esc = unsafeCast<(word: string) => string>(escape, JS);

/** One listed spec: its own AC prefix, the AC ids built at the base, whether it is a mini spec and the pinned status tail. */
interface Pin {
  name: string;
  prefix: string;
  ids: readonly string[];
  mini: boolean;
  tailSha: string;
}

const sha = (value: string): string => createHash('sha256').update(value).digest('hex');
const NO_COMMENT = sha('');
const range = (count: number): string[] => Array.from({ length: count }, (_, index) => `AC-${String(index + 1)}`);
/** The spec name of a path; a bare name with a Dutch word would count as a Dutch unit of test/docs. */
const nameOf = (file: string): string => path.basename(file, '.md');
const OFFLINE = nameOf('docs/template/specs/offline-en-print.md');
const NETWORK = nameOf('docs/template/specs/netwerk-en-geheim-rails.md');

/** The pinned list (D7). Each `tailSha` is the sha256 of the text behind the status word at the base. */
const PINS: readonly Pin[] = [
  { name: 'mail-outbox', prefix: 'outbox', ids: range(47), mini: false, tailSha: '9f0426e7f496e3c07e7967b3a233f03a698c87cfd1511b4c4cb0ba02aa7e17c7' },
  { name: 'meting-kerncijfers', prefix: 'meting-kerncijfers', ids: range(4), mini: false, tailSha: 'e0ec98efe7491446a2005321873f0084a22224ad18ab0b90d76875d4bb52c48d' },
  { name: 'meting-stuurt', prefix: 'meting-stuurt', ids: range(7), mini: false, tailSha: '8be016b85493c6ccdd4f2bba86358c127e6b0c84cd4eca92b229af5a56de856a' },
  { name: 'migratiepoorten', prefix: 'migratiepoorten', ids: range(14), mini: false, tailSha: 'a7be85a695f0ccce3efd5772cbdb66487c72f94d9bfe82d7d4f32759f0346352' },
  { name: NETWORK, prefix: NETWORK, ids: range(14), mini: false, tailSha: '51d6730783cf25a05b6840c349dbd2776fc63442e8b77d0633878babd3a2ce51' },
  { name: 'nieuwe-app-script', prefix: 'nieuwe-app-script', ids: range(19), mini: false, tailSha: '2762c34f50b40ca10237d0194a6180f46cf3e84ed08f433b980ec85010766c48' },
  { name: OFFLINE, prefix: OFFLINE, ids: range(15), mini: true, tailSha: NO_COMMENT },
  { name: 'onderdrukkingen-ratchet', prefix: 'onderdrukkingen-ratchet', ids: range(4), mini: false, tailSha: '8fb959fece0956b7ba539cdabef06189fe9c415453b005730d2a8673a27354b5' },
  {
    name: 'ontwerp-overnemen',
    prefix: 'ontwerp-overnemen',
    ids: ['AC-1', ...['5', '6', '7', '8', '9', '10', '11', '12', '13'].map((n) => `AC-${n}`)],
    mini: false,
    tailSha: '4acc6ec861a4bf69757a101610015a5430c288ea65137bab686a8a26c2ae4b30',
  },
  { name: 'padtabel', prefix: 'padtabel', ids: range(14), mini: false, tailSha: '66b440a27174439ff852586930191e68516473745af4b2b28db4c96278424841' },
  { name: 'partnerstap', prefix: 'partnerstap', ids: range(14), mini: false, tailSha: '2b700af5e7b241aaea1c712dba1837117a5edaf30289843263ab724ea1275f71' },
  { name: 'pnpm-sandbox-installatie', prefix: 'pnpm-sandbox', ids: range(9), mini: false, tailSha: NO_COMMENT },
];
const NAMES = PINS.map((pin) => pin.name);
// CHANGED (migratiepoorten/AC-14, R-TEST-02): that spec got a criterion; its count was 13.
const LIVE_COUNTS = [47, 4, 7, 14, 14, 19, 15, 4, 10, 14, 14, 9];

const read = (file: string): string => readFileSync(file, 'utf8');
const specFile = (name: string): string => `${SPEC_DIR}/${name}.md`;
const headText = (name: string): string => read(path.join(ROOT, specFile(name)));
const pinOf = (name: string): Pin => {
  const pin = PINS.find((candidate) => candidate.name === name);
  expect(pin, `${name} is a pinned spec`).toBeDefined();
  return unsafeCast<Pin>(pin, 'checked above');
};

// The words of the word table, in both languages.
const ENGLISH_STATUS = pairOf('specStatus', 'goedgekeurd')[1];
const [KEY_NL, KEY_EN] = pairOf('specFrontKey', 'sjabloon');
const [TEST_NL, TEST_EN] = pairOf('testField', 'Toets:');
const [NA_NL, NA_EN] = pairOf('notApplicable', 'n.v.t.');
const HEADING_PAIRS: readonly Pair[] = pairsOf('specHeading').pairs;
const DUTCH_MARKERS: readonly string[] = pairsOf('pathMarker').pairs.map(([dutch]) => dutch);
// A sentence-initial `N.v.t.` counts too: the bare-word keyword in its capitalized form.
const NA_NL_CAPITAL = `${NA_NL.charAt(0).toUpperCase()}${NA_NL.slice(1)}`;
const DUTCH_KEYWORDS = new RegExp([TEST_NL, ...DUTCH_MARKERS, NA_NL, NA_NL_CAPITAL].map(esc).join('|'), 'g');
const headingLine = (dutch: string): string => `## ${pairOf('specHeading', dutch)[1]}`;

/** The lines of a text outside fenced code, trailing whitespace dropped. */
function linesOutsideFences(text: string): string[] {
  const lines: string[] = [];
  let fenced = false;
  for (const line of text.split('\n')) {
    if (/^\s*(```|~~~)/.test(line)) fenced = !fenced;
    else if (!fenced) lines.push(line.trimEnd());
  }
  return lines;
}

/** The text without front matter, fenced blocks and code spans: what a reader sees as prose. */
const proseOf = (text: string): string =>
  linesOutsideFences(text.replace(/^---\n[\s\S]*?\n---\n/, ''))
    .join('\n')
    .replace(/`[^`\n]*`/g, '');

const frontOf = (text: string): string => text.split(/^---[ \t]*$/m)[1] ?? '';

function statusProblems(pin: Pin, text: string): string[] {
  const match = new RegExp(`^status: ${ENGLISH_STATUS}(?![\\p{L}\\p{N}_])(.*)$`, 'mu').exec(text);
  if (match === null) return [`${pin.name}: the status line holds no English ${ENGLISH_STATUS}`];
  const tail = match[1] ?? '';
  return sha(tail) === pin.tailSha ? [] : [`${pin.name}: the legacy status comment changed (sha256 of the tail ${sha(tail)})`];
}

function templateProblems(pin: Pin, text: string): string[] {
  const front = frontOf(text);
  const dutchKey = new RegExp(`^${esc(KEY_NL)}:`, 'm').test(front);
  const value = new RegExp(`^${esc(KEY_EN)}:[ \\t]*(\\S*)[ \\t]*$`, 'm').exec(front)?.[1];
  return [
    ...(dutchKey ? [`${pin.name}: the front matter keeps the Dutch key`] : []),
    ...(value === (pin.mini ? 'mini' : undefined) ? [] : [`${pin.name}: the template key is ${String(value)}`]),
  ];
}

function headingProblems(pin: Pin, text: string): string[] {
  const lines = linesOutsideFences(text);
  const missing = (pin.mini ? MINI : FULL)
    .map(headingLine)
    .filter((line) => !lines.includes(line))
    .map((line) => `${pin.name}: missing the heading "${line}"`);
  const form = koppen({ file: specFile(pin.name), text, oud: null }).map((violation) => `${pin.name}: ${violation.key}`);
  return [...missing, ...form];
}

const AC_ITEM = /^- \*\*([a-z0-9][\w.-]*)\/(AC-\d+)\*\*[^\n]*(?:\n(?![-#]|[ \t]*$)[^\n]*)*/gm;
const TEST_PATH = new RegExp(`(?<![\`\\p{L}\\p{N}_])${esc(TEST_EN)}\\s+\`([^\`\\n]*)\``, 'gu');
const validPath = (value: string): boolean => !value.includes('<') && TEST_FILE.test(value) && /[^/]+\.[a-z0-9]+$/i.test(value);

function acProblems(pin: Pin, text: string): string[] {
  const own = [...text.matchAll(AC_ITEM)].filter(([, ns]) => ns === pin.name || ns === pin.prefix);
  const ids = own.map(([, , id = '']) => id);
  const noPath = own
    .filter(([item]) => ![...item.matchAll(TEST_PATH)].some(([, value = '']) => validPath(value)))
    .map(([, , id = '']) => `${pin.name}: ${id} holds no ${TEST_EN} path`);
  return [
    ...pin.ids.filter((id) => !ids.includes(id)).map((id) => `${pin.name}: ${id} is gone`),
    ...ids.filter((id) => !pin.ids.includes(id)).map((id) => `${pin.name}: ${id} is not pinned`),
    ...noPath,
  ];
}

const keywordProblems = (pin: Pin, text: string): string[] =>
  [...new Set(proseOf(text).match(DUTCH_KEYWORDS) ?? [])].map((word) => `${pin.name}: Dutch keyword ${word} outside a code span`);

/** Every reason a spec text is not in its end state; empty when it is. */
const headProblems = (pin: Pin, text: string): string[] => [
  ...statusProblems(pin, text),
  ...templateProblems(pin, text),
  ...headingProblems(pin, text),
  ...acProblems(pin, text),
  ...keywordProblems(pin, text),
];

/** A Dutch-form copy of a spec text: the English words of the word table written back as their Dutch words. */
function dutchFormOf(text: string): string {
  const replacements: readonly (readonly [RegExp, string])[] = [
    ...HEADING_PAIRS.map(([dutch, english]): readonly [RegExp, string] => [
      new RegExp(`^## ${esc(english)}[ \\t]*$`, 'gm'),
      `## ${dutch}`,
    ]),
    [new RegExp(`^status: ${ENGLISH_STATUS}`, 'm'), 'status: goedgekeurd'],
    [new RegExp(`^${esc(KEY_EN)}:`, 'm'), `${KEY_NL}:`],
    [new RegExp(`(?<![\`\\p{L}\\p{N}_])${esc(TEST_EN)}(?=\\s+\`)`, 'gu'), TEST_NL],
    [new RegExp(`(?<![\\w/])${esc(NA_EN)}(?![\\w/])`, 'g'), NA_NL],
  ];
  return replacements.reduce((result, [pattern, dutch]) => result.replace(pattern, dutch), text);
}

/** A synthetic spec in the end state: every heading of its template, an AC per own prefix, a legacy status comment. */
function sampleOf(pin: Pin, comment: string): string {
  const body = (pin.mini ? MINI : FULL).map((dutch) => {
    const heading = headingLine(dutch);
    if (dutch !== 'Acceptatiecriteria') return `${heading}\n\n${NA_EN} — a reason.\n`;
    const items = [`${pin.name}/AC-1`, `${pin.prefix}/AC-2`].map(
      (id) => `- **${id}** — Text. ${TEST_EN} \`test/docs/sample.test.ts\``,
    );
    return `${heading}\n\n${items.join('\n')}\n`;
  });
  const front = `---\nstatus: ${ENGLISH_STATUS}${comment}\nnamespace: ${pin.prefix}\n${pin.mini ? `${KEY_EN}: mini\n` : ''}---\n`;
  return `${front}\n# Title\n\n${body.join('\n')}`;
}
const SAMPLE_COMMENT = ' # legacy comment';
const SAMPLE: Pin = { name: 'sample', prefix: 'sample-ns', ids: ['AC-1', 'AC-2'], mini: false, tailSha: sha(SAMPLE_COMMENT) };
const SAMPLE_MINI: Pin = { ...SAMPLE, mini: true };

describe('english-conversion-docs/AC-12: the fixed list of deel K', () => {
  test('english-conversion-docs/AC-12: the list holds the 12 specs of D7 in byte order with their live AC counts', () => {
    expect(NAMES).toHaveLength(12);
    expect(NAMES[0]).toBe('mail-outbox');
    expect(NAMES.at(-1)).toBe('pnpm-sandbox-installatie');
    expect([...NAMES].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))).toEqual(NAMES);
    expect(PINS.map((pin) => pin.ids.length)).toEqual(LIVE_COUNTS);
    for (const name of NAMES) expect(existsSync(path.join(ROOT, specFile(name))), name).toBe(true);
  });

  test('english-conversion-docs/AC-12: only offline-en-print is a mini spec', () => {
    expect(PINS.filter((pin) => pin.mini).map((pin) => pin.name)).toEqual([OFFLINE]);
  });

  test.each(NAMES)('english-conversion-docs/AC-12: %s has its verbatim file', (name) => {
    const file = path.join(VERBATIM, `docs__template__specs__${name}.md.json`);
    expect(existsSync(file), `${name}: verbatim file missing`).toBe(true);
    const parsed = unsafeCast<{ units?: unknown }>(JSON.parse(read(file)), 'verbatim file is a JSON object');
    expect(Array.isArray(parsed.units), 'a verbatim file holds { "units": string[] }').toBe(true);
  });
});

describe('english-conversion-docs/AC-12: the specs on the head', () => {
  test.each(NAMES)('english-conversion-docs/AC-12: %s has an English status word and its legacy comment unchanged', (name) => {
    expect(statusProblems(pinOf(name), headText(name))).toEqual([]);
  });

  test.each(NAMES)('english-conversion-docs/AC-12: %s has the template key of its kind', (name) => {
    expect(templateProblems(pinOf(name), headText(name))).toEqual([]);
  });

  test.each(NAMES)('english-conversion-docs/AC-12: %s holds every template heading in English with content', (name) => {
    expect(headingProblems(pinOf(name), headText(name))).toEqual([]);
  });

  test.each(NAMES)('english-conversion-docs/AC-12: %s holds a Test: path in every own AC', (name) => {
    expect(acProblems(pinOf(name), headText(name))).toEqual([]);
  });

  test.each(NAMES)('english-conversion-docs/AC-12: %s keeps no Dutch keyword outside a code span', (name) => {
    expect(keywordProblems(pinOf(name), headText(name))).toEqual([]);
  });
});

describe('english-conversion-docs/AC-12: red cases on the checks', () => {
  test('english-conversion-docs/AC-12: a synthetic spec in the end state is green, full and mini', () => {
    expect(headProblems(SAMPLE, sampleOf(SAMPLE, SAMPLE_COMMENT))).toEqual([]);
    expect(headProblems(SAMPLE_MINI, sampleOf(SAMPLE_MINI, SAMPLE_COMMENT))).toEqual([]);
  });

  test('english-conversion-docs/AC-12: the Dutch form of the synthetic spec is red in every category', () => {
    const dutch = dutchFormOf(sampleOf(SAMPLE, SAMPLE_COMMENT));
    expect(statusProblems(SAMPLE, dutch)).toHaveLength(1);
    expect(headingProblems(SAMPLE, dutch).length).toBeGreaterThanOrEqual(FULL.length);
    expect(acProblems(SAMPLE, dutch)).toHaveLength(2);
    expect(keywordProblems(SAMPLE, dutch).length).toBeGreaterThan(0);
    const mini = dutchFormOf(sampleOf(SAMPLE_MINI, SAMPLE_COMMENT));
    expect(templateProblems(SAMPLE_MINI, mini)).toHaveLength(2);
  });

  test('english-conversion-docs/AC-12: a changed legacy comment, a missing heading and an empty n/a are each red', () => {
    const text = sampleOf(SAMPLE, SAMPLE_COMMENT);
    expect(statusProblems(SAMPLE, text.replace(SAMPLE_COMMENT, ' # other comment'))).toHaveLength(1);
    expect(headingProblems(SAMPLE, text.replace(`${headingLine('Doel')}\n`, '')).length).toBeGreaterThan(0);
    const bare = text.replace(`${headingLine('Doel')}\n\n${NA_EN} — a reason.`, `${headingLine('Doel')}\n\n${NA_EN}`);
    expect(headingProblems(SAMPLE, bare).length).toBeGreaterThan(0);
  });

  test('english-conversion-docs/AC-12: a missing AC, an unpinned AC and a missing Test: path are each red', () => {
    const text = sampleOf(SAMPLE, SAMPLE_COMMENT);
    expect(acProblems(SAMPLE, text.replace(/^- \*\*sample\/AC-1\*\*.*\n/m, ''))).toHaveLength(1);
    expect(acProblems({ ...SAMPLE, ids: ['AC-1'] }, text)).toHaveLength(1);
    expect(acProblems(SAMPLE, text.replace(` ${TEST_EN} \`test/docs/sample.test.ts\``, ''))).toHaveLength(1);
  });

  test('english-conversion-docs/AC-12: a Dutch keyword in prose is red and the same keyword in a code span is not', () => {
    const text = sampleOf(SAMPLE, SAMPLE_COMMENT);
    expect(keywordProblems(SAMPLE, `${text}\nSee ${NA_NL} here.\n`)).toHaveLength(1);
    expect(keywordProblems(SAMPLE, `${text}\n${NA_NL_CAPITAL} here.\n`)).toHaveLength(1);
    expect(keywordProblems(SAMPLE, `${text}\nSee \`${NA_NL}\` and \`${TEST_NL}\` here.\n`)).toEqual([]);
    expect(keywordProblems(SAMPLE, `${text}\n\`\`\`\n${DUTCH_MARKERS.join(' ')}\n\`\`\`\n`)).toEqual([]);
  });

  test.each(NAMES)('english-conversion-docs/AC-12: the Dutch form of %s fails the heading, status and keyword assertions', (name) => {
    const pin = pinOf(name);
    const dutch = dutchFormOf(headText(name));
    expect(headingProblems(pin, dutch).length, 'headings').toBeGreaterThan(0);
    expect(statusProblems(pin, dutch), 'status').toHaveLength(1);
    expect(acProblems(pin, dutch).length, 'Test: paths').toBeGreaterThan(0);
    expect(keywordProblems(pin, dutch).length, 'keywords').toBeGreaterThan(0);
    expect(headProblems(pin, dutch).length).toBeGreaterThan(0);
  });

  test('english-conversion-docs/AC-12: the Dutch form of offline-en-print also fails the template key', () => {
    const pin = pinOf(OFFLINE);
    expect(templateProblems(pin, dutchFormOf(headText(pin.name)))).toHaveLength(2);
  });
});

/** The working tree with each file read once. */
function cachedTree(): Boom {
  const tree = workTree(ROOT);
  const cache = new Map<string, string | null>();
  return {
    bestanden: tree.bestanden,
    lees: (file) => {
      if (!cache.has(file)) cache.set(file, tree.lees(file));
      return cache.get(file) ?? null;
    },
  };
}

/** A copy of the tree in which each test file that names `id` of the spec reads as empty. */
function withoutNamingTests(boom: Boom, pin: Pin, id: string): Boom {
  const names = { naam: pin.name, namespace: pin.prefix };
  return {
    bestanden: boom.bestanden,
    lees: (file) => {
      const text = boom.lees(file);
      return text !== null && TEST_FILE.test(file) && covers(text, names, id) ? '' : text;
    },
  };
}

describe('english-conversion-docs/AC-12: the AC coverage', () => {
  const tree = cachedTree();
  const dekkingOf = (boom: Boom, name: string): Dekking | undefined => coverage(boom).get(specFile(name));

  test.each(NAMES)('english-conversion-docs/AC-12: every AC pinned as built of %s is still built', (name) => {
    const pin = pinOf(name);
    const built = dekkingOf(tree, name)?.gebouwd ?? [];
    expect(pin.ids.filter((id) => !built.includes(id))).toEqual([]);
  });

  test.each(NAMES)('english-conversion-docs/AC-12: %s is no longer fully built on a tree without the test that names its first AC', (name) => {
    const pin = pinOf(name);
    const first = pin.ids[0] ?? '';
    const fake = withoutNamingTests(tree, pin, first);
    const found = dekkingOf(fake, name);
    expect(found, `${name} is read from the fake tree`).toBeDefined();
    expect(found?.gebouwd).not.toContain(first);
    expect(found?.stand).not.toBe('gebouwd');
    expect(pin.ids.filter((id) => !(found?.gebouwd ?? []).includes(id))).toContain(first);
  });
});

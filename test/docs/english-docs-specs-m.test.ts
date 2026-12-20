// Part test for deel M of the English conversion of the specs (spec english-conversion-docs, AC-14, D7, D9, D10, D15, D16).
//
// The fixed list of 14 template specs (D7, byte order) is held to the form of D9 and D10 on the head:
//   a. the front-matter status is the English word, and its legacy comment is byte-equal to the base comment,
//   b. the mini spec has the key `template: mini` and no `sjabloon:` key,
//   c. every heading of its template is present in English with content, and no Dutch form of a heading remains,
//   d. every own AC that is not withdrawn holds a `Test:` path,
//   e. no Dutch keyword (test label, path marker, `n.v.t.`) is left outside code spans and fenced blocks,
//   f. each spec has its verbatim file (the generic test rulebook-english.test.ts holds the content),
//   g. every AC that was built at the base is still built (pinned lists below),
//   h. `specarchief-en-bouwvorm/AC-10` keeps the withdrawal form, and `sandbox-plaatshouders` is approved.
// The red cases build a Dutch base from the head text with the pairs of the shared word table, so this file quotes no
// Dutch prose (it would raise `pnpm check:language` for test/docs; see english-docs-ui.test.ts).
//
// The status comment: nine specs carry a numeric comment (`# #715`) that is pinned literally. The two specs with the
// long template comment (schillen, stijlladder) carry the same comment as docs/specs/_template.md; it is
// pinned by its length and sha256 so this file holds no Dutch sentence (D9: a legacy comment stays byte-equal).
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { WORDS } from '../../rails/hooks/lib/bilingual.mjs';
import { TESTBESTAND, acDekking, heelWoord } from '../../rails/hooks/lib/ac-dekking.mjs';
import { KOPPEN_MINI, specKoppenViolations } from '../../scripts/kit/spec-koppen.mjs';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';

const ROOT = path.resolve(import.meta.dirname, '../..');
const SPECS = 'docs/template/specs/';
const VERBATIM = path.join(ROOT, 'test/scripts/fixtures/english-conversion/rulebook/verbatim');

type Pair = readonly [dutch: string, english: string];
interface Boom {
  bestanden: readonly string[];
  lees: (pad: string) => string | null;
}
interface Dekking {
  gebouwd: string[];
  vervallen: string[];
}
interface Violation {
  key: string;
  message: string;
}
const WORD_TABLE = unsafeCast<Record<string, { pairs: readonly Pair[] }>>(WORDS, 'JS module without types');
const TEST_FILE = unsafeCast<RegExp>(TESTBESTAND, 'JS module without types');
const coverage = unsafeCast<(boom: Boom) => Map<string, Dekking>>(acDekking, 'JS module without types');
const wholeWord = unsafeCast<(name: string) => RegExp>(heelWoord, 'JS module without types');
const MINI_DUTCH = unsafeCast<readonly string[]>(KOPPEN_MINI, 'JS module without types');
const contentViolations = unsafeCast<(spec: { file: string; text: string; oud: string | null }) => Violation[]>(
  specKoppenViolations,
  'JS module without types',
);

const pairs = (concept: string): readonly Pair[] => WORD_TABLE[concept]?.pairs ?? [];
const englishOf = (concept: string, dutch: string): string => pairs(concept).find(([nl]) => nl === dutch)?.[1] ?? dutch;
const escapeRe = (word: string): string => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const range = (from: number, to: number): number[] => Array.from({ length: to - from + 1 }, (_, i) => from + i);

interface SpecInfo {
  /** The file name without extension. */
  readonly name: string;
  /** The English status word. */
  readonly word: string;
  /** The legacy comment after the word, literally; null for the long template comment (pinned by hash). */
  readonly comment: string | null;
  /** The AC numbers built at the base (D7 base 1b1df40). */
  readonly built: readonly number[];
  /** The withdrawn own AC numbers at the base (`vervallenAcs`). */
  readonly withdrawn: readonly number[];
}
const LONG_COMMENT = { length: 191, sha256: 'f4bf32ad47b410cadb3441a155160655d177f795a43005f29ef069a2fc4a3440' };

/**
 * The archive spec, found by its prefix in the spec folder: the bare file name reads as a Dutch text unit to
 * `pnpm check:language`, so this file does not spell it out.
 */
const ARCHIVE = (readdirSync(path.join(ROOT, SPECS)).find((file) => file.startsWith('specarchief')) ?? '').replace(
  /\.md$/,
  '',
);

const INFO: readonly SpecInfo[] = [
  { name: 'rolhek-weigerroute', word: 'approved', comment: '', built: range(1, 7), withdrawn: [] },
  { name: 'rollenregister', word: 'approved', comment: ' # #715', built: range(1, 17), withdrawn: [] },
  { name: 'route-valkuilen', word: 'approved', comment: '', built: range(1, 9), withdrawn: [] },
  { name: 'samenhang-checks-rollen', word: 'approved', comment: ' # #443', built: [1, 2, 4, 5], withdrawn: [] },
  { name: 'sandbox-plaatshouders', word: 'approved', comment: '', built: range(1, 5), withdrawn: [] },
  // CHANGED (spec schaduwmodus-weg): the schaduwmodus row went with the deleted spec; D7 now holds 13 specs here.
  { name: 'schillen', word: 'approved', comment: null, built: range(1, 19), withdrawn: [] },
  { name: 'security-suite', word: 'approved', comment: '', built: [...range(1, 14), 16], withdrawn: [15] },
  { name: 'semantische-tokens', word: 'approved', comment: ' # #353', built: range(1, 22), withdrawn: [] },
  { name: 'spec-koppen', word: 'approved', comment: '', built: range(1, 5), withdrawn: [] },
  {
    name: ARCHIVE,
    word: 'approved',
    comment: ' # #544',
    built: [1, ...range(3, 7), ...range(11, 13)],
    withdrawn: [2, 8, 9, 10],
  },
  { name: 'stappenformulier', word: 'approved', comment: '', built: range(1, 19), withdrawn: [] },
  { name: 'stijlladder', word: 'proposed', comment: null, built: [], withdrawn: [] },
  { name: 'suite-volgt-contract', word: 'approved', comment: '', built: range(1, 18), withdrawn: [] },
];
const NAMES = INFO.map((spec) => spec.name);
const infoOf = (name: string): SpecInfo => {
  const found = INFO.find((spec) => spec.name === name);
  if (found === undefined) throw new Error(`unknown spec ${name}`);
  return found;
};

const fileOf = (name: string): string => `${SPECS}${name}.md`;
const readSpec = (name: string): string => readFileSync(path.join(ROOT, fileOf(name)), 'utf8').replaceAll('\r\n', '\n');
const verbatimOf = (name: string): string => path.join(VERBATIM, `docs__template__specs__${name}.md.json`);

const frontOf = (text: string): string => text.split(/^---[ \t]*$/m)[1] ?? '';
const namespaceOf = (text: string): string | undefined => /^namespace:\s*(\S+)\s*$/m.exec(text)?.[1];

/** The lines of a Markdown text outside fenced blocks. */
function unfenced(text: string): string[] {
  let fenced = false;
  const kept: string[] = [];
  for (const line of text.split('\n')) {
    if (/^\s*(```|~~~)/.test(line)) fenced = !fenced;
    else if (!fenced) kept.push(line);
  }
  return kept;
}
/**
 * The text outside fenced blocks, code spans and double-quoted literals. A quoted literal is verbatim (D13): spec-koppen
 * quotes the message and the samples its check reads, which stay Dutch until phase 6 translates the check.
 */
const outsideCode = (text: string): string =>
  unfenced(text)
    .join('\n')
    .replace(/`[^`\n]*`/g, ' ')
    .replace(/"[^"\n]*"/g, ' ');

// a. status

const statusWord = (text: string): string => /^status:[ \t]*(\S+)/m.exec(frontOf(text))?.[1] ?? '';

/** The reasons the status line of a spec is not the pinned English word with its base comment; empty when it is. */
function statusProblems(info: SpecInfo, text: string): string[] {
  const match = /^status:[ \t]*(\S+)(.*)$/m.exec(frontOf(text));
  const [word, comment] = [match?.[1] ?? '', match?.[2] ?? ''];
  const found: string[] = [];
  if (word !== info.word) found.push(`${info.name}: status word "${word}", expected "${info.word}"`);
  const same =
    info.comment === null
      ? comment.length === LONG_COMMENT.length && createHash('sha256').update(comment).digest('hex') === LONG_COMMENT.sha256
      : comment === info.comment;
  if (!same) found.push(`${info.name}: the legacy status comment differs from the base comment`);
  return found;
}

// b. front-matter key of the mini spec

/** The reasons the mini spec does not have `template: mini` and no `sjabloon:` key. */
function templateKeyProblems(text: string): string[] {
  const front = frontOf(text);
  const found: string[] = [];
  if (!/^template:[ \t]*mini[ \t]*$/m.test(front)) found.push('front matter lacks `template: mini`');
  if (new RegExp(`^${escapeRe(pairs('specFrontKey')[0]?.[0] ?? '')}:`, 'm').test(front)) found.push('the Dutch key is left');
  return found;
}

// c. headings

const FULL_ENGLISH: readonly string[] = pairs('specHeading').map(([, english]) => english);
const MINI_ENGLISH: readonly string[] = MINI_DUTCH.map((dutch) => englishOf('specHeading', dutch));
const DUTCH_HEADINGS: readonly string[] = pairs('specHeading').map(([dutch]) => dutch);
const templateOf = (text: string): string | undefined => /^template:[ \t]*(\S*)[ \t]*$/m.exec(frontOf(text))?.[1];

/** The reasons a spec lacks an English heading of its template or still holds a Dutch one; empty when it is right. */
function headingProblems(text: string): string[] {
  const lines = new Set(unfenced(text).map((line) => line.trimEnd()));
  const wanted = templateOf(text) === 'mini' ? MINI_ENGLISH : FULL_ENGLISH;
  return [
    ...wanted.filter((heading) => !lines.has(`## ${heading}`)).map((heading) => `missing "## ${heading}"`),
    ...DUTCH_HEADINGS.filter((heading) => lines.has(`## ${heading}`)).map((heading) => `Dutch "## ${heading}" left`),
  ];
}

/** The content problems of a spec (an empty heading, a bare n/a, a document in two languages), from spec-koppen. */
const contentProblems = (name: string, text: string): string[] =>
  contentViolations({ file: fileOf(name), text, oud: null }).map((violation) => violation.key);

// d. Test: paths

const AC_ITEM = /^- \*\*([a-z0-9][\w.-]*)\/(AC-\d+)\*\*[^\n]*(?:\n(?![-#]|[ \t]*$)[^\n]*)*/gm;
const TEST_PATH = /(?<![`\p{L}\p{N}_])Test:\s+`([^`\n<]+\.[a-z0-9]+)`/gu;
const isTestPath = (file: string): boolean => /^(?:db\/tests|e2e|test)\//.test(file) || /\.(?:test|spec)\./.test(file);

/** The own AC items of a spec: prefix is the file name or the namespace; the number and the text of each. */
function ownItems(name: string, text: string): { id: number; text: string }[] {
  const names = new Set([name, namespaceOf(text)]);
  return [...text.matchAll(AC_ITEM)]
    .filter(([, prefix]) => names.has(prefix))
    .map((match) => ({ id: Number((match[2] ?? '').slice(3)), text: match[0] }));
}

/** The reasons a live own AC has no `Test:` path; empty when each has one. */
function testPathProblems(info: SpecInfo, text: string): string[] {
  return ownItems(info.name, text)
    .filter((item) => !info.withdrawn.includes(item.id))
    .filter((item) => ![...item.text.matchAll(TEST_PATH)].some(([, file = '']) => isTestPath(file)))
    .map((item) => `${info.name}/AC-${String(item.id)} has no Test: path`);
}

// e. Dutch keywords

const KEYWORDS_DUTCH: readonly string[] = [
  ...pairs('testField').map(([dutch]) => dutch),
  ...pairs('pathMarker').map(([dutch]) => dutch),
];
const NOT_APPLICABLE_DUTCH = pairs('notApplicable')[0]?.[0] ?? '';

/** The Dutch keywords left outside code spans and fenced blocks. */
function keywordProblems(text: string): string[] {
  const plain = outsideCode(text);
  return [
    ...KEYWORDS_DUTCH.filter((word) => plain.includes(word)),
    ...(plain.toLowerCase().includes(NOT_APPLICABLE_DUTCH) ? [NOT_APPLICABLE_DUTCH] : []),
  ];
}

// g. coverage

function repoBoom(): Boom {
  const listing = execFileSync('git', ['ls-files'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 26 });
  const lees = (file: string): string | null => {
    try {
      return readFileSync(path.join(ROOT, file), 'utf8');
    } catch {
      return null;
    }
  };
  return { bestanden: listing.split('\n').filter((file) => file !== ''), lees };
}

/** The AC numbers built at the base that the boom no longer builds for this spec; empty when all are still built. */
function coverageProblems(info: SpecInfo, boom: Boom): string[] {
  const built = coverage(boom).get(fileOf(info.name))?.gebouwd ?? [];
  return info.built.filter((id) => !built.includes(`AC-${String(id)}`)).map((id) => `${info.name}/AC-${String(id)} lost`);
}

/** The boom without the test files that name one AC id as a whole word. */
function withoutTestsNaming(boom: Boom, id: string): Boom {
  const names = (file: string): boolean => TEST_FILE.test(file) && wholeWord(id).test(boom.lees(file) ?? '');
  return { bestanden: boom.bestanden.filter((file) => !names(file)), lees: boom.lees };
}

// h. withdrawal form

const WITHDRAWAL_FORM = (name: string, number: string): RegExp =>
  new RegExp(
    `^- \\*\\*${name}\\/AC-10\\*\\* — ${escapeRe(englishOf('acWithdrawal', 'Vervallen door ADR'))} ${number}\\b.* Was: `,
    'm',
  );
const hasWithdrawalForm = (text: string): boolean => WITHDRAWAL_FORM(ARCHIVE, '0095').exec(text) !== null;

// Dutch base

/** The head text with each English keyword of D9 mapped back to its Dutch word (the pairs of the shared table). */
function toDutch(text: string): string {
  let out = text;
  for (const [dutch, english] of pairs('specHeading')) {
    out = out.replace(new RegExp(`^## ${escapeRe(english)}[ \\t]*$`, 'gm'), () => `## ${dutch}`);
  }
  for (const [dutch, english] of pairs('specStatus')) {
    out = out.replace(new RegExp(`^status:([ \\t]*)${english}\\b`, 'm'), (_all, gap: string) => `status:${gap}${dutch}`);
  }
  for (const [dutch, english] of pairs('specFrontKey')) out = out.replace(new RegExp(`^${english}:`, 'm'), `${dutch}:`);
  for (const [dutch, english] of pairs('testField')) {
    out = out.replace(new RegExp(`(?<![\`\\p{L}\\p{N}_])${escapeRe(english)}(?=\\s+\`)`, 'gu'), dutch);
  }
  for (const [dutch, english] of [...pairs('pathMarker'), ...pairs('acWithdrawal')]) out = out.replaceAll(english, dutch);
  const [dutchNa, englishNa] = pairs('notApplicable')[0] ?? ['', ''];
  return out.replace(new RegExp(`\\b${escapeRe(englishNa)}`, 'gi'), (found) =>
    found.startsWith('N') ? `N${dutchNa.slice(1)}` : dutchNa,
  );
}

describe('english-conversion-docs/AC-14: the specs of deel M against the pinned form', () => {
  test('english-conversion-docs/AC-14: the fixed list holds exactly the 13 remaining specs of D7, in byte order, and each exists', () => {
    expect(INFO).toHaveLength(13);
    expect(NAMES).toEqual([...NAMES].sort());
    for (const name of NAMES) expect(existsSync(path.join(ROOT, fileOf(name))), name).toBe(true);
  });

  test.each(NAMES)('english-conversion-docs/AC-14: %s has the English status word and the base comment', (name) => {
    expect(statusProblems(infoOf(name), readSpec(name))).toEqual([]);
  });

  test('english-conversion-docs/AC-14: sandbox-plaatshouders has status approved', () => {
    expect(statusWord(readSpec('sandbox-plaatshouders'))).toBe('approved');
  });

  test('english-conversion-docs/AC-14: stappenformulier has the key template: mini and no Dutch key', () => {
    expect(templateKeyProblems(readSpec('stappenformulier'))).toEqual([]);
  });

  test.each(NAMES)('english-conversion-docs/AC-14: %s has every English heading of its template, none in Dutch', (name) => {
    expect(headingProblems(readSpec(name))).toEqual([]);
  });

  test.each(NAMES)('english-conversion-docs/AC-14: %s has content under every heading', (name) => {
    expect(contentProblems(name, readSpec(name))).toEqual([]);
  });

  test.each(NAMES)('english-conversion-docs/AC-14: %s: every live own AC holds a Test: path', (name) => {
    expect(testPathProblems(infoOf(name), readSpec(name))).toEqual([]);
  });

  test.each(NAMES)('english-conversion-docs/AC-14: %s has no Dutch keyword outside code', (name) => {
    expect(keywordProblems(readSpec(name))).toEqual([]);
  });

  test.each(NAMES)('english-conversion-docs/AC-14: %s has its verbatim file', (name) => {
    expect(existsSync(verbatimOf(name)), `${name}: verbatim file missing`).toBe(true);
    const parsed = unsafeCast<{ units?: unknown }>(JSON.parse(readFileSync(verbatimOf(name), 'utf8')), 'JSON object');
    expect(Array.isArray(parsed.units), 'a verbatim file holds { "units": string[] }').toBe(true);
  });

  test('english-conversion-docs/AC-14: every AC built at the base is still built, and the withdrawn ACs stay withdrawn', () => {
    const boom = repoBoom();
    for (const info of INFO) expect(coverageProblems(info, boom), info.name).toEqual([]);
    for (const info of INFO) {
      const withdrawn = coverage(boom).get(fileOf(info.name))?.vervallen ?? [];
      expect(withdrawn, info.name).toEqual(info.withdrawn.map((id) => `AC-${String(id)}`));
    }
  });

  test('english-conversion-docs/AC-14: specarchief-en-bouwvorm/AC-10 keeps the withdrawal form', () => {
    expect(hasWithdrawalForm(readSpec(ARCHIVE))).toBe(true);
  });
});

describe('english-conversion-docs/AC-14: red cases on a Dutch base built from the head', () => {
  test('english-conversion-docs/AC-14: the Dutch base of every spec lacks the English headings', () => {
    for (const name of NAMES) expect(headingProblems(toDutch(readSpec(name))).length, name).toBeGreaterThan(0);
  });

  test('english-conversion-docs/AC-14: the Dutch base of every spec has the wrong status word', () => {
    for (const name of NAMES) {
      const found = statusProblems(infoOf(name), toDutch(readSpec(name)));
      expect(found.some((problem) => problem.includes('status word')), name).toBe(true);
    }
  });

  const commentProblem = (problem: string): boolean => problem.includes('legacy status comment');
  test('english-conversion-docs/AC-14: a status comment that is not the base comment is red', () => {
    const text = readSpec('rollenregister').replace(/^(status:.*)$/m, '$1 changed');
    expect(statusProblems(infoOf('rollenregister'), text).filter(commentProblem)).toHaveLength(1);
    const long = readSpec('schillen').replace(/^(status:.*)$/m, '$1 changed');
    expect(statusProblems(infoOf('schillen'), long).filter(commentProblem)).toHaveLength(1);
  });

  test('english-conversion-docs/AC-14: the Dutch base of the mini spec keeps the Dutch front-matter key', () => {
    expect(templateKeyProblems(toDutch(readSpec('stappenformulier'))).length).toBeGreaterThan(0);
  });

  test('english-conversion-docs/AC-14: the Dutch base of every spec holds Dutch keywords and no Test: path', () => {
    for (const name of NAMES) {
      const dutch = toDutch(readSpec(name));
      expect(keywordProblems(dutch).length, `${name}: keywords`).toBeGreaterThan(0);
      expect(testPathProblems(infoOf(name), dutch).length, `${name}: Test: paths`).toBeGreaterThan(0);
    }
  });

  test('english-conversion-docs/AC-14: an English text outside code is clean, a Dutch keyword in code is not counted', () => {
    const [dutchLabel] = pairs('testField')[0] ?? [''];
    expect(keywordProblems('# Title\n\nSee Test: `test/a.test.ts` (new) and n/a.\n')).toEqual([]);
    expect(keywordProblems(`In code \`${dutchLabel}\` and\n\n\`\`\`\n${dutchLabel}\n\`\`\`\n`)).toEqual([]);
    expect(keywordProblems(`${dutchLabel} \`test/a.test.ts\``)).toEqual([dutchLabel]);
  });

  test('english-conversion-docs/AC-14: a Dutch keyword in a quoted literal is not counted, the same keyword bare is', () => {
    const [dutchNa] = pairs('notApplicable')[0] ?? [''];
    expect(keywordProblems(`The check names "${dutchNa} — x" in its message.\n`)).toEqual([]);
    expect(keywordProblems(`The heading says ${dutchNa} — x.\n`)).toEqual([dutchNa]);
  });

  test('english-conversion-docs/AC-14: the Dutch base of the archive spec loses the English withdrawal form', () => {
    expect(hasWithdrawalForm(toDutch(readSpec(ARCHIVE)))).toBe(false);
  });

  test('english-conversion-docs/AC-14: a boom without the test files that name one built AC is red', () => {
    const info = infoOf('rolhek-weigerroute');
    const boom = repoBoom();
    expect(coverageProblems(info, boom)).toEqual([]);
    const cut = withoutTestsNaming(boom, `${info.name}/AC-${String(info.built[0])}`);
    expect(coverageProblems(info, cut)).toContain(`${info.name}/AC-${String(info.built[0])} lost`);
  });
});

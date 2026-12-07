// Table-driven guard for the specs of deel H of the English conversion (spec english-conversion-docs, AC-9 = AC-7 for the
// file list of deel H, D7, D9, D10, D13, D15, D16).
//
// The fixed list of 17 specs under docs/template/specs/ (byte order, both ends included) is held to seven things:
//   a. the status line equals the pinned English line (English status word, legacy comment unchanged),
//   b. a mini spec has `template: mini` in its front matter and no Dutch template key,
//   c. every `## ` heading of its template is present in English with content or `n/a — <reason>` (content as
//      spec-koppen reads it: not empty after removing HTML comments, not a bare n/a), and no `## ` line outside a fenced
//      block equals a Dutch template heading,
//   d. every own live AC item holds `Test: <path>` with an existing path that names the id as a whole word, and no own
//      item holds the Dutch test label,
//   e. outside code spans and fenced blocks, no Dutch test label, path marker or not-applicable word is left,
//   f. it has its verbatim file (source path with `/` as `__` plus `.json`, shape `{ "units": string[] }`),
//   g. every AC id listed here as built at the base is still built (`acDekking` over the tracked tree).
// No spec of this list is English at the base, so every spec is also red on a to e at the Dutch base. The Dutch words are
// read from rails/hooks/lib/bilingual.mjs and scripts/kit/spec-koppen.mjs, so this file quotes no Dutch prose (it would
// raise `pnpm check:language` for test/docs). Synthetic red cases do not depend on the base.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { acDekking, dekt, specNamen } from '../../rails/hooks/lib/ac-dekking.mjs';
import { alternation, conceptOf, escape } from '../../rails/hooks/lib/bilingual.mjs';
import { BARE_NOT_APPLICABLE, frontmatter, namesOf, templateValue } from '../../rails/hooks/lib/document-words.mjs';
import { KOPPEN_MINI, KOPPEN_VOL } from '../../scripts/kit/spec-koppen.mjs';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';

const ROOT = path.resolve(import.meta.dirname, '../..');
const VERBATIM = path.join(ROOT, 'test/scripts/fixtures/english-conversion/rulebook/verbatim');
const DIR = 'docs/template/specs';

interface Pin {
  /** The expected status line: English word, legacy comment byte for byte. */
  status: string;
  mini: boolean;
  /** The own AC ids built at the base of deel H; each stays built. */
  built: readonly string[];
}
const range = (from: number, to: number): string[] => Array.from({ length: to - from + 1 }, (_, i) => `AC-${String(from + i)}`);

/**
 * The 17 specs of deel H (D7), by repository path (a path is no prose unit for the language check, a bare file name
 * such as the last one would count as Dutch); none is English at the base.
 */
const SPECS: Readonly<Record<string, Pin>> = {
  'docs/template/specs/claude-sandbox-werkstraat.md': { status: 'status: approved # #667', mini: false, built: range(1, 14) },
  'docs/template/specs/cloud-netwerkvorm.md': { status: 'status: approved', mini: false, built: range(1, 17) },
  'docs/template/specs/cloud-pr-route.md': { status: 'status: approved', mini: false, built: range(1, 4) },
  'docs/template/specs/cloud-toolchain-zelfherstel.md': { status: 'status: approved', mini: false, built: range(1, 13) },
  'docs/template/specs/cloud-werkmap-herstel.md': { status: 'status: approved', mini: false, built: range(1, 9) },
  'docs/template/specs/cloud-zelfinstallatie.md': { status: 'status: approved', mini: false, built: range(1, 7) },
  'docs/template/specs/codeql-bewaking.md': { status: 'status: approved # #663', mini: true, built: range(1, 4) },
  'docs/template/specs/compacte-kennisbasis-rails.md': {
    status: 'status: approved',
    mini: false,
    built: [...range(2, 15), 'AC-17', 'AC-18'],
  },
  'docs/template/specs/create-server.md': {
    status: 'status: approved # #722',
    mini: false,
    built: [...range(1, 9), ...range(11, 13)],
  },
  'docs/template/specs/csv-export.md': { status: 'status: approved', mini: true, built: range(1, 12) },
  'docs/template/specs/database-schrijfbaarheid.md': { status: 'status: approved # #381', mini: false, built: range(1, 9) },
  'docs/template/specs/datumkiezer-fallback.md': { status: 'status: approved # #296', mini: true, built: range(1, 3) },
  'docs/template/specs/dependency-achterstand.md': { status: 'status: approved', mini: false, built: range(1, 9) },
  'docs/template/specs/design-system.md': {
    status: 'status: approved # gebouwd in PR #51',
    mini: false,
    built: range(1, 10),
  },
  'docs/template/specs/designsystem-toolbox.md': { status: 'status: approved # #507', mini: true, built: range(1, 9) },
  'docs/template/specs/e-maillengte.md': { status: 'status: approved # #513', mini: true, built: range(1, 5) },
  'docs/template/specs/een-proefkopie.md': { status: 'status: approved # #486', mini: false, built: range(1, 13) },
};
const FILES = Object.keys(SPECS);
/** The repository path of a spec, given as its path or as its file name under docs/template/specs. */
const specPath = (file: string): string => (file.startsWith(`${DIR}/`) ? file : `${DIR}/${file}`);
const pinOf = (file: string): Pin => SPECS[specPath(file)] ?? { status: '', mini: false, built: [] };
const read = (rel: string): string => readFileSync(path.join(ROOT, rel), 'utf8');
const verbatimPath = (rel: string): string => path.join(VERBATIM, `${rel.replaceAll('/', '__')}.json`);

// Untyped JS modules (words and coverage of the repository).
interface Dekking {
  eigenaar: string | undefined;
  stand: string;
  gebouwd: string[];
  levend: string[];
  vervallen: string[];
}
interface Boom {
  bestanden: string[];
  lees: (file: string) => string | null;
}
interface Concept {
  pairs: readonly (readonly [string, string])[];
}
const coverageOf = unsafeCast<(boom: Boom) => Map<string, Dekking>>(acDekking, 'JS module without types');
const namesOfSpec = unsafeCast<(file: string, text: string) => { naam: string; namespace: string | undefined; eigen: Set<string> }>(
  specNamen,
  'JS module without types',
);
const names = unsafeCast<(concept: string, dutch: string) => [string, string]>(namesOf, 'JS module without types');
const concept = unsafeCast<(name: string) => Concept>(conceptOf, 'JS module without types');
const covers = unsafeCast<(text: string, spec: { naam: string; namespace: string | undefined }, ac: string) => boolean>(
  dekt,
  'JS module without types',
);
const withdrawalWords = unsafeCast<(name: string) => string>(alternation, 'JS module without types');
const front = unsafeCast<(text: string) => string>(frontmatter, 'JS module without types');
const templateOf = unsafeCast<(text: string) => string | undefined>(templateValue, 'JS module without types');
const escaped = unsafeCast<(word: string) => string>(escape, 'JS module without types');
const bareNotApplicable = unsafeCast<RegExp>(BARE_NOT_APPLICABLE, 'JS module without types');
const dutchFull = unsafeCast<readonly string[]>(KOPPEN_VOL, 'JS module without types');
const dutchMini = unsafeCast<readonly string[]>(KOPPEN_MINI, 'JS module without types');

// The words, taken from the table: Dutch ones to ban, English ones to expect.
const [DUTCH_TEST_LABEL, ENGLISH_TEST_LABEL] = concept('testField').pairs[0] ?? ['', ''];
const DUTCH_MARKERS = concept('pathMarker')
  .pairs.slice(0, 3)
  .map(([dutch]) => dutch);
const DUTCH_NOT_APPLICABLE = concept('notApplicable').pairs[0]?.[0] ?? '';
const DUTCH_KEY = concept('specFrontKey').pairs[0]?.[0] ?? '';
const BANNED = [DUTCH_TEST_LABEL, ...DUTCH_MARKERS, DUTCH_NOT_APPLICABLE];
const DUTCH_HEADINGS = [...new Set([...dutchFull, ...dutchMini])];
const englishHeadings = (mini: boolean): string[] => (mini ? dutchMini : dutchFull).map((dutch) => names('specHeading', dutch)[1]);

// ---------------------------------------------------------------------------------------------------------------------
// The tracked tree, for coverage (g) and the existence of test paths (d).
const tracked = (): string[] =>
  execFileSync('git', ['ls-files', '-z'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 28 })
    .split('\0')
    .filter((file) => file !== '');
const boomOf = (files: string[]): Boom => ({
  bestanden: files,
  lees: (file) => {
    try {
      return readFileSync(path.join(ROOT, file), 'utf8');
    } catch {
      return null;
    }
  },
});
let cached: Boom | undefined;
const realBoom = (): Boom => (cached ??= boomOf(tracked()));

// ---------------------------------------------------------------------------------------------------------------------
// Pure checks (each returns the reasons it is red; empty when green).

/** a. The status line. */
function statusProblems(text: string, expected: string): string[] {
  const line = /^status:.*$/m.exec(text)?.[0];
  return line === expected ? [] : [`status line is ${JSON.stringify(line)}, expected ${JSON.stringify(expected)}`];
}

/** b. The template key of a mini spec; a full spec is no mini spec. */
function templateProblems(text: string, mini: boolean): string[] {
  const head = front(text);
  return [
    ...(new RegExp(`^${escaped(DUTCH_KEY)}:`, 'm').test(head) ? ['Dutch template key present'] : []),
    ...(mini && templateOf(text) !== 'mini' ? ['mini spec lacks `template: mini`'] : []),
    ...(!mini && templateOf(text) === 'mini' ? ['full spec declares `template: mini`'] : []),
  ];
}

interface Line {
  text: string;
  code: boolean;
}
/** The lines of a text, each marked when it is a fence line or inside a fenced block. */
function scan(text: string): Line[] {
  let fenced = false;
  return text.split('\n').map((raw) => {
    const edge = /^\s*(```|~~~)/.test(raw);
    if (edge) fenced = !fenced;
    return { text: raw.trimEnd(), code: fenced || edge };
  });
}

/** The text without closed HTML comments (indexOf, no regex: nothing recombines). */
function withoutComments(text: string): string {
  let out = '';
  let from = 0;
  let open = text.indexOf('<!--');
  while (open !== -1) {
    const close = text.indexOf('-->', open + 4);
    if (close === -1) break;
    out += text.slice(from, open);
    from = close + 3;
    open = text.indexOf('<!--', from);
  }
  return out + text.slice(from);
}

/** The body under `## <heading>` up to the next `## ` line, or undefined when the heading is missing. */
function bodyUnder(lines: readonly Line[], heading: string): string | undefined {
  const start = lines.findIndex((line) => !line.code && line.text === `## ${heading}`);
  if (start === -1) return undefined;
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => !line.code && line.text.startsWith('## '));
  return (end === -1 ? rest : rest.slice(0, end)).map((line) => line.text).join('\n');
}

/** c. English template headings with content; no Dutch template heading outside a fenced block. */
function headingProblems(text: string, mini: boolean): string[] {
  const lines = scan(text.replaceAll('\r\n', '\n'));
  const wanted = englishHeadings(mini).flatMap((heading) => {
    const body = bodyUnder(lines, heading);
    if (body === undefined) return [`missing heading: ## ${heading}`];
    const clean = withoutComments(body).trim();
    return clean === '' || bareNotApplicable.test(clean) ? [`empty heading: ## ${heading}`] : [];
  });
  const dutch = DUTCH_HEADINGS.filter((heading) => lines.some((line) => !line.code && line.text === `## ${heading}`));
  return [...wanted, ...dutch.map((heading) => `Dutch heading: ## ${heading}`)];
}

// d. Own AC items.
const TEST_PATH = new RegExp(`(?<![\`\\p{L}\\p{N}_])${escaped(ENGLISH_TEST_LABEL)}\\s+\`([^\`\\n]*)\``, 'gu');
const WITHDRAWN = new RegExp(`^- \\*\\*[^*]+\\*\\* — ${withdrawalWords('acWithdrawal')} \\d{4}\\b`);

interface Item {
  id: string;
  prefix: string;
  text: string;
}
/** The own AC items (`- **<own prefix>/AC-n**` with their continuation lines). */
function ownItems(file: string, text: string): Item[] {
  const own = namesOfSpec(file, text).eigen;
  const clean = text.replaceAll('\r\n', '\n');
  const pattern = /^- \*\*([a-z0-9][\w.-]*)\/(AC-\d+)\*\*[^\n]*(?:\n(?![-#]|[ \t]*$)[^\n]*)*/gm;
  return [...clean.matchAll(pattern)]
    .filter(([, prefix = '']) => own.has(prefix))
    .map(([whole, prefix = '', id = '']) => ({ id, prefix, text: whole }));
}

/** The reasons an own AC item has no valid test path: needs an existing path that names the id; withdrawn ones are exempt. */
function itemProblems(file: string, item: Item, spec: { naam: string; namespace: string | undefined }): string[] {
  const label = item.text.includes(DUTCH_TEST_LABEL) ? [`${item.id}: Dutch test label`] : [];
  if (WITHDRAWN.test(item.text)) return label;
  const paths = [...item.text.matchAll(TEST_PATH)].map(([, found = '']) => found);
  const valid = paths.some(
    (found) => existsSync(path.join(ROOT, found)) && covers(read(found), spec, item.id),
  );
  return [...label, ...(valid ? [] : [`${file} ${item.id}: no test path that exists and names the id`])];
}

/** d. All own items of a spec. */
function acProblems(file: string, text: string): string[] {
  const spec = namesOfSpec(file, text);
  return ownItems(file, text).flatMap((item) => itemProblems(file, item, spec));
}

/** e. Dutch words outside code spans and fenced blocks. */
function keywordProblems(text: string): string[] {
  const prose = scan(text.replaceAll('\r\n', '\n'))
    .filter((line) => !line.code)
    .map((line) => line.text)
    .join('\n')
    .replace(/(`+)[\s\S]*?\1/g, ' ');
  return BANNED.filter((word) => new RegExp(escaped(word), 'i').test(prose)).map((word) => `left outside code: ${word}`);
}

/** g. Built ids of a spec that the tree no longer builds. */
function coverageProblems(file: string, built: readonly string[], boom: Boom): string[] {
  const dekking = coverageOf(boom).get(specPath(file));
  if (dekking === undefined) return [`${file}: spec not found by acDekking`];
  return built.filter((id) => !dekking.gebouwd.includes(id)).map((id) => `${file}: ${id} no longer built`);
}

const listed = (verbatimText: string): string[] => {
  const parsed = unsafeCast<{ units?: unknown }>(JSON.parse(verbatimText), 'verbatim file is a JSON object');
  expect(Array.isArray(parsed.units), 'a verbatim file holds { "units": string[] }').toBe(true);
  return unsafeCast<string[]>(parsed.units, 'checked above');
};

// ---------------------------------------------------------------------------------------------------------------------
describe('english-conversion-docs/AC-9: the specs of deel H against the pinned list', () => {
  test('english-conversion-docs/AC-9: the fixed list holds exactly the 17 specs of D7, in byte order', () => {
    expect(FILES).toHaveLength(17);
    expect(FILES).toEqual([...FILES].sort((a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b))));
    for (const file of FILES) expect(existsSync(path.join(ROOT, specPath(file))), file).toBe(true);
  });

  test.each(FILES)('english-conversion-docs/AC-9: %s has the English status line', (file) => {
    expect(statusProblems(read(specPath(file)), pinOf(file).status)).toEqual([]);
  });

  test.each(FILES)('english-conversion-docs/AC-9: %s has the English template key', (file) => {
    expect(templateProblems(read(specPath(file)), pinOf(file).mini)).toEqual([]);
  });

  test.each(FILES)('english-conversion-docs/AC-9: %s holds every English template heading with content', (file) => {
    expect(headingProblems(read(specPath(file)), pinOf(file).mini)).toEqual([]);
  });

  test.each(FILES)('english-conversion-docs/AC-9: %s holds a test path per own AC and no Dutch label', (file) => {
    expect(acProblems(specPath(file), read(specPath(file)))).toEqual([]);
  });

  test.each(FILES)('english-conversion-docs/AC-9: %s leaves no Dutch label, marker or n/a word outside code', (file) => {
    expect(keywordProblems(read(specPath(file)))).toEqual([]);
  });

  test.each(FILES)('english-conversion-docs/AC-9: %s has its verbatim file', (file) => {
    const target = verbatimPath(specPath(file));
    expect(existsSync(target), `${file}: verbatim file missing`).toBe(true);
    expect(listed(readFileSync(target, 'utf8'))).toBeInstanceOf(Array);
  });

  test.each(FILES)('english-conversion-docs/AC-9: %s keeps every AC built at the base built', (file) => {
    expect(pinOf(file).built.length).toBeGreaterThan(0);
    expect(coverageProblems(file, pinOf(file).built, realBoom())).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
describe('english-conversion-docs/AC-9: synthetic red cases', () => {
  const render = (headings: readonly string[]): string =>
    headings.map((heading) => `## ${heading}\n\nText.\n`).join('\n');

  test('english-conversion-docs/AC-9: a spec with the English template headings is green on c, in both templates', () => {
    expect(headingProblems(render(englishHeadings(false)), false)).toEqual([]);
    expect(headingProblems(render(englishHeadings(true)), true)).toEqual([]);
  });

  test('english-conversion-docs/AC-9: a spec rendered with the Dutch template headings is red on c', () => {
    expect(headingProblems(render(dutchFull), false).length).toBeGreaterThanOrEqual(dutchFull.length);
    expect(headingProblems(render(dutchMini), true).length).toBeGreaterThanOrEqual(dutchMini.length);
  });

  test('english-conversion-docs/AC-9: an empty or bare n/a heading is red, n/a with a reason is green', () => {
    const headings = englishHeadings(true);
    const [first = '', second = ''] = headings;
    const rest = headings.slice(2);
    const bare = `## ${first}\n\n<!-- note -->\n\n## ${second}\n\nn/a\n\n${render(rest)}`;
    expect(headingProblems(bare, true)).toHaveLength(2);
    const reason = `## ${first}\n\nn/a — no route\n\n## ${second}\n\nText.\n\n${render(rest)}`;
    expect(headingProblems(reason, true)).toEqual([]);
  });

  test('english-conversion-docs/AC-9: a Dutch heading inside a fenced block is no heading', () => {
    const dutch = dutchFull[0] ?? '';
    const text = `${render(englishHeadings(false))}\n\`\`\`\n## ${dutch}\n\`\`\`\n`;
    expect(headingProblems(text, false)).toEqual([]);
  });

  test('english-conversion-docs/AC-9: the Dutch test label or n/a word outside a code span is red on e', () => {
    expect(keywordProblems(`- item ${DUTCH_TEST_LABEL} \`path\`\n`)).toEqual([`left outside code: ${DUTCH_TEST_LABEL}`]);
    expect(keywordProblems(`Text ${DUTCH_NOT_APPLICABLE} here\n`)).toEqual([`left outside code: ${DUTCH_NOT_APPLICABLE}`]);
    for (const marker of DUTCH_MARKERS) expect(keywordProblems(`\`path\` ${marker}\n`), marker).toHaveLength(1);
  });

  test('english-conversion-docs/AC-9: the same words inside a code span or a fenced block are green on e', () => {
    expect(keywordProblems(`The field \`${DUTCH_TEST_LABEL}\` and \`${DUTCH_NOT_APPLICABLE}\` stay.\n`)).toEqual([]);
    expect(keywordProblems(`\`\`\`\n${DUTCH_TEST_LABEL} ${DUTCH_NOT_APPLICABLE}\n\`\`\`\n`)).toEqual([]);
    expect(keywordProblems(`${ENGLISH_TEST_LABEL} \`path\` n/a — reason\n`)).toEqual([]);
  });

  test('english-conversion-docs/AC-9: a Dutch status word or a changed legacy comment is red on a', () => {
    const [dutchWord, englishWord] = concept('specStatus').pairs[1] ?? ['', ''];
    expect(statusProblems(`---\nstatus: ${englishWord} # #1\n---\n`, `status: ${englishWord} # #1`)).toEqual([]);
    expect(statusProblems(`---\nstatus: ${dutchWord} # #1\n---\n`, `status: ${englishWord} # #1`)).toHaveLength(1);
    expect(statusProblems(`---\nstatus: ${englishWord} # #2\n---\n`, `status: ${englishWord} # #1`)).toHaveLength(1);
  });

  test('english-conversion-docs/AC-9: the Dutch template key is red on b, template: mini is green', () => {
    expect(templateProblems('---\nstatus: x\ntemplate: mini\n---\n', true)).toEqual([]);
    expect(templateProblems(`---\nstatus: x\n${DUTCH_KEY}: mini\n---\n`, true).length).toBeGreaterThan(0);
    expect(templateProblems('---\nstatus: x\n---\n', true)).toHaveLength(1);
    expect(templateProblems('---\nstatus: x\n---\n', false)).toEqual([]);
  });

  test('english-conversion-docs/AC-9: an own AC with a test path naming its id is green on d, the Dutch label or a wrong path red', () => {
    const file = specPath('cloud-pr-route.md');
    // The id is built at runtime: a literal own id here would count as coverage for that spec (acDekking).
    const [namespace, ac] = ['cloud-pr-route', 'AC-3'];
    const own = `${namespace}/${ac}`;
    const item = (label: string, target: string): string => `- **${own}** — Text. ${label} \`${target}\`\n`;
    const good = 'test/docs/cloud-pr-route.test.ts';
    expect(acProblems(file, item(ENGLISH_TEST_LABEL, good))).toEqual([]);
    expect(acProblems(file, item(DUTCH_TEST_LABEL, good)).length).toBeGreaterThan(0);
    expect(acProblems(file, item(ENGLISH_TEST_LABEL, 'test/docs/does-not-exist.test.ts'))).toHaveLength(1);
    expect(acProblems(file, item(ENGLISH_TEST_LABEL, 'test/docs/english-docs-ui.test.ts'))).toHaveLength(1);
    expect(acProblems(file, `- **${own}** — Text without a path.\n`)).toHaveLength(1);
  });

  test('english-conversion-docs/AC-9: the coverage assertion is red on a tree without the test that names one listed id', () => {
    const file = 'cloud-pr-route.md';
    const id = 'AC-3';
    const boom = realBoom();
    expect(pinOf(file).built).toContain(id);
    expect(coverageProblems(file, [id], boom)).toEqual([]);
    const spec = namesOfSpec(specPath(file), read(specPath(file)));
    const naming = boom.bestanden.filter((rel) => /(?:^|\/)[^/]+\.test\.[^/]+$|^test\//.test(rel) && covers(boom.lees(rel) ?? '', spec, id));
    expect(naming.length).toBeGreaterThan(0);
    const without = boomOf(boom.bestanden.filter((rel) => !naming.includes(rel)));
    expect(coverageProblems(file, [id], without)).toEqual([`${file}: ${id} no longer built`]);
  });
});

// Part test of deel L of the English conversion (spec english-conversion-docs, AC-13, which is AC-7 for this file list
// plus: rolhek-vooraf.md has status `approved`). The file list, the base status comments and the AC ids that were built
// at the part's base (origin/main when the part started) are fixed in
// test/scripts/fixtures/english-conversion/docs/deel-l/specs.json (D7); the Dutch words that must be gone live in
// headings.json next to it (that folder is a language-check exception). The built ids are stored as bare `AC-n` so the
// fixture names no `<spec>/AC-n` and cannot count as coverage itself. The verbatim files are the ones the generic guard
// of test/docs/rulebook-english.test.ts reads (D16).
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { acDekking, dekt, specNamen, TESTBESTAND } from '../../rails/hooks/lib/ac-dekking.mjs';
import { conceptOf } from '../../rails/hooks/lib/bilingual.mjs';
import { boomWerkmap } from '../../scripts/kit/ac-dekking.mjs';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';

const ROOT = path.resolve(import.meta.dirname, '../..');
const FIXTURES = path.join(ROOT, 'test/scripts/fixtures/english-conversion');
const VERBATIM = path.join(FIXTURES, 'rulebook/verbatim');
const AC = 'english-conversion-docs/AC-13';

interface SpecFixture {
  name: string;
  baseStatus: string;
  statusSuffix: string;
  mini: boolean;
  built: string[];
}
interface Boom {
  bestanden: readonly string[];
  lees: (pad: string) => string | null;
}
interface Dekking {
  gebouwd: string[];
  levend: string[];
}

const SPECS = unsafeCast<{ specs: SpecFixture[] }>(
  JSON.parse(readFileSync(path.join(FIXTURES, 'docs/deel-l/specs.json'), 'utf8')),
  'fixture is a JSON object of this shape',
).specs;
const WORDS = unsafeCast<{
  dutchHeadings: string[];
  dutchKeywords: string[];
  dutchStatusWords: string[];
  dutchFrontKey: string;
}>(
  JSON.parse(readFileSync(path.join(FIXTURES, 'docs/deel-l/headings.json'), 'utf8')),
  'fixture is a JSON object of this shape',
);

const FULL = [
  'Goal',
  'Roles and who sees what',
  'Data changes (with grants)',
  'Routes and error codes',
  'Integration',
  'Copy the shape of',
  'Reuse and UX',
  'Acceptance criteria',
  'Edge cases',
  'Also affects',
  'Out of scope',
  'Test plan',
  'Open questions',
];
const MINI = [
  'Goal',
  'Roles and who sees what',
  'Routes and error codes',
  'Copy the shape of',
  'Acceptance criteria',
  'Reuse and UX',
  'Data changes (with grants)',
  'Open questions',
];

const dekkingOf = unsafeCast<(boom: Boom) => Map<string, Dekking>>(acDekking, 'JS module without types');
const dekt2 = unsafeCast<(text: string, spec: { naam: string; namespace: string | undefined }, ac: string) => boolean>(
  dekt,
  'JS module without types',
);
const namesOf = unsafeCast<
  (file: string, text: string) => { naam: string; namespace: string | undefined; eigen: ReadonlySet<string | undefined> }
>(specNamen, 'JS module without types');
const boomOf = unsafeCast<(root: string) => Boom>(boomWerkmap, 'JS module without types');
const isTestFile = unsafeCast<RegExp>(TESTBESTAND, 'JS module without types');

const fileOf = (spec: SpecFixture): string => `docs/template/specs/${spec.name}.md`;
const read = (file: string): string => readFileSync(path.join(ROOT, file), 'utf8').replaceAll('\r\n', '\n');
const verbatimOf = (file: string): string => path.join(VERBATIM, `${file.replaceAll('/', '__')}.json`);

/** The front matter block, without the fences. */
const frontMatter = (text: string): string => /^---\n([\s\S]*?)\n---/.exec(text)?.[1] ?? '';

/** The `## ` lines of a text, trailing whitespace removed. */
const headingLines = (text: string): string[] =>
  text
    .split('\n')
    .filter((line) => line.startsWith('## '))
    .map((line) => line.trimEnd());

/**
 * The text without closed HTML comments (`<!-- … -->`); an unclosed `<!--` stays. With indexOf instead of a regex replace,
 * so no rebuilt `<!--` remains (CodeQL js/incomplete-multi-character-sanitization), as `zonderCommentaar` in
 * scripts/kit/spec-koppen.mjs does.
 */
function withoutComments(text: string): string {
  let out = '';
  let from = 0;
  let begin = text.indexOf('<!--');
  while (begin !== -1) {
    const end = text.indexOf('-->', begin + 4);
    if (end === -1) break;
    out += text.slice(from, begin);
    from = end + 3;
    begin = text.indexOf('<!--', from);
  }
  return out + text.slice(from);
}

/** The text under `## <heading>` up to the next `## ` heading, without HTML comments; undefined if the heading is absent. */
function sectionOf(text: string, heading: string): string | undefined {
  const lines = text.split('\n');
  const start = lines.findIndex((line) => line.trimEnd() === `## ${heading}`);
  if (start === -1) return undefined;
  const next = lines.findIndex((line, index) => index > start && line.startsWith('## '));
  return withoutComments(lines.slice(start + 1, next === -1 ? undefined : next).join('\n')).trim();
}

/** The reasons a section is not "content or `n/a — <reason>`": empty, a bare `n/a`, or `n/a` without a dash and reason. */
function sectionProblem(heading: string, content: string | undefined): string | null {
  if (content === undefined) return `missing heading ## ${heading}`;
  if (content === '') return `empty section ## ${heading}`;
  if (/^n\/a\b/.test(content) && !/^n\/a — \S/.test(content)) return `n/a without a reason under ## ${heading}`;
  return null;
}

/** The problems of the headings of one spec text against an English heading list. */
function headingProblems(text: string, expected: readonly string[]): string[] {
  const found = headingLines(text);
  const missing = expected.filter((heading) => !found.includes(`## ${heading}`)).map((h) => `missing heading ## ${h}`);
  const dutch = found.filter((line) =>
    WORDS.dutchHeadings.some((name) => line === `## ${name}` || line.startsWith(`## ${name} `)),
  );
  const empty = expected
    .filter((heading) => found.includes(`## ${heading}`))
    .flatMap((heading) => sectionProblem(heading, sectionOf(text, heading)) ?? []);
  return [...missing, ...dutch.map((line) => `Dutch heading left: ${line}`), ...empty];
}

/** The text without fenced blocks and without inline code spans (a span may wrap over one line break). */
function withoutCode(text: string): string {
  let fenced = false;
  const kept: string[] = [];
  for (const line of text.split('\n')) {
    if (/^\s*(```|~~~)/.test(line)) {
      fenced = !fenced;
      continue;
    }
    if (!fenced) kept.push(line);
  }
  return kept.join('\n').replace(/`(?:[^`\n]|\n(?!\s*\n))*`/g, '');
}

/** The Dutch parser keywords still outside a code span. */
const keywordProblems = (text: string): string[] => {
  const bare = withoutCode(text);
  return WORDS.dutchKeywords.filter((word) => bare.includes(word)).map((word) => `Dutch keyword left: ${word}`);
};

const AC_ITEM = /^- \*\*([a-z0-9][\w.-]*)\/(AC-\d+)\*\*[^\n]*(?:\n(?![-#]|[ \t]*$)[^\n]*)*/gm;
const WITHDRAWN = /^- \*\*[^*]+\*\* — (?:Vervallen door|Withdrawn by) ADR \d{4}\b/;
const TEST_FIELD = /(?<![`\p{L}\p{N}_])Test:\s+`([^`\n]+)`/gu;

/** The own AC items that are not withdrawn and hold no `Test:` with a backticked test path. */
function testFieldProblems(file: string, text: string): string[] {
  const { eigen } = namesOf(file, text);
  return [...text.matchAll(AC_ITEM)]
    .filter(([, namespace = '']) => eigen.has(namespace))
    .filter(([item = '']) => !WITHDRAWN.test(item))
    .filter(([item = '']) => ![...item.matchAll(TEST_FIELD)].some(([, p = '']) => isTestFile.test(p) && /\.\w+$/.test(p)))
    .map(([, namespace = '', id = '']) => `${namespace}/${id} has no \`Test:\` path`);
}

/** The built ids of the fixture that the dekking no longer lists as built. */
function lostIds(dekking: Map<string, Dekking>, spec: SpecFixture): string[] {
  const now = dekking.get(fileOf(spec))?.gebouwd ?? [];
  return spec.built.filter((id) => !now.includes(id));
}

describe(`${AC}: the file list`, () => {
  test(`${AC}: the list holds 14 specs from privacy.md to rolhek-vooraf.md in byte order`, () => {
    const names = SPECS.map((spec) => `${spec.name}.md`);
    expect(names).toHaveLength(14);
    expect(names[0]).toBe('privacy.md');
    expect(names[13]).toBe('rolhek-vooraf.md');
    expect(names).toEqual([...names].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)));
  });

  test(`${AC}: the English heading lists equal the names of the concept specHeading`, () => {
    const english = unsafeCast<{ pairs: [string, string][] }>(conceptOf('specHeading'), 'JS module without types')
      .pairs;
    expect(english.map(([, en]) => en)).toEqual(FULL);
    expect(english.map(([nl]) => nl)).toEqual(WORDS.dutchHeadings);
  });

  test.each(SPECS.map((spec) => fileOf(spec)))(`${AC}: %s exists`, (file) => {
    expect(existsSync(path.join(ROOT, file))).toBe(true);
  });
});

describe(`${AC}: status`, () => {
  test.each(SPECS)(`${AC}: $name has an English status word and its legacy comment byte for byte`, (spec) => {
    const lines = frontMatter(read(fileOf(spec))).split('\n');
    expect(WORDS.dutchStatusWords).toContain(spec.baseStatus);
    expect(lines).toContain(`status: approved${spec.statusSuffix}`);
    expect(lines.filter((line) => line.startsWith('status:'))).toHaveLength(1);
  });

  test(`${AC}: rolhek-vooraf.md has status exactly \`approved\``, () => {
    expect(frontMatter(read('docs/template/specs/rolhek-vooraf.md')).split('\n')).toContain('status: approved');
  });
});

describe(`${AC}: headings`, () => {
  test.each(SPECS.filter((spec) => !spec.mini))(
    `${AC}: $name has every heading of the full template in English with content`,
    (spec) => {
      expect(headingProblems(read(fileOf(spec)), FULL)).toEqual([]);
    },
  );

  test.each(SPECS.filter((spec) => spec.mini))(
    `${AC}: $name is a mini spec with template: mini and the mini headings in English`,
    (spec) => {
      const text = read(fileOf(spec));
      const front = frontMatter(text).split('\n');
      expect(front).toContain('template: mini');
      expect(front.filter((line) => line.startsWith(WORDS.dutchFrontKey))).toEqual([]);
      expect(headingProblems(text, MINI)).toEqual([]);
    },
  );

  test(`${AC}: a Dutch heading and an empty or bare n/a section are reported (red sample)`, () => {
    const sample = `---\nstatus: approved\n---\n\n## ${WORDS.dutchHeadings[0] ?? ''}\n\ntext\n\n## Goal\n\n## Reuse and UX\n\nn/a\n`;
    const problems = headingProblems(sample, ['Goal', 'Reuse and UX', 'Test plan']);
    expect(problems).toContain('Dutch heading left: ## Doel');
    expect(problems).toContain('empty section ## Goal');
    expect(problems).toContain('n/a without a reason under ## Reuse and UX');
    expect(problems).toContain('missing heading ## Test plan');
  });
});

describe(`${AC}: keywords`, () => {
  test.each(SPECS)(`${AC}: $name has no Dutch keyword outside a code span`, (spec) => {
    expect(keywordProblems(read(fileOf(spec)))).toEqual([]);
  });

  test.each(SPECS)(`${AC}: $name has a Test: path in every own, non-withdrawn AC`, (spec) => {
    expect(testFieldProblems(fileOf(spec), read(fileOf(spec)))).toEqual([]);
  });

  test(`${AC}: the keyword and Test: assertions are red on a Dutch sample and ignore code spans`, () => {
    const dutchWord = WORDS.dutchKeywords[0] ?? '';
    expect(keywordProblems(`x (${WORDS.dutchKeywords[3] ?? ''}) and \`${dutchWord}\`\n`)).toHaveLength(1);
    expect(keywordProblems(`\`${dutchWord}\` and\n\`\`\`\n${dutchWord}\n\`\`\`\n`)).toEqual([]);
    const own = (field: string): string => `- **ns/AC-1** — Given x. ${field}\n`;
    expect(testFieldProblems('docs/template/specs/ns.md', own('Test: `test/a.test.ts`'))).toEqual([]);
    expect(testFieldProblems('docs/template/specs/ns.md', own(`${dutchWord} \`test/a.test.ts\``))).toHaveLength(1);
    expect(testFieldProblems('docs/template/specs/ns.md', own(''))).toHaveLength(1);
    const withdrawn = '- **ns/AC-2** — Withdrawn by ADR 0095 (reason). Was: x\n';
    expect(testFieldProblems('docs/template/specs/ns.md', withdrawn)).toEqual([]);
  });
});

describe(`${AC}: the verbatim files`, () => {
  test.each(SPECS.map((spec) => fileOf(spec)))(`${AC}: %s has its verbatim file`, (file) => {
    expect(existsSync(verbatimOf(file))).toBe(true);
  });
});

describe(`${AC}: coverage (acDekking)`, () => {
  const boom = boomOf(ROOT);
  const dekking = dekkingOf(boom);

  test(`${AC}: the fixture lists built ids for every spec`, () => {
    for (const spec of SPECS) expect(spec.built.length, spec.name).toBeGreaterThan(0);
  });

  test.each(SPECS)(`${AC}: every AC id built at the base is still built in $name`, (spec) => {
    expect(lostIds(dekking, spec)).toEqual([]);
  });

  test(`${AC}: the coverage assertion is red on a copy without the tests that name one listed id`, () => {
    const spec = SPECS[0];
    const id = spec?.built[0];
    if (spec === undefined || id === undefined) throw new Error('fixture holds no built id');
    const file = fileOf(spec);
    const names = namesOf(file, read(file));
    const naming = boom.bestanden.filter(
      (pad) => isTestFile.test(pad) && dekt2(boom.lees(pad) ?? '', names, id),
    );
    expect(naming.length).toBeGreaterThan(0);
    const copy: Boom = { bestanden: boom.bestanden.filter((pad) => !naming.includes(pad)), lees: boom.lees };
    expect(lostIds(dekkingOf(copy), spec)).toEqual([id]);
  });
});

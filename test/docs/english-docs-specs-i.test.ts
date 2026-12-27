// Part test of deel I of the English conversion (spec english-conversion-docs, AC-10, same shape as AC-7): the eight
// specs from `eigen-account.md` to `gebouwd-zonder-nummer.md`, fixed in byte order at base origin/main `1b1df40`, both
// ends included (D7). The verbatim files are the ones the generic guard of test/docs/rulebook-english.test.ts reads (D16).
//
// `english-conversion-database.md` sorts inside the range but was added after `d6eeb06`, during phase 4, and is written in
// English, so it belongs to no part (D7, Edge cases). The four `english-conversion-*` specs are English prose at the base
// and are checked for the end state only (AC-7), although three of them still carry Dutch headings, status words and
// test keywords that this part converts.
//
// The Dutch words that must be gone are read from the word table of rails/hooks/lib/bilingual.mjs, so this file holds
// no Dutch text itself.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { acDekking } from '../../rails/hooks/lib/ac-dekking.mjs';
import { WORDS } from '../../rails/hooks/lib/bilingual.mjs';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';
import { expectAbsent } from '../support/absence';

const ROOT = path.resolve(import.meta.dirname, '../..');
const VERBATIM = path.join(ROOT, 'test/scripts/fixtures/english-conversion/rulebook/verbatim');
const AC = 'english-conversion-docs/AC-10';

const ids = (from: number, to: number): string[] =>
  Array.from({ length: to - from + 1 }, (_, index) => `AC-${String(from + index)}`);
const list = (...numbers: number[]): string[] => numbers.map((n) => `AC-${String(n)}`);

/** The file list of deel I (D7) and, per spec, the AC ids built at the base (an AC built later is no change). */
const BUILT_AT_BASE: Readonly<Record<string, readonly string[]>> = {
  'docs/template/specs/eigen-account.md': ids(1, 15),
  'docs/template/specs/english-conversion-docs.md': list(1, 2, 3, 18, 20, 22, 23, 24),
  // CHANGED (ADR 0100 point 5): AC-7, AC-38 and AC-40 are withdrawn; they only stated that shadow mode is gone.
  'docs/template/specs/english-conversion-expand.md': ids(1, 45).filter((id) => !['AC-7', 'AC-38', 'AC-40'].includes(id)),
  'docs/template/specs/english-conversion-rulebook.md': [...ids(1, 9), ...list(11, 12), ...ids(14, 21)],
  'docs/template/specs/english-conversion-tools.md': ids(1, 34),
  'docs/template/specs/foutreferentie.md': ids(1, 17),
  'docs/template/specs/gate-basis.md': ids(1, 9),
  'docs/template/specs/gebouwd-zonder-nummer.md': [...list(5, 6, 10, 11, 12, 14), ...ids(16, 29)],
};
const FILES = Object.keys(BUILT_AT_BASE);

interface Concept {
  pairs: readonly (readonly [string, string])[];
}
const words = unsafeCast<Readonly<Record<string, Concept>>>(WORDS, 'JS module without types');
const pairsOf = (name: string): readonly (readonly [string, string])[] => words[name]?.pairs ?? [];
const dutchOf = (name: string): string[] => pairsOf(name).map(([dutch]) => dutch);
const englishOf = (name: string): string[] => pairsOf(name).map(([, english]) => english);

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
// The Dutch spellings that no spec may keep outside code (the first three marks; `(nog niet gebouwd)` is another matter).
const DUTCH_KEYWORDS = [...dutchOf('testField'), ...dutchOf('pathMarker').slice(0, 3), ...dutchOf('notApplicable')];

const read = (file: string): string => readFileSync(path.join(ROOT, file), 'utf8').replaceAll('\r\n', '\n');
const nameOf = (file: string): string => path.basename(file, '.md');

/** The lines outside fenced code blocks, with their text. */
function outsideFences(text: string): string[] {
  const kept: string[] = [];
  let fenced = false;
  for (const line of text.split('\n')) {
    if (/^\s*(?:```|~~~)/.test(line)) fenced = !fenced;
    else if (!fenced) kept.push(line);
  }
  return kept;
}

/**
 * The text without the parts between an opening and a closing marker, with indexOf instead of a regex replace (no
 * backtracking, and no re-assembled marker left over: CodeQL js/incomplete-multi-character-sanitization). An unclosed
 * opening marker stays. `close` defaults to `open`.
 */
function without(text: string, open: string, close = open): string {
  let kept = '';
  let from = 0;
  let begin = text.indexOf(open);
  while (begin !== -1) {
    const end = text.indexOf(close, begin + open.length);
    if (end === -1) break;
    kept += text.slice(from, begin);
    from = end + close.length;
    begin = text.indexOf(open, from);
  }
  return kept + text.slice(from);
}

/** The prose of a text: no fenced blocks, no code spans (double-backtick spans first, then single). */
const prose = (text: string): string => without(without(outsideFences(text).join('\n'), '``'), '`');

/** The Dutch keywords left in the prose of a text. */
const dutchLeft = (text: string): string[] => DUTCH_KEYWORDS.filter((word) => prose(text).includes(word));

const frontMatter = (text: string): string => /^---\n([\s\S]*?)\n---/.exec(text)?.[1] ?? '';

/** The text below a `## ` heading up to the next `## ` heading outside fences, without HTML comments; undefined if absent. */
function content(text: string, heading: string): string | undefined {
  const lines = outsideFences(text);
  const start = lines.indexOf(`## ${heading}`);
  if (start === -1) return undefined;
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => line.startsWith('## '));
  return without((end === -1 ? rest : rest.slice(0, end)).join('\n'), '<!--', '-->');
}

/** True when the content is empty or says only `n/a` (the English word of the not-applicable concept). */
function isEmpty(body: string): boolean {
  const bare = body.trim();
  return bare === '' || englishOf('notApplicable').some((word) => bare.replace(/\.$/, '') === word.replace(/\.$/, ''));
}

/** The headings of a template that are missing, empty or out of order in the text. */
function headingProblems(text: string, template: readonly string[]): string[] {
  const lines = outsideFences(text);
  const problems: string[] = [];
  let last = -1;
  for (const heading of template) {
    const body = content(text, heading);
    const at = lines.indexOf(`## ${heading}`);
    if (body === undefined) problems.push(`missing: ## ${heading}`);
    else if (isEmpty(body)) problems.push(`empty: ## ${heading}`);
    else if (at < last) problems.push(`out of order: ## ${heading}`);
    last = Math.max(last, at);
  }
  return problems;
}

/** The Dutch template heading lines still in the text. */
const dutchHeadings = (text: string): string[] =>
  outsideFences(text).filter((line) => dutchOf('specHeading').some((dutch) => line === `## ${dutch}`));

interface Item {
  id: string;
  text: string;
}
// An own AC item (`- **<name or namespace>/AC-n**` up to the next item, heading or blank line).
const ITEM = /^- \*\*([a-z0-9][\w.-]*)\/(AC-\d+)\*\*[^\n]*(?:\n(?![-#]|[ \t]*$)[^\n]*)*/gm;

function ownItems(file: string, text: string): Item[] {
  const own = [nameOf(file), /^namespace:\s*(\S+)\s*$/m.exec(frontMatter(text))?.[1]];
  return [...text.matchAll(ITEM)]
    .filter(([, name]) => own.includes(name))
    .map(([whole, , id]) => ({ id: id ?? '', text: whole }));
}

const WITHDRAWN = /^- \*\*[^*]+\*\* — Withdrawn by ADR \d{4}\b[\s\S]*\bWas:/;
const TEST_FIELD = /(?<!`)\bTest:\s*`[^`\s<]+\.\w+`/;

/** The own ACs that hold no `Test:` path and are not withdrawn. */
const itemsWithoutTest = (file: string, text: string): string[] =>
  ownItems(file, text)
    .filter((item) => !WITHDRAWN.test(item.text) && !TEST_FIELD.test(item.text))
    .map((item) => item.id);

/** The status line value and the rest of its line, or undefined. */
const statusLine = (text: string): { word: string; rest: string } | undefined => {
  const found = /^status:[ \t]*(\S+)([^\n]*)$/m.exec(frontMatter(text));
  return found === null ? undefined : { word: found[1] ?? '', rest: found[2] ?? '' };
};

// The real tracked tree, read once.
interface Boom {
  bestanden: readonly string[];
  lees: (pad: string) => string | null;
}
type Dekking = { gebouwd: string[] };
const dekking = unsafeCast<(boom: Boom) => Map<string, Dekking>>(acDekking, 'JS module without types');
let tree: Boom | undefined;
function realTree(): Boom {
  if (tree !== undefined) return tree;
  const bestanden = execFileSync('git', ['ls-files'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 26 })
    .split('\n')
    .filter((file) => file !== '');
  const cache = new Map<string, string | null>();
  const lees = (pad: string): string | null => {
    const known = cache.get(pad);
    if (known !== undefined) return known;
    const full = path.join(ROOT, pad);
    const text = existsSync(full) ? readFileSync(full, 'utf8') : null;
    cache.set(pad, text);
    return text;
  };
  tree = { bestanden, lees };
  return tree;
}

describe(`${AC}: the file list`, () => {
  test(`${AC}: the eight specs of the range exist and none of the other range specs is listed`, () => {
    expect(FILES).toHaveLength(8);
    expect(FILES.every((file) => existsSync(path.join(ROOT, file)))).toBe(true);
    expect(FILES).not.toContain('docs/template/specs/english-conversion-database.md');
  });
});

describe(`${AC}: status, template and headings`, () => {
  test.each(FILES)(`${AC}: %s has an English status word`, (file) => {
    const status = statusLine(read(file));
    expect(status, 'a status line in the front matter').toBeDefined();
    expect(englishOf('specStatus')).toContain(status?.word);
    expect(status?.rest === '' || status?.rest.startsWith(' #')).toBe(true);
  });

  test(`${AC}: eigen-account keeps its legacy status comment byte for byte`, () => {
    expect(frontMatter(read('docs/template/specs/eigen-account.md')).split('\n')).toContain('status: approved # #484');
  });

  test.each(FILES)(`${AC}: %s names its template in English when it is a mini spec`, (file) => {
    const front = frontMatter(read(file));
    const mini = /^(?:template|sjabloon):[ \t]*mini\s*$/m.test(front);
    if (mini) expect(front).toMatch(/^template:[ \t]*mini\s*$/m);
    const key = dutchOf('specFrontKey').join('|');
    expectAbsent(front, new RegExp(`^(?:${key}):`, 'm'), {
      recognizes: [`${dutchOf('specFrontKey')[0] ?? ''}: mini`],
      allows: ['template: mini', 'status: approved'],
    });
  });

  test.each(FILES)(`${AC}: %s holds every heading of its template in English, with content`, (file) => {
    const text = read(file);
    const mini = /^template:[ \t]*mini\s*$/m.test(frontMatter(text));
    expect(headingProblems(text, mini ? MINI : FULL)).toEqual([]);
  });

  test.each(FILES)(`${AC}: %s keeps no Dutch template heading line`, (file) => {
    expect(dutchHeadings(read(file))).toEqual([]);
  });

  test(`${AC}: the English heading names are the English words of the word table`, () => {
    expect(englishOf('specHeading')).toEqual(FULL);
  });
});

describe(`${AC}: acceptance criteria and keywords`, () => {
  test.each(FILES)(`${AC}: %s has own ACs, each with a Test: path unless withdrawn`, (file) => {
    const text = read(file);
    expect(ownItems(file, text).length).toBeGreaterThan(0);
    expect(itemsWithoutTest(file, text)).toEqual([]);
  });

  test.each(FILES)(`${AC}: %s keeps no Dutch keyword outside code`, (file) => {
    expect(dutchLeft(read(file))).toEqual([]);
  });

  test(`${AC}: the keyword check ignores code spans and fences and flags prose`, () => {
    const [field = '', mark = '', none = ''] = [dutchOf('testField')[0], dutchOf('pathMarker')[0], dutchOf('notApplicable')[0]];
    expect(dutchLeft(`text \`${field}\` and \`\`${mark}\`\`\n\`\`\`\n${none}\n\`\`\`\n`)).toEqual([]);
    expect(dutchLeft(`A line ${field} \`path\` ${mark}`)).toEqual([field, mark]);
  });

  test(`${AC}: the AC check flags a missing Test: path and accepts a withdrawn item`, () => {
    const sample = [
      '- **sample/AC-1** — Given a, then b. Test: `test/a.test.ts`',
      '- **sample/AC-2** — Given a, then b.',
      '- **sample/AC-3** — Withdrawn by ADR 0104 (reason). Was: a thing.',
      '',
    ].join('\n');
    expect(itemsWithoutTest('docs/template/specs/sample.md', sample)).toEqual(['AC-2']);
  });
});

describe(`${AC}: the verbatim files`, () => {
  test.each(FILES)(`${AC}: %s has its verbatim file`, (file) => {
    expect(existsSync(path.join(VERBATIM, `${file.replaceAll('/', '__')}.json`))).toBe(true);
  });
});

describe(`${AC}: coverage`, () => {
  test.each(FILES)(`${AC}: %s still has every AC built at the base built`, (file) => {
    const found = dekking(realTree()).get(file);
    expect(found, `${file} is read by acDekking`).toBeDefined();
    const missing = (BUILT_AT_BASE[file] ?? []).filter((id) => !(found?.gebouwd ?? []).includes(id));
    expect(missing).toEqual([]);
  });

  // The red case: a copy of the tree without the test file that names one listed id no longer builds that id.
  test(`${AC}: a tree without the test that names one listed AC no longer builds it`, () => {
    const real = realTree();
    const [spec, ac, testFile] = ['docs/template/specs/gate-basis.md', 'AC-1', 'test/rails/gate-basis.test.ts'];
    expect(real.bestanden).toContain(testFile);
    expect(dekking(real).get(spec)?.gebouwd).toContain(ac);
    const without: Boom = { bestanden: real.bestanden.filter((file) => file !== testFile), lees: real.lees };
    const after = dekking(without).get(spec)?.gebouwd ?? [];
    expect(after).not.toContain(ac);
    expect(after.length).toBeLessThan(dekking(real).get(spec)?.gebouwd.length ?? 0);
  });
});

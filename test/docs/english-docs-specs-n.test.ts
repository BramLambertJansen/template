// Part test of deel N of the English conversion (spec english-conversion-docs, AC-15, D7, D15, D16): the 21 specs in
// docs/template/specs/ from the release spec to the spec without prompt, in LC_ALL=C byte order, as they existed at
// d6eeb06. `ui-language.md` is newer and already English: it is in no part (D7). None of the 21 is English at the base.
//
// The base data (status lines, front matter, `## ` headings, lines with Dutch keywords, the AC ids built at the base, the
// withdrawn blocks) lives in test/scripts/fixtures/english-conversion/docs/deel-n/base.json, read from `git show
// 1b1df40:<file>` and with `/AC-` written as ` AC-` so the fixture names no AC id (a fixture under test/ counts as a test
// file for the coverage index). It is a language-check exception; no Dutch string stands in this file.
//
// Red cases (D15): every predicate that must fail on the Dutch base is run on that base data and must report a failure.
// How red was checked against the real base files as well: the predicates `statusViolation`, `templateKeyViolations`,
// `missingHeadings`, `dutchHeadings`, `leftovers` and `strictTest` were run once on `git show 1b1df40:<file>` of each of
// the 21 specs while writing this test; every one reported a failure on the Dutch text (the fixture holds that same data).
// The coverage red case drops the test files that name one listed id from a copy of the test index.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { acDekking, dekt, eigenaarStatus, specNamen, vervallenAcs } from '../../rails/hooks/lib/ac-dekking.mjs';
import { conceptOf } from '../../rails/hooks/lib/bilingual.mjs';
import { frontmatter, namesOf, templateValue } from '../../rails/hooks/lib/document-words.mjs';
import { geldigeToets } from '../../scripts/kit/ac-toets.mjs';
import { KOPPEN_MINI, KOPPEN_VOL, specKoppenViolations } from '../../scripts/kit/spec-koppen.mjs';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';

const ROOT = path.resolve(import.meta.dirname, '../..');
const FIXTURES = path.join(ROOT, 'test/scripts/fixtures/english-conversion');
const VERBATIM = path.join(FIXTURES, 'rulebook/verbatim');
const AC = 'english-conversion-docs/AC-15';
const DIR = 'docs/template/specs';

interface BaseSpec {
  statusLine: string;
  frontmatter: string[];
  headings: string[];
  built: string[];
  levend: string[];
  keywordLines: string[];
}
interface Base {
  files: string[];
  specs: Record<string, BaseSpec>;
  templateregime: Record<string, string>;
  templateRepoAc5: string;
}
const BASE = unsafeCast<Base>(
  JSON.parse(readFileSync(path.join(FIXTURES, 'docs/deel-n/base.json'), 'utf8')),
  'fixture is a JSON object of this shape',
);
const NAMES = BASE.files;

interface Violation {
  key: string;
}
interface Boom {
  bestanden: readonly string[];
  lees: (pad: string) => string | null;
}
interface Dekking {
  gebouwd: string[];
  vervallen: string[];
}
const acDekkingTyped = unsafeCast<(boom: Boom) => Map<string, Dekking>>(acDekking, 'JS module without types');
const dektTyped = unsafeCast<(tekst: string, spec: { naam: string; namespace: string | undefined }, ac: string) => boolean>(
  dekt,
  'JS module without types',
);
const eigenaarStatusTyped = unsafeCast<(text: string) => string | undefined>(eigenaarStatus, 'JS module without types');
const specNamenTyped = unsafeCast<
  (file: string, text: string) => { naam: string; namespace: string | undefined; eigen: ReadonlySet<string | undefined> }
>(specNamen, 'JS module without types');
const vervallenAcsTyped = unsafeCast<
  (
    spec: { file: string; text: string; eigen: ReadonlySet<string | undefined> },
    files: readonly string[],
    read: (file: string) => string | null,
  ) => Set<string>
>(vervallenAcs, 'JS module without types');
const pairsOf = unsafeCast<(concept: string) => { pairs: [string, string][] }>(conceptOf, 'JS module without types');
const namesOfTyped = unsafeCast<(concept: string, dutch: string) => [string, string]>(namesOf, 'JS module without types');
const frontmatterTyped = unsafeCast<(text: string) => string>(frontmatter, 'JS module without types');
const templateValueTyped = unsafeCast<(text: string) => string | undefined>(templateValue, 'JS module without types');
const geldigeToetsTyped = unsafeCast<(text: string) => boolean>(geldigeToets, 'JS module without types');
const koppenVol = unsafeCast<readonly string[]>(KOPPEN_VOL, 'JS module without types');
const koppenMini = unsafeCast<readonly string[]>(KOPPEN_MINI, 'JS module without types');
const specKoppenTyped = unsafeCast<(spec: { file: string; text: string; oud: string | null }) => Violation[]>(
  specKoppenViolations,
  'JS module without types',
);

// The words of the bilingual table, never written here as Dutch literals.
const STATUS_EN = (nl: string): string => namesOfTyped('specStatus', nl)[1];
const HEADING_EN = (nl: string): string => namesOfTyped('specHeading', nl)[1];
const ALL_DUTCH_HEADINGS = pairsOf('specHeading').pairs.map(([nl]) => nl);
const SJABLOON_KEY = pairsOf('specFrontKey').pairs.map(([nl]) => nl)[0] ?? '';
const TEMPLATE_KEY = pairsOf('specFrontKey').pairs.map(([, en]) => en)[0] ?? '';
const TOETS_LABEL = pairsOf('testField').pairs.map(([nl]) => nl)[0] ?? '';
const LEFTOVER_WORDS = [
  TOETS_LABEL,
  ...pairsOf('pathMarker')
    .pairs.slice(0, 3)
    .map(([nl]) => nl),
  ...pairsOf('notApplicable').pairs.map(([nl]) => nl),
];
const WITHDRAWN_EN = pairsOf('acWithdrawal').pairs.map(([, en]) => en)[0] ?? '';

const read = (file: string): string => readFileSync(path.join(ROOT, file), 'utf8');
const specText = (name: string): string => read(`${DIR}/${name}.md`);
const lineList = (text: string): string[] => text.split('\n').map((line) => line.trimEnd());

/** The lines outside fenced code blocks. */
function outsideFences(lines: readonly string[]): string[] {
  const kept: string[] = [];
  let fence = '';
  for (const line of lines) {
    const opener = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1];
    if (fence !== '') {
      if (opener !== undefined && opener[0] === fence[0] && opener.length >= fence.length) fence = '';
    } else if (opener !== undefined) {
      fence = opener;
    } else {
      kept.push(line);
    }
  }
  return kept;
}

const headingLines = (lines: readonly string[]): string[] => outsideFences(lines).filter((line) => line.startsWith('## '));
const startsWithWord = (line: string, name: string): boolean =>
  new RegExp(`^## ${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}_])`, 'u').test(line);

/** The English status line a base status line must become: the word translated, the legacy comment unchanged. */
function expectedStatus(baseLine: string): string {
  const match = /^status: (\S+)(.*)$/.exec(baseLine);
  return `status: ${STATUS_EN(match?.[1] ?? '')}${match?.[2] ?? ''}`;
}
/** A message when the status line is not the English form of the base line. */
function statusViolation(headLine: string | undefined, baseLine: string): string | null {
  return headLine === expectedStatus(baseLine) ? null : `status line "${headLine ?? ''}", expected "${expectedStatus(baseLine)}"`;
}

/** Messages for the template key: a mini spec has `template: mini`, no spec has the Dutch key. */
function templateKeyViolations(front: readonly string[], mini: boolean): string[] {
  const found: string[] = [];
  if (front.some((line) => line.startsWith(`${SJABLOON_KEY}:`))) found.push('Dutch template key present');
  if (mini && !front.includes(`${TEMPLATE_KEY}: mini`)) found.push('template: mini missing');
  return found;
}

/** The English heading names of the template of a spec that have no `## ` line. */
function missingHeadings(headings: readonly string[], mini: boolean): string[] {
  return (mini ? koppenMini : koppenVol)
    .map(HEADING_EN)
    .filter((name) => !headings.some((line) => startsWithWord(line, name)));
}
/** The Dutch spec heading names still present as a `## ` line. */
function dutchHeadings(headings: readonly string[]): string[] {
  return ALL_DUTCH_HEADINGS.filter((name) => headings.some((line) => startsWithWord(line, name)));
}

/** The lines outside fenced blocks and code spans that still hold a Dutch keyword. */
function leftovers(text: string): string[] {
  return outsideFences(lineList(text))
    .map((line) => line.replace(/`[^`\n]*`/g, ''))
    .filter((line) => LEFTOVER_WORDS.some((word) => line.includes(word)));
}

const AC_ITEM = /^- \*\*([a-z0-9][\w.-]*)\/(AC-\d+)\*\*[^\n]*(?:\n(?![-#]|[ \t]*$)[^\n]*)*/gm;
/** `Test:` with a valid test path; the Dutch label does not count. */
const strictTest = (item: string): boolean =>
  /(?<![`\p{L}\p{N}_])Test:\s+`[^`\n]+`/u.test(item) && geldigeToetsTyped(item);

const tracked = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], {
  cwd: ROOT,
  encoding: 'utf8',
  maxBuffer: 1e9,
})
  .split('\n')
  .filter((file) => file !== '' && existsSync(path.join(ROOT, file)));
const cache = new Map<string, string | null>();
const lees = (pad: string): string | null => {
  if (!cache.has(pad)) cache.set(pad, existsSync(path.join(ROOT, pad)) ? read(pad) : null);
  return cache.get(pad) ?? null;
};

// CHANGED (ADR 0100 point 5): criteria built at the base and withdrawn since; each must really be withdrawn (below).
const WITHDRAWN_SINCE: Readonly<Record<string, readonly string[]>> = {
  templateregime: ['AC-13'],
  'vervallen-documenten-weg': ['AC-1', 'AC-2', 'AC-3', 'AC-4', 'AC-7'],
};

/** The ids `<spec>/AC-n` built at the base that are neither built in this tree nor withdrawn since. */
function lostCoverage(boom: Boom): string[] {
  const dekking = acDekkingTyped(boom);
  return NAMES.flatMap((name) => {
    const now = dekking.get(`${DIR}/${name}.md`)?.gebouwd ?? [];
    return (BASE.specs[name]?.built ?? [])
      .filter((id) => !now.includes(id) && !(WITHDRAWN_SINCE[name] ?? []).includes(id))
      .map((id) => `${name}:${id}`);
  });
}

describe(`${AC}: the file list`, () => {
  test(`${AC}: 21 specs in LC_ALL=C byte order, ui-language is in no part`, () => {
    expect(NAMES).toHaveLength(21);
    expect([...NAMES].sort()).toEqual(NAMES);
    expect(NAMES).not.toContain('ui-language');
    expect(Object.keys(BASE.specs).sort()).toEqual([...NAMES].sort());
  });

  test.each(NAMES)(`${AC}: %s exists and was Dutch at the base`, (name) => {
    expect(existsSync(path.join(ROOT, DIR, `${name}.md`))).toBe(true);
    const base = BASE.specs[name];
    expect(dutchHeadings(base?.headings ?? []).length, 'Dutch headings at the base').toBeGreaterThan(0);
  });
});

describe(`${AC}: status line`, () => {
  test.each(NAMES)(`${AC}: %s has an English status word, its legacy comment unchanged`, (name) => {
    const head = lineList(specText(name)).find((line) => line.startsWith('status:'));
    expect(statusViolation(head, BASE.specs[name]?.statusLine ?? '')).toBeNull();
  });

  test(`${AC}: red on the Dutch base: every base status line is rejected`, () => {
    for (const name of NAMES) {
      const base = BASE.specs[name]?.statusLine ?? '';
      expect(statusViolation(base, base), name).not.toBeNull();
    }
  });
});

describe(`${AC}: template key`, () => {
  const mini = NAMES.filter((name) => (BASE.specs[name]?.frontmatter ?? []).includes(`${SJABLOON_KEY}: mini`));

  test(`${AC}: the four mini specs of the base`, () => {
    expect(mini).toEqual(['text-link', 'typografie-en-layout', 'ui-weergave-basis', 'web-kit-correctheid']);
  });

  test.each(NAMES)(`${AC}: %s has template: mini only when mini, never the Dutch key`, (name) => {
    const front = frontmatterTyped(specText(name)).split('\n');
    expect(templateKeyViolations(front, mini.includes(name))).toEqual([]);
    if (mini.includes(name)) expect(templateValueTyped(specText(name))).toBe('mini');
  });

  test(`${AC}: red on the Dutch base: each mini spec is rejected`, () => {
    for (const name of mini) {
      expect(templateKeyViolations(BASE.specs[name]?.frontmatter ?? [], true), name).not.toEqual([]);
    }
  });
});

describe(`${AC}: headings`, () => {
  test.each(NAMES)(`${AC}: %s has every template heading in English, no Dutch heading, with content`, (name) => {
    const text = specText(name);
    const mini = templateValueTyped(text) === 'mini';
    const heads = headingLines(lineList(text));
    expect({ missing: missingHeadings(heads, mini), dutch: dutchHeadings(heads) }).toEqual({ missing: [], dutch: [] });
    if (eigenaarStatusTyped(text) !== 'vervallen') {
      expect(specKoppenTyped({ file: `${DIR}/${name}.md`, text, oud: null }).map((v) => v.key)).toEqual([]);
    }
  });

  test(`${AC}: red on the Dutch base: each spec misses English headings and holds Dutch ones`, () => {
    for (const name of NAMES) {
      const base = BASE.specs[name];
      const mini = (base?.frontmatter ?? []).includes(`${SJABLOON_KEY}: mini`);
      expect(missingHeadings(base?.headings ?? [], mini), name).not.toEqual([]);
      expect(dutchHeadings(base?.headings ?? []), name).not.toEqual([]);
    }
  });
});

describe(`${AC}: keywords and Test: paths`, () => {
  test.each(NAMES)(`${AC}: %s has no Dutch keyword outside code`, (name) => {
    expect(leftovers(specText(name))).toEqual([]);
  });

  test(`${AC}: red on the Dutch base: the keyword lines of the base are reported`, () => {
    const withLines = NAMES.filter((name) => (BASE.specs[name]?.keywordLines.length ?? 0) > 0);
    expect(withLines.length).toBeGreaterThan(15);
    const reported = withLines.filter((name) => leftovers((BASE.specs[name]?.keywordLines ?? []).join('\n')).length > 0);
    expect(reported.length).toBeGreaterThan(15);
  });

  test.each(NAMES)(`${AC}: %s: every own, non-withdrawn AC holds an English Test: path`, (name) => {
    const file = `${DIR}/${name}.md`;
    const text = specText(name);
    const { eigen } = specNamenTyped(file, text);
    const withdrawn = vervallenAcsTyped({ file, text, eigen }, tracked, lees);
    const missing = [...text.matchAll(AC_ITEM)]
      .filter(([, owner, id]) => eigen.has(owner) && !withdrawn.has(id ?? ''))
      .filter(([item]) => !strictTest(item))
      .map(([, , id]) => id);
    expect(missing).toEqual([]);
  });

  test(`${AC}: red on the Dutch base: the Dutch label with a path is not an English Test: path`, () => {
    const dutch = NAMES.flatMap((name) => BASE.specs[name]?.keywordLines ?? []).filter((line) =>
      new RegExp(`${TOETS_LABEL}\\s+\`[^\`]+\``).test(line),
    );
    expect(dutch.length).toBeGreaterThan(50);
    for (const line of dutch) expect(strictTest(line), line).toBe(false);
  });
});

describe(`${AC}: verbatim files (D16)`, () => {
  test.each(NAMES)(`${AC}: %s has its verbatim file`, (name) => {
    const file = path.join(VERBATIM, `docs__template__specs__${name}.md.json`);
    expect(existsSync(file)).toBe(true);
    const parsed = unsafeCast<{ units: unknown }>(JSON.parse(readFileSync(file, 'utf8')), 'fixture is a JSON object');
    expect(Array.isArray(parsed.units)).toBe(true);
  });
});

describe(`${AC}: AC coverage`, () => {
  const boom: Boom = { bestanden: tracked, lees };

  test(`${AC}: the base fixture lists built ACs`, () => {
    const total = NAMES.reduce((sum, name) => sum + (BASE.specs[name]?.built.length ?? 0), 0);
    expect(total).toBeGreaterThan(150);
  });

  test(`${AC}: every AC built at the base is still built`, () => {
    expect(lostCoverage(boom)).toEqual([]);
  });

  test.each(Object.entries(WITHDRAWN_SINCE))(`${AC}: the criteria of %s that no longer count are withdrawn`, (name, ids) => {
    expect(acDekkingTyped(boom).get(`${DIR}/${name}.md`)?.vervallen).toEqual(expect.arrayContaining([...ids]));
  });

  test(`${AC}: red when the test index loses the file that names one listed id`, () => {
    const name = NAMES[1] ?? '';
    const id = BASE.specs[name]?.built[0] ?? '';
    const spec = specNamenTyped(`${DIR}/${name}.md`, specText(name));
    const reduced = tracked.filter((file) => !(/^test\//.test(file) && dektTyped(lees(file) ?? '', spec, id)));
    expect(reduced.length).toBeLessThan(tracked.length);
    expect(lostCoverage({ bestanden: reduced, lees })).toContain(`${name}:${id}`);
  });
});

describe(`${AC}: withdrawal forms`, () => {
  test(`${AC}: the withdrawn AC of the repo spec keeps the withdrawal form`, () => {
    const prefix = ['- **template-repo', '/AC-5**'].join('');
    const line = lineList(specText('template-repo')).find((entry) => entry.startsWith(prefix)) ?? '';
    expect(line.startsWith(`${prefix} — ${WITHDRAWN_EN} 0095`)).toBe(true);
    expect(line).toContain(' Was: ');
  });

  test(`${AC}: red on the Dutch base: the base line does not start with the English form`, () => {
    const prefix = ['- **template-repo', '/AC-5**'].join('');
    expect(`${prefix}${BASE.templateRepoAc5}`.startsWith(`${prefix} — ${WITHDRAWN_EN} 0095`)).toBe(false);
  });

  const blockOf = (text: string, number: string): string => {
    const head = ['- **templateregime', `/AC-${number}**`].join('');
    const begin = text.indexOf(head);
    const next = text.indexOf('- **templateregime/', begin + 1);
    return begin === -1 ? '' : text.slice(begin, next === -1 ? undefined : next);
  };
  const pinsWithdrawn = (block: string): boolean => /withdrawn[^.]{0,80}ADR 0093|ADR 0093[^.]{0,80}withdrawn/i.test(block);
  const pinsContentCheck = (block: string): boolean =>
    /content check[\s\S]{0,400}ADR 0093|ADR 0093[\s\S]{0,400}content check/i.test(block);

  test.each(['1', '6', '7', '14'])(`${AC}: the regime spec AC-%s block pins ADR 0093 as withdrawn`, (number) => {
    expect(pinsWithdrawn(blockOf(specText('templateregime'), number))).toBe(true);
  });

  test(`${AC}: the regime spec AC-7 block pins ADR 0093 next to the content check`, () => {
    expect(pinsContentCheck(blockOf(specText('templateregime'), '7'))).toBe(true);
  });

  test(`${AC}: red on the Dutch base: the base blocks do not pin the English key words`, () => {
    for (const number of ['1', '6', '7', '14']) expect(pinsWithdrawn(BASE.templateregime[number] ?? ''), number).toBe(false);
    expect(pinsContentCheck(BASE.templateregime['7'] ?? '')).toBe(false);
  });
});

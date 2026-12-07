// Part test of deel F of the English conversion (spec english-conversion-docs, AC-7): the eleven specs ac-toets.md to
// app-padtabel.md (byte order, both ends included, D7). The assertions are pure functions over a spec text, so the same
// functions are shown red on a Dutch sample (fixtures under test/scripts/fixtures/english-conversion/docs/deel-f/, a
// language-check exception) and green on an English one. The base facts (status comments, template values, the AC ids
// built at the part's base) are fixed in base.json (D7); the verbatim files are the ones the generic guard of
// test/docs/rulebook-english.test.ts reads (D16).
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { acDekking, specNamen, vervallenAcs } from '../../rails/hooks/lib/ac-dekking.mjs';
import { frontmatter, namesOf, templateValue } from '../../rails/hooks/lib/document-words.mjs';
import { KOPPEN_MINI, KOPPEN_VOL, specKoppenViolations } from '../../scripts/kit/spec-koppen.mjs';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';

const ROOT = path.resolve(import.meta.dirname, '../..');
const FIXTURES = path.join(ROOT, 'test/scripts/fixtures/english-conversion');
const DIR = path.join(FIXTURES, 'docs/deel-f');
const VERBATIM = path.join(FIXTURES, 'rulebook/verbatim');
const SPEC_DIR = 'docs/template/specs';
const AC = 'english-conversion-docs/AC-7';

interface Boom {
  bestanden: readonly string[];
  lees: (pad: string) => string | null;
}
interface BaseSpec {
  statusComment: string;
  sjabloon: string | null;
  built: string[];
}
interface Base {
  baseSha: string;
  files: string[];
  specs: Record<string, BaseSpec>;
}

const readJson = (file: string): unknown => JSON.parse(readFileSync(path.join(DIR, file), 'utf8'));
const BASE = unsafeCast<Base>(readJson('base.json'), 'fixture is a JSON object of this shape');
const DUTCH = unsafeCast<{ keywords: string[]; dutchStatus: string; sampleStatusComment: string; emptyHeadingKey: string }>(
  readJson('dutch.json'),
  'fixture is a JSON object of this shape',
);
const DUTCH_SAMPLE = readFileSync(path.join(DIR, 'dutch-sample.md'), 'utf8');

// The file list fixed at the part's base (D7) lives in the fixture, under the language-check exception.
const NAMES = BASE.files;
// Own ACs withdrawn at the base (ADR 0095 point 6); every other listed spec has none.
const WITHDRAWN_AT_BASE: Record<string, string[]> = { achtergrondtaken: ['AC-45'], 'agent-samenvoegen': ['AC-7'] };
// One listed id and the only test file that names it, for the red proof of the coverage assertion.
const DROP_CASE = { spec: 'agents-leveren', id: 'AC-1', file: 'test/hooks/meting-per-rol.test.ts' };
const ENGLISH_STATUS = ['proposed', 'approved', 'withdrawn'];

const specPath = (name: string): string => `${SPEC_DIR}/${name}.md`;
const read = (file: string): string => readFileSync(path.join(ROOT, file), 'utf8').replaceAll('\r\n', '\n');
const baseOf = (name: string): BaseSpec => {
  const base = BASE.specs[name];
  if (base === undefined) throw new Error(`no base fixture for ${name}`);
  return base;
};
const escapeRegex = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const TRACKED = execFileSync('git', ['ls-files'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 27 })
  .split('\n')
  .filter((line) => line !== '');
const workingTree: Boom = {
  bestanden: TRACKED,
  lees: (file) => (existsSync(path.join(ROOT, file)) ? readFileSync(path.join(ROOT, file), 'utf8') : null),
};

/** The lines outside fenced blocks (a fence closes with at least as many of the same character). */
function linesOutsideFences(text: string): string[] {
  const kept: string[] = [];
  let fence = '';
  for (const line of text.split('\n')) {
    const opener = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1];
    if (fence !== '') {
      if (opener !== undefined && opener[0] === fence[0] && opener.length >= fence.length && line.trim() === opener) fence = '';
    } else if (opener === undefined) {
      kept.push(line);
    } else {
      fence = opener;
    }
  }
  return kept;
}

/** The text without fenced blocks and without inline code spans. */
const proseOf = (text: string): string =>
  linesOutsideFences(text)
    .map((line) => line.replace(/`[^`\n]*`/g, ''))
    .join('\n');

/** The front-matter status word is English and its legacy comment is byte-equal to the base comment. */
function statusFailures(text: string, baseComment: string): string[] {
  const found = /^status:[ \t]*(\S+)(.*)$/m.exec(frontmatter(text));
  if (found === null) return ['no status line'];
  const [, word = '', rest = ''] = found;
  const failures: string[] = [];
  if (!ENGLISH_STATUS.includes(word)) failures.push(`status word "${word}" is not English`);
  if (rest !== baseComment) failures.push(`status comment is "${rest}", base comment is "${baseComment}"`);
  return failures;
}

/** The template key is `template` with the base value; a spec without one at the base has none now either. */
function templateFailures(text: string, baseSjabloon: string | null): string[] {
  const front = frontmatter(text);
  const failures: string[] = [];
  if (/^sjabloon:/m.test(front)) failures.push('front-matter key "sjabloon" is still Dutch');
  const hasEnglish = /^template:/m.test(front);
  if (baseSjabloon === null && hasEnglish) failures.push('a template key appeared where the base had none');
  if (baseSjabloon !== null && !hasEnglish) failures.push('the English key "template" is missing');
  if (baseSjabloon !== null && hasEnglish && templateValue(text) !== baseSjabloon) failures.push('template value differs');
  return failures;
}

/** Every heading of the spec's template is an English `## ` heading with content; no Dutch spec heading is left. */
function headingFailures(file: string, text: string): string[] {
  const koppen = templateValue(text) === 'mini' ? KOPPEN_MINI : KOPPEN_VOL;
  const headings = linesOutsideFences(text)
    .filter((line) => line.startsWith('## '))
    .map((line) => line.trimEnd());
  const missing = koppen
    .filter((kop) => !headings.includes(`## ${namesOf('specHeading', kop)[1]}`))
    .map((kop) => `English heading missing for "${kop}"`);
  const dutchLeft = KOPPEN_VOL.filter((kop) =>
    headings.some((line) => new RegExp(`^## ${escapeRegex(kop)}(?![\\p{L}\\p{N}_])`, 'u').test(line)),
  ).map((kop) => `Dutch heading left: "## ${kop}"`);
  const content = specKoppenViolations({ file, text, oud: null })
    .filter(({ key }) => /:(?:kop-leeg|kop-dubbel|sjabloon-dubbel)\b/.test(key))
    .map(({ key }) => key);
  return [...missing, ...dutchLeft, ...content];
}

/** The Dutch keywords that occur outside code spans and fenced blocks. */
function keywordFailures(text: string): string[] {
  const prose = proseOf(text);
  return DUTCH.keywords.filter((word) => new RegExp(escapeRegex(word), 'i').test(prose));
}

const AC_ITEM = /^- \*\*([a-z0-9][\w.-]*)\/(AC-\d+)\*\*[^\n]*(?:\n(?![-#]|[ \t]*$)[^\n]*)*/gm;
const TEST_FIELD = /(?<![`\p{L}\p{N}_])Test:\s+`([^`\n]+\.[a-z0-9]+)`/u;

/** Every own, living AC item holds `Test:` followed by a backticked path. */
function acTestFailures(file: string, text: string, withdrawn: ReadonlySet<string>): string[] {
  const { eigen } = specNamen(file, text);
  const items = [...text.matchAll(AC_ITEM)].filter(([, name]) => eigen.has(name));
  return items
    .filter(([item, , id = '']) => !withdrawn.has(id) && !TEST_FIELD.test(item))
    .map(([, , id = '']) => `${id} has no "Test:" path`);
}

/** The ids built at the base (`<spec>/<id>`) that the coverage of `boom` no longer lists as built. */
function lostBuilt(boom: Boom): string[] {
  const coverage = acDekking(boom);
  return NAMES.flatMap((name) =>
    baseOf(name)
      .built.filter((id) => !(coverage.get(specPath(name))?.gebouwd ?? []).includes(id))
      .map((id) => `${name}/${id}`),
  );
}

/** An English spec of the given template: every heading with content, one `n/a — reason`, one AC with a Test path. */
function englishSpec(template: 'mini' | 'full'): string {
  const koppen = template === 'mini' ? KOPPEN_MINI : KOPPEN_VOL;
  // Positions in KOPPEN_VOL: 4 is the integration heading, 7 the acceptance-criteria heading.
  const sections = koppen.map((kop) => {
    const english = namesOf('specHeading', kop)[1];
    const body =
      english === namesOf('specHeading', KOPPEN_VOL[7] ?? '')[1]
        ? '- **english-sample/AC-1** — The page lists the rows. Test: `test/docs/sample.test.ts`'
        : kop === KOPPEN_VOL[4]
          ? 'n/a — no external service.'
          : 'Some content, with `Toets:` and `n.v.t.` quoted as code.';
    return `## ${english}\n\n${body}\n`;
  });
  const key = template === 'mini' ? 'template: mini\n' : '';
  const fenced = '```md\n## Doel\nToets: `x`\n```\n';
  return `---\nstatus: approved # legacy comment\n${key}namespace: english-sample\n---\n\n# Sample\n\n${fenced}\n${sections.join('\n')}`;
}

describe(`${AC}: the file list`, () => {
  test(`${AC}: the fixture lists the eleven specs of deel F in byte order`, () => {
    expect(NAMES).toHaveLength(11);
    expect([NAMES[0], NAMES.at(-1)]).toEqual(['ac-toets', 'app-padtabel']);
    // Byte order is that of the file names, so `accountbeheer-uitbreiding.md` ('-') precedes `accountbeheer.md` ('.').
    const fileNames = NAMES.map((name) => `${name}.md`);
    expect([...fileNames].sort()).toEqual(fileNames);
    expect(Object.keys(BASE.specs).sort()).toEqual([...NAMES].sort());
  });

  test(`${AC}: every listed spec exists`, () => {
    for (const name of NAMES) expect(existsSync(path.join(ROOT, specPath(name))), name).toBe(true);
  });
});

describe(`${AC}: the assertions are red on a Dutch sample and green on an English one`, () => {
  test(`${AC}: the status assertion reports the Dutch status word and a changed comment`, () => {
    const failures = statusFailures(DUTCH_SAMPLE, DUTCH.sampleStatusComment);
    expect(failures).toHaveLength(1);
    expect(failures[0]).toContain(DUTCH.dutchStatus);
    expect(statusFailures(DUTCH_SAMPLE.replace(DUTCH.dutchStatus, 'approved'), ' # other comment')).toHaveLength(1);
  });

  test(`${AC}: the template assertion reports the Dutch key`, () => {
    expect(templateFailures(DUTCH_SAMPLE, 'mini')).toContain('front-matter key "sjabloon" is still Dutch');
  });

  test(`${AC}: the heading assertion reports Dutch headings, missing English ones and a bare n.v.t.`, () => {
    const failures = headingFailures('docs/template/specs/dutch-sample.md', DUTCH_SAMPLE);
    expect(failures.filter((failure) => failure.startsWith('English heading missing'))).toHaveLength(KOPPEN_MINI.length);
    expect(failures.filter((failure) => failure.startsWith('Dutch heading left'))).toHaveLength(KOPPEN_MINI.length);
    expect(failures.some((failure) => failure.includes(DUTCH.emptyHeadingKey))).toBe(true);
  });

  test(`${AC}: the keyword assertion reports every Dutch keyword outside code`, () => {
    expect(keywordFailures(DUTCH_SAMPLE)).toEqual(DUTCH.keywords);
  });

  test(`${AC}: the AC assertion reports every own AC without an English Test path`, () => {
    expect(acTestFailures('docs/template/specs/dutch-sample.md', DUTCH_SAMPLE, new Set())).toEqual([
      'AC-1 has no "Test:" path',
      'AC-2 has no "Test:" path',
      'AC-3 has no "Test:" path',
    ]);
    expect(acTestFailures('docs/template/specs/dutch-sample.md', DUTCH_SAMPLE, new Set(['AC-3']))).toHaveLength(2);
  });

  test.each(['mini', 'full'] as const)(`${AC}: an English %s sample passes every assertion`, (template) => {
    const text = englishSpec(template);
    const file = 'docs/template/specs/english-sample.md';
    expect(statusFailures(text, ' # legacy comment')).toEqual([]);
    expect(templateFailures(text, template === 'mini' ? 'mini' : null)).toEqual([]);
    expect(headingFailures(file, text)).toEqual([]);
    expect(keywordFailures(text)).toEqual([]);
    expect(acTestFailures(file, text, new Set())).toEqual([]);
  });

  test(`${AC}: the coverage assertion is red on a copy of the tree without the one test file that names a listed id`, () => {
    const id = `${DROP_CASE.spec}/${DROP_CASE.id}`;
    expect(lostBuilt(workingTree)).not.toContain(id);
    const copy: Boom = {
      bestanden: TRACKED.filter((file) => file !== DROP_CASE.file),
      lees: (file) => (file === DROP_CASE.file ? null : workingTree.lees(file)),
    };
    expect(TRACKED).toContain(DROP_CASE.file);
    expect(lostBuilt(copy)).toEqual([id]);
  });
});

describe.each(NAMES)(`${AC}: %s`, (name) => {
  const file = specPath(name);
  const base = baseOf(name);

  test(`${AC}: ${name} has an English status word and keeps its legacy comment`, () => {
    expect(statusFailures(read(file), base.statusComment)).toEqual([]);
  });

  test(`${AC}: ${name} has template: mini if and only if it had sjabloon: mini at the base`, () => {
    expect(templateFailures(read(file), base.sjabloon)).toEqual([]);
  });

  test(`${AC}: ${name} holds every template heading in English, with content, and no Dutch one`, () => {
    expect(headingFailures(file, read(file))).toEqual([]);
  });

  test(`${AC}: ${name} holds a Test path in every living own AC`, () => {
    const text = read(file);
    const { eigen } = specNamen(file, text);
    const withdrawn = vervallenAcs({ file, text, eigen }, TRACKED, workingTree.lees);
    expect([...withdrawn].sort()).toEqual(WITHDRAWN_AT_BASE[name] ?? []);
    expect(acTestFailures(file, text, withdrawn)).toEqual([]);
  });

  test(`${AC}: ${name} has no Dutch keyword outside code`, () => {
    expect(keywordFailures(read(file))).toEqual([]);
  });

  test(`${AC}: ${name} has its verbatim file`, () => {
    expect(existsSync(path.join(VERBATIM, `${file.replaceAll('/', '__')}.json`))).toBe(true);
  });
});

// The real Dutch base of each listed spec, read from git at the part's base (D7): the status, heading and keyword
// assertions are red on it. All eleven held Dutch headings at the base, so none is checked for the end state only.
describe(`${AC}: the Dutch base of each listed spec`, () => {
  test(`${AC}: the base commit is the one pinned in base.json`, () => {
    expect(BASE.baseSha).toMatch(/^[0-9a-f]{40}$/);
  });

  test.each(NAMES)(`${AC}: %s at the Dutch base fails the status, heading and keyword assertions`, (name) => {
    const file = specPath(name);
    const dutch = execFileSync('git', ['show', `${BASE.baseSha}:${file}`], { cwd: ROOT, encoding: 'utf8' });
    expect(statusFailures(dutch, baseOf(name).statusComment)).not.toEqual([]);
    expect(headingFailures(file, dutch)).not.toEqual([]);
    expect(keywordFailures(dutch)).not.toEqual([]);
  });
});

describe(`${AC}: the ACs built at the base are still built`, () => {
  test(`${AC}: the base fixture lists built ids`, () => {
    const total = NAMES.reduce((sum, name) => sum + baseOf(name).built.length, 0);
    expect(total).toBeGreaterThan(100);
  });

  test(`${AC}: every id built at the base is still in the built list of the working tree`, () => {
    expect(lostBuilt(workingTree)).toEqual([]);
  });
});

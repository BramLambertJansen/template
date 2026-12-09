// Part test of part Y of phase 6 of the English conversion (spec english-conversion-strings, D4, D5, D10, D16; AC-31,
// AC-32): the spec templates docs/specs/_template.md, docs/specs/_mini.md and scripts/kit/templates/spec.md.tmpl carry
// the English names of the concept `specHeading`, English prose and English front matter words, the readers keep
// reading a Dutch spec, and `pnpm new:resource` writes an English skeleton that the ratchet reads as a complete spec.
// Every Dutch word here comes from the shared word table, so this file holds no Dutch prose of its own.
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { WORDS } from '../../rails/hooks/lib/bilingual.mjs';
import { heelWoord } from '../../rails/hooks/lib/ac-dekking.mjs';
import { geldigeToets, specViolations } from '../../scripts/kit/ac-toets.mjs';
import { docsViolations } from '../../scripts/kit/check-docs.mjs';
import { extractUnits } from '../../scripts/kit/check-language.mjs';
import { isDutch, readParserKeywords } from '../../scripts/kit/language-detector.mjs';
import { plan } from '../../scripts/kit/new-resource.mjs';
import { KOPPEN_MINI, KOPPEN_VOL, specKoppenViolations } from '../../scripts/kit/spec-koppen.mjs';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';
import { expectAbsent } from '../support/absence.ts';
import { ROOT, STRINGS_FIXTURES, STRING_CLASSES, namedAcIds, parseFixture } from './helpers/english-part.ts';

const FULL = 'docs/specs/_template.md';
const MINI = 'docs/specs/_mini.md';
const SKELETON = 'scripts/kit/templates/spec.md.tmpl';
const PART_FILES = [MINI, FULL, SKELETON];
/** Kept classes whose entry must still be a unit of its file (D10); `ui-text` and `other-track` may be released. */
const MUST_STAY = ['parsed-dutch', 'dutch-on-purpose', 'quote'];

const raw: unknown = JSON.parse(readFileSync(path.join(STRINGS_FIXTURES, 'y.json'), 'utf8'));
const fixture = parseFixture(raw);
const keywords = unsafeCast<string[]>(readParserKeywords(ROOT), 'JS module without types');

interface Unit {
  kind: string;
  text: string;
  line: number;
}
const unitsOf = unsafeCast<(file: string, text: string) => Unit[]>(extractUnits, 'JS module without types');
const dutch = unsafeCast<(text: string, words: readonly string[]) => boolean>(isDutch, 'JS module without types');
const wholeWord = unsafeCast<(name: string) => RegExp>(heelWoord, 'JS module without types');

/** The pairs of a concept of the shared word table, as `[dutch, english]`. */
const pairsOf = (concept: 'specHeading' | 'specStatus' | 'specFrontKey' | 'testField' | 'pathMarker') =>
  unsafeCast<readonly (readonly [string, string])[]>(WORDS[concept]?.pairs ?? [], 'JS module without types').map(
    ([nl, en]): [string, string] => [nl, en],
  );
const HEADINGS = pairsOf('specHeading');
const englishOf = (nl: string): string => HEADINGS.find(([word]) => word === nl)?.[1] ?? `(no pair for ${nl})`;
const dutchOf = (en: string): string => HEADINGS.find(([, word]) => word === en)?.[0] ?? `(no pair for ${en})`;
const [[FRONT_KEY_NL, FRONT_KEY_EN]] = [pairsOf('specFrontKey')[0] ?? ['', '']];
const TEST_FIELD_EN = pairsOf('testField')[0]?.[1] ?? '';
const NEW_MARKER_EN = pairsOf('pathMarker')[0]?.[1] ?? '';

const read = (file: string): string => readFileSync(path.join(ROOT, file), 'utf8');
const headingsOf = (text: string): string[] => [...text.matchAll(/^## (.+?)[ \t]*$/gm)].map((match) => match[1] ?? '');
const joinAc = (id: { ns: string; ac: number }): string => `${id.ns}/AC-${String(id.ac)}`;
const byteOrder = (list: readonly string[]): string[] =>
  [...list].sort((a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b)));
const keptHere = (file: string, text: string): boolean =>
  fixture.kept.some((entry) => entry.file === file && entry.text === text);
const proseOf = (file: string, text: string): Unit[] => unitsOf(file, text).filter((unit) => unit.kind === 'prose');

/** The text of a file at the base; throws naming `git fetch --unshallow` when the base is missing (rule 7g). */
function atBase(file: string): string {
  const present = spawnSync('git', ['-C', ROOT, 'cat-file', '-e', `${fixture.base}^{commit}`]);
  if (present.status !== 0)
    throw new Error(`part y: base ${fixture.base} is not in this clone; run git fetch --unshallow (rule 7g)`);
  return execFileSync('git', ['-C', ROOT, 'show', `${fixture.base}:${file}`], { encoding: 'utf8' });
}

/** The expected `## ` headings: KOPPEN_VOL, KOPPEN_MINI, and for the skeleton "Open questions" first. */
const EXPECTED_FULL = KOPPEN_VOL.map(englishOf);
const EXPECTED_MINI = KOPPEN_MINI.map(englishOf);
const OPEN_QUESTIONS = 'Open questions';
// The skeleton puts "Open questions" first on purpose: the owner answers them before anything else. That deviation of
// the skeleton from _template.md is pinned by test/rails/new-resource-spec-vorm.test.ts; every other heading keeps the
// order of KOPPEN_VOL.
const EXPECTED_SKELETON = [OPEN_QUESTIONS, ...EXPECTED_FULL.filter((heading) => heading !== OPEN_QUESTIONS)];

describe('english-conversion-strings/AC-31: the part Y fixture', () => {
  test('english-conversion-strings/AC-31: the fixture names part y, its three files in byte order, its base and lists', () => {
    expect(fixture.part).toBe('y');
    expect(byteOrder(fixture.area)).toEqual(byteOrder(PART_FILES));
    expect(fixture.base).toBe('eb57d9787e7ad886cd867b10eab3332970298c87');
    expect(fixture.files).toEqual(byteOrder(PART_FILES));
    expect(Object.keys(fixture.acIds).filter((file) => !fixture.files.includes(file))).toEqual([]);
    expect(fixture.kept.filter((entry) => !STRING_CLASSES.includes(entry.class))).toEqual([]);
    expect(fixture.deferred).toEqual([]);
  });

  test('english-conversion-strings/AC-31: the AC ids of each listed file are the ids it named at the base', () => {
    for (const file of fixture.files) {
      const stored = (fixture.acIds[file] ?? []).map(joinAc).sort();
      expect(stored, `${file}: acIds of the fixture against the base`).toEqual([...namedAcIds(atBase(file))].sort());
    }
  });

  test('english-conversion-strings/AC-31: each listed file had a Dutch prose unit at the base', () => {
    for (const file of fixture.files) {
      const dutchUnits = proseOf(file, atBase(file)).filter((unit) => dutch(unit.text, keywords));
      expect(dutchUnits.length, `${file}: Dutch prose units at the base`).toBeGreaterThan(0);
    }
  });

  test('english-conversion-strings/AC-31: every AC id a listed file named at the base is still named as a whole word', () => {
    const lost = fixture.files.flatMap((file) =>
      (fixture.acIds[file] ?? []).map(joinAc).filter((id) => !wholeWord(id).test(read(file))),
    );
    expect(lost).toEqual([]);
  });
});

describe('english-conversion-strings/AC-31: the headings of the templates', () => {
  test('english-conversion-strings/AC-31: _template.md has the English headings in the order of KOPPEN_VOL', () => {
    expect(headingsOf(read(FULL))).toEqual(EXPECTED_FULL);
  });

  test('english-conversion-strings/AC-31: _mini.md has the English headings in the order of KOPPEN_MINI', () => {
    expect(headingsOf(read(MINI))).toEqual(EXPECTED_MINI);
  });

  test('english-conversion-strings/AC-31: spec.md.tmpl has the English headings, "Open questions" first', () => {
    expect(headingsOf(read(SKELETON))).toEqual(EXPECTED_SKELETON);
  });

  test('english-conversion-strings/AC-31: no template keeps a Dutch heading form', () => {
    const dutchHeadings = new Set(HEADINGS.map(([nl]) => nl));
    const left = PART_FILES.flatMap((file) =>
      headingsOf(read(file))
        .filter((heading) => dutchHeadings.has(heading))
        .map((heading) => `${file}: ## ${heading}`),
    );
    expect(left).toEqual([]);
  });
});

/**
 * A unit text without what D11 keeps verbatim and other tracks rename (D10 `other-track`): code spans (paths, script
 * names, identifiers such as `docs/gouden-pad.md`), generator placeholders (`__naam__`) and `spec <namespace>`
 * references. The recall check reads only the prose around them; a quoted Dutch phrase outside a code span still counts.
 */
const withoutVerbatim = (text: string): string =>
  text
    .replaceAll(/`[^`]*`/g, ' ')
    .replaceAll(/__\w+?__/g, ' ')
    .replaceAll(/\bspec [a-z0-9][\w.-]*/g, ' ');

/** The Dutch words of the kit (.kit/parser-dutch-words.json, field `words`), as the part helper reads them. */
const kitList: unknown = Reflect.get(Object(JSON.parse(read('.kit/parser-dutch-words.json'))), 'words');
const KIT_WORDS: ReadonlySet<string> = new Set(
  Array.isArray(kitList) ? kitList.filter((word): word is string => typeof word === 'string') : [],
);

/** The kit Dutch words of a text the detector misses: camelCase split, lower case, at least two letters. */
function recallWords(text: string, words: readonly string[]): string[] {
  if (dutch(text, words)) return [];
  const found = (
    text
      .replaceAll(/\\[a-zA-Z]/g, ' ')
      .replaceAll(/(\p{Ll})(\p{Lu})/gu, '$1 $2')
      .match(/\p{L}{2,}/gu) ?? []
  ).map((word) => word.toLowerCase());
  return [...new Set(found.filter((word) => KIT_WORDS.has(word)))];
}
describe('english-conversion-strings/AC-31: the prose of the templates', () => {
  test('english-conversion-strings/AC-31: no Dutch prose unit outside the kept list', () => {
    const unkept = PART_FILES.flatMap((file) =>
      proseOf(file, read(file))
        .filter((unit) => !keptHere(file, unit.text) && dutch(unit.text, keywords))
        .map((unit) => `${file}:${String(unit.line)}: ${unit.text}`),
    );
    expect(unkept).toEqual([]);
  });

  test('english-conversion-strings/AC-31: no prose unit holds a kit Dutch word the detector misses (recall)', () => {
    const hits = PART_FILES.flatMap((file) =>
      proseOf(file, read(file))
        .filter((unit) => !keptHere(file, unit.text))
        .flatMap((unit) => {
          const words = recallWords(withoutVerbatim(unit.text), keywords);
          return words.length === 0 ? [] : [`${file}:${String(unit.line)}: [${words.join(', ')}] ${unit.text}`];
        }),
    );
    expect(hits).toEqual([]);
  });

  test('english-conversion-strings/AC-31: every kept entry that must stay is still a prose unit of its file', () => {
    const stale = fixture.kept
      .filter((entry) => MUST_STAY.includes(entry.class))
      .filter((entry) => !proseOf(entry.file, read(entry.file)).some((unit) => unit.text === entry.text))
      .map((entry) => `${entry.file}: kept ${entry.class} entry gone: ${entry.text}`);
    expect(stale).toEqual([]);
  });
});

/** The front matter of a template (between the first two `---` lines). */
const frontOf = (text: string): string => text.split(/^---[ \t]*$/m)[1] ?? '';
const STATUS = pairsOf('specStatus');
const statusLine = (file: string): { value: string; comment: string } => {
  const match = /^status:[ \t]*(\S+)[ \t]*(?:#(.*))?$/m.exec(frontOf(read(file)));
  return { value: match?.[1] ?? '', comment: match?.[2] ?? '' };
};
const wordIn = (word: string, text: string): boolean =>
  new RegExp(`(?<![\\p{L}\\p{N}_-])${word}(?![\\p{L}\\p{N}_-])`, 'u').test(text);

describe('english-conversion-strings/AC-31: the front matter of the templates', () => {
  test('english-conversion-strings/AC-31: the status value is the English word of specStatus', () => {
    const proposed = STATUS[0]?.[1] ?? '';
    for (const file of PART_FILES) expect(statusLine(file).value, file).toBe(proposed);
  });

  test('english-conversion-strings/AC-31: the status comment lists the English status words and no Dutch one', () => {
    for (const file of PART_FILES) {
      const { comment } = statusLine(file);
      expect(
        STATUS.filter(([, en]) => !wordIn(en, comment)).map(([, en]) => en),
        `${file}: English words missing`,
      ).toEqual([]);
      expect(
        STATUS.filter(([nl]) => wordIn(nl, comment)).map(([nl]) => nl),
        `${file}: Dutch words left`,
      ).toEqual([]);
    }
  });

  test('english-conversion-strings/AC-31: _mini.md has the English template key and no Dutch one', () => {
    const front = frontOf(read(MINI));
    expect(front).toMatch(new RegExp(`^${FRONT_KEY_EN}:[ \\t]*mini[ \\t]*$`, 'm'));
    // The ban covers only the template key of the front matter; the English key stays allowed.
    for (const file of PART_FILES)
      expectAbsent(frontOf(read(file)), new RegExp(`^[ \\t]*${FRONT_KEY_NL}[ \\t]*:`, 'm'), {
        recognizes: [`${FRONT_KEY_NL}: mini`, `  ${FRONT_KEY_NL} : mini`],
        allows: [`${FRONT_KEY_EN}: mini`, 'namespace: sample'],
      });
  });
});

const SAMPLE = 'docs/specs/sample.md';
/** A new spec with these headings, each with content, and this status (and template key, for a mini spec). */
function sampleSpec(headings: readonly string[], front: { status: string; template?: string }): string {
  const key = front.template === undefined ? '' : `${FRONT_KEY_EN}: ${front.template}\n`;
  const body = headings.map((heading) => `## ${heading}\n\nSample content for this heading.\n`).join('\n');
  return `---\nstatus: ${front.status}\nnamespace: sample\n${key}---\n\n# Sample\n\n${body}`;
}
const koppen = unsafeCast<(spec: { file: string; text: string; oud: string | null }) => { key: string }[]>(
  specKoppenViolations,
  'JS module without types',
);
const keysOf = (text: string): string[] => koppen({ file: SAMPLE, text, oud: null }).map((violation) => violation.key);

describe('english-conversion-strings/AC-31: spec-koppen reads both languages', () => {
  test('english-conversion-strings/AC-31: a new spec with the English headings passes spec-koppen', () => {
    expect(keysOf(sampleSpec(EXPECTED_FULL, { status: STATUS[0]?.[1] ?? '' }))).toEqual([]);
    expect(keysOf(sampleSpec(EXPECTED_MINI, { status: STATUS[0]?.[1] ?? '', template: 'mini' }))).toEqual([]);
  });

  test('english-conversion-strings/AC-31: a new spec with the Dutch headings passes spec-koppen', () => {
    expect(keysOf(sampleSpec(KOPPEN_VOL, { status: STATUS[0]?.[0] ?? '' }))).toEqual([]);
  });

  test('english-conversion-strings/AC-31: a new spec missing one English heading is red with kop-ontbreekt', () => {
    const missing = 'Edge cases';
    const text = sampleSpec(
      EXPECTED_FULL.filter((heading) => heading !== missing),
      { status: STATUS[0]?.[1] ?? '' },
    );
    expect(keysOf(text)).toEqual([`docs:${SAMPLE}:kop-ontbreekt:${dutchOf(missing)}`]);
  });
});

// The files plan() reads, copied into a temporary directory (as test/rails/new-resource-spec-vorm.test.ts does).
const NEEDED = [
  '.prettierrc.json',
  'db/ids.json',
  'db/migrations',
  'src/shared/permissions.ts',
  'src/shared/permissions.test.ts',
  'src/shared/contracts/index.ts',
  'src/shared/limits.ts',
  'src/api/app.ts',
  'src/web/copy/ui.ts',
  'src/web/lib/nav.ts',
  'src/web/routes.test.tsx',
];
const NAME = 'invoices';
const GENERATED = `docs/specs/${NAME}.md`;
interface Planned {
  bestanden: { pad: string; inhoud: string }[];
}
const planOf = unsafeCast<(root: string, name: string) => Promise<Planned>>(plan, 'JS module without types');

let generated: Promise<{ pad: string; inhoud: string }> | null = null;
/** The spec skeleton `pnpm new:resource invoices` plans in a temporary copy (phase 1: one file). */
function skeleton(): Promise<{ pad: string; inhoud: string }> {
  generated ??= (async () => {
    const root = mkdtempSync(path.join(tmpdir(), 'english-strings-y-'));
    for (const file of NEEDED) cpSync(path.join(ROOT, file), path.join(root, file), { recursive: true });
    mkdirSync(path.join(root, 'docs/specs'), { recursive: true });
    const planned = await planOf(root, NAME);
    return planned.bestanden[0] ?? { pad: '', inhoud: '' };
  })();
  return generated;
}

/** The text under `## <heading>` (English or Dutch name) up to the next `## ` heading, or ''. */
function section(text: string, english: string): string {
  const names = [english, dutchOf(english)].map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const start = new RegExp(`^## (?:${names.join('|')})[ \\t]*$`, 'm').exec(text);
  if (start === null) return '';
  const rest = text.slice(start.index + start[0].length);
  const end = /^## /m.exec(rest);
  return end === null ? rest : rest.slice(0, end.index);
}

/** The check-docs violations of a repository with only the generated spec and the paths it copies the shape of. */
async function docsFindings(spec: string): Promise<string[]> {
  const root = mkdtempSync(path.join(tmpdir(), 'english-strings-y-docs-'));
  const files: Record<string, string> = { 'package.json': JSON.stringify({ scripts: {} }), [GENERATED]: spec };
  for (const [file, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), content);
  }
  for (const match of section(spec, 'Copy the shape of').matchAll(/`([^`\n]+)`/g)) {
    const file = (match[1] ?? '').replace(/:\d+(-\d+)?$/, '');
    if (!file.includes('/') || !existsSync(path.join(ROOT, file))) continue;
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    cpSync(path.join(ROOT, file), path.join(root, file));
  }
  execFileSync('git', ['init', '-q'], { cwd: root });
  execFileSync('git', ['add', '-A'], { cwd: root });
  const found = unsafeCast<{ key: string; message: string }[]>(await docsViolations(root), 'JS module without types');
  return found.filter((violation) => violation.key.includes(GENERATED)).map((violation) => violation.message);
}

const AC_LINE = new RegExp(`^- \\*\\*${NAME}/AC-\\d+\\*\\* — .*$`, 'gm');

describe('english-conversion-strings/AC-32: the generated spec skeleton', () => {
  test('english-conversion-strings/AC-32: new:resource writes docs/specs/<name>.md with the English headings', async () => {
    const { pad, inhoud } = await skeleton();
    expect(pad).toBe(GENERATED);
    expect(headingsOf(inhoud)).toEqual(EXPECTED_SKELETON);
  });

  test('english-conversion-strings/AC-32: its AC-n lines end with Test: and a test path marked (new)', async () => {
    const lines = [...(await skeleton()).inhoud.matchAll(AC_LINE)].map((match) => match[0]);
    expect(lines.length).toBeGreaterThan(0);
    const field = TEST_FIELD_EN.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const marker = NEW_MARKER_EN.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    for (const line of lines) expect(line).toMatch(new RegExp(` ${field} \`[^\`\\n]+\` ${marker}$`));
    for (const line of lines) expect(geldigeToets(line), line).toBe(true);
  });

  test('english-conversion-strings/AC-32: spec-koppen and ac-toets read it as a complete spec', async () => {
    const { pad, inhoud } = await skeleton();
    expect(koppen({ file: pad, text: inhoud, oud: null })).toEqual([]);
    const check = unsafeCast<
      (spec: { file: string; nu: string; toen: null }, withdrawn: ReadonlySet<string>) => { key: string }[]
    >(specViolations, 'JS module without types');
    expect(check({ file: pad, nu: inhoud, toen: null }, new Set())).toEqual([]);
  });

  test('english-conversion-strings/AC-32: check-docs reports nothing for the generated spec', async () => {
    expect(await docsFindings((await skeleton()).inhoud)).toEqual([]);
  });
});

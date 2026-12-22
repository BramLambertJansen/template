// Shared helper for the part tests of phase 6 of the English conversion (spec english-conversion-strings, Check rule 7;
// lessons #1220, #1259, #1298). One place for the standard part checks over a fixture
// `test/scripts/fixtures/english-conversion/strings/<part>.json` with `part`, `area` (a path prefix or a list of them;
// `.` is the repository root and leaves the choice to the part's `inArea` filter),
// `base` (the merge-base SHA), `files`, `acIds` (each id stored split as `{ ns, ac, suffix? }`, the suffix one letter as
// in `AC-10a`), `kept` (`{ file, text, class,
// owner? }`), `deferred` (`{ file, reason, ac: { ns, ac } }`) and `removed` (`{ file, reason }`, a file deleted after the
// base: covered at the base, required absent at the head; spec schaduwmodus-weg) and `droppedAcIds` (`{ file, ac, reason }`,
// an id a listed file named at the base and no longer names: it counts with `acIds` against the base, must be gone at
// the head and carries a reason; spec schaduwmodus-weg). `partFindings` returns one list per check:
//   a. unkept    a Dutch unit of the configured kinds outside the kept list, in a listed file at the head
//   b. stale     a kept entry of class parsed-dutch, dutch-on-purpose or quote whose text is no longer a unit of its
//                file, or an entry with a class outside the set; a gone ui-text or other-track entry is released (D10)
//   c. lost      a namespaced AC id a listed file named at the base, no longer named as a whole word (a bare `AC-n`
//                is not pinned)
//   d. coverage  at the base (`git ls-tree` of the area, each file read with `git show <base>:<file>`): every file with a
//                Dutch unit or a recall hit is listed or deferred, and every listed file has one
//   e. recall    a unit at the head holding a word of the kit's .kit/parser-dutch-words.json that `isDutch` misses
//   f. deferred  an entry without a reason, or whose AC id has no unticked plan line in docs/english-conversion.md
//   g. a base commit missing from the clone (a shallow clone) throws, naming `git fetch --unshallow`; never a skip.
// `registerStringsPart` registers the standard suite of a part; every test name carries the part's AC id as a literal
// passed by the part file, so the AC coverage (rails/hooks/lib/ac-dekking.mjs) finds it there.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { AC_ID, heelWoord } from '../../../rails/hooks/lib/ac-dekking.mjs';
import { extractUnits } from '../../../scripts/kit/check-language.mjs';
import { isDutch, readParserKeywords } from '../../../scripts/kit/language-detector.mjs';
import { inTemplate } from '../../../scripts/kit/template-release.mjs';
import { unsafeCast } from '../../../src/core/shared/unsafe-cast.ts';

export const ROOT = path.resolve(import.meta.dirname, '../../..');
export const STRINGS_FIXTURES = path.join(ROOT, 'test/scripts/fixtures/english-conversion/strings');
/** The closed set of kept classes (D10). */
export const STRING_CLASSES: readonly string[] = [
  'ui-text',
  'other-track',
  'parsed-dutch',
  'dutch-on-purpose',
  'quote',
];
/** Kept classes whose entry must still be present; the others are released when their owner moves the text. */
const MUST_STAY: readonly string[] = ['parsed-dutch', 'dutch-on-purpose', 'quote'];
const PLAN = 'docs/english-conversion.md';

export type UnitKind = 'string' | 'testName' | 'comment';
export interface PartConfig {
  kinds: readonly UnitKind[];
  classes: readonly string[];
  /** A further filter on the files of the area (a boundary, an excluded subdirectory). */
  inArea?: ((file: string) => boolean) | undefined;
}
export interface PartFindings {
  unkept: string[];
  stale: string[];
  lost: string[];
  coverage: string[];
  recall: string[];
  deferred: string[];
}
interface Unit {
  kind: string;
  text: string;
  line: number;
}
interface AcRef {
  ns: string;
  ac: number;
  /** The letter after the number (`AC-10a`), as AC_NR of rails/hooks/lib/ac-id.mjs allows it. */
  suffix?: string;
}
interface Kept {
  file: string;
  text: string;
  class: string;
}
interface Deferred {
  file: string;
  reason: string;
  ac: AcRef | null;
}
interface Removed {
  file: string;
  reason: string;
}
interface DroppedAc {
  file: string;
  ac: AcRef | null;
  reason: string;
}
interface Fixture {
  part: string;
  area: string[];
  base: string;
  files: string[];
  acIds: Record<string, AcRef[]>;
  kept: Kept[];
  deferred: Deferred[];
  removed: Removed[];
  droppedAcIds: DroppedAc[];
}

const unitsOf = unsafeCast<(file: string, text: string) => Unit[]>(extractUnits, 'JS module without types');
const dutch = unsafeCast<(text: string, keywords: readonly string[]) => boolean>(isDutch, 'JS module without types');
const keywordsOf = unsafeCast<(root: string) => string[]>(readParserKeywords, 'JS module without types');
const wholeWord = unsafeCast<(name: string) => RegExp>(heelWoord, 'JS module without types');
const AC_PATTERN = unsafeCast<RegExp>(AC_ID, 'JS module without types');
export const templateCheck = unsafeCast<(root: string) => boolean>(inTemplate, 'JS module without types');

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
const records = (value: unknown): Record<string, unknown>[] => (Array.isArray(value) ? value.filter(isRecord) : []);
const SUFFIX = /^[a-z]$/;
function acRef(value: unknown): AcRef | null {
  if (!isRecord(value) || typeof value.ns !== 'string' || typeof value.ac !== 'number') return null;
  if (value.suffix === undefined) return { ns: value.ns, ac: value.ac };
  // A malformed suffix makes the ref unreadable rather than silently pinning the bare number.
  return typeof value.suffix === 'string' && SUFFIX.test(value.suffix)
    ? { ns: value.ns, ac: value.ac, suffix: value.suffix }
    : null;
}
const joinAc = (id: AcRef): string => `${id.ns}/AC-${String(id.ac)}${id.suffix ?? ''}`;
const text = (value: unknown): string => (typeof value === 'string' ? value : '');

/** The fixture fields as the checks read them; a missing or malformed field reads as empty. */
export function parseFixture(raw: unknown): Fixture {
  const fixture = isRecord(raw) ? raw : {};
  const acIds = isRecord(fixture.acIds) ? fixture.acIds : {};
  return {
    part: text(fixture.part),
    area: typeof fixture.area === 'string' ? [fixture.area] : strings(fixture.area),
    base: text(fixture.base),
    files: strings(fixture.files),
    acIds: Object.fromEntries(
      Object.entries(acIds).map(([file, ids]) => [
        file,
        (Array.isArray(ids) ? ids : []).flatMap((id) => acRef(id) ?? []),
      ]),
    ),
    kept: records(fixture.kept).map((entry) => ({
      file: text(entry.file),
      text: text(entry.text),
      class: text(entry.class),
    })),
    deferred: records(fixture.deferred).map((entry) => ({
      file: text(entry.file),
      reason: text(entry.reason),
      ac: acRef(entry.ac),
    })),
    removed: records(fixture.removed).map((entry) => ({ file: text(entry.file), reason: text(entry.reason) })),
    droppedAcIds: records(fixture.droppedAcIds).map((entry) => ({
      file: text(entry.file),
      ac: acRef(entry.ac),
      reason: text(entry.reason),
    })),
  };
}

/** The Dutch words of the kit (not of the repo judged), lower case. */
const RECALL_WORDS: ReadonlySet<string> = new Set(
  strings(
    Reflect.get(Object(JSON.parse(readFileSync(path.join(ROOT, '.kit/parser-dutch-words.json'), 'utf8'))), 'words'),
  ),
);

/** The words of a text, camelCase split, lower case (as scripts/kit/parser-keywords.mjs reads them). */
const wordsOf = (value: string): string[] =>
  (
    value
      .replaceAll(/\\[a-zA-Z]/g, ' ')
      .replaceAll(/(\p{Ll})(\p{Lu})/gu, '$1 $2')
      .match(/\p{L}{2,}/gu) ?? []
  ).map((word) => word.toLowerCase());

export function run(root: string, args: readonly string[]): { status: number | null; stdout: string } {
  const result = spawnSync('git', ['-C', root, ...args], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  return { status: result.status, stdout: result.stdout };
}

interface Judge {
  keywords: readonly string[];
  config: PartConfig;
  kept: (file: string, value: string) => boolean;
}

/** The units of the configured kinds of a file text. */
const partUnits = (judge: Judge, file: string, value: string): Unit[] =>
  unitsOf(file, value).filter((unit) => judge.config.kinds.some((kind) => kind === unit.kind));
const isRecall = (judge: Judge, value: string): boolean =>
  !dutch(value, judge.keywords) && wordsOf(value).some((word) => RECALL_WORDS.has(word));
const hasDutch = (judge: Judge, file: string, value: string): boolean =>
  partUnits(judge, file, value).some((unit) => dutch(unit.text, judge.keywords) || isRecall(judge, unit.text));

/** Checks a, c and e for one listed file at the head. */
function headFindings(
  root: string,
  judge: Judge,
  { file, ids }: { file: string; ids: readonly AcRef[] },
): PartFindings {
  const findings: PartFindings = { unkept: [], stale: [], lost: [], coverage: [], recall: [], deferred: [] };
  const full = path.join(root, file);
  if (!existsSync(full)) {
    findings.unkept.push(`${file}: listed but missing; remove it from the fixture with the reason (D5)`);
    return findings;
  }
  const value = readFileSync(full, 'utf8');
  for (const unit of partUnits(judge, file, value)) {
    if (judge.kept(file, unit.text)) continue;
    const label = `${file}:${String(unit.line)}: ${unit.text}`;
    if (dutch(unit.text, judge.keywords)) findings.unkept.push(label);
    else if (isRecall(judge, unit.text)) findings.recall.push(label);
  }
  findings.lost.push(
    ...ids
      .map(joinAc)
      .filter((id) => !wholeWord(id).test(value))
      .map((id) => `${file}: ${id} lost`),
  );
  return findings;
}

/** Check b: kept entries that must stay but are gone, and entries with a class outside the set. */
function staleFindings(root: string, judge: Judge, kept: readonly Kept[]): string[] {
  // Each file is parsed once: the unit texts are cached per file.
  const texts = new Map<string, Set<string>>();
  const unitTexts = (file: string): Set<string> => {
    const cached = texts.get(file);
    if (cached !== undefined) return cached;
    const full = path.join(root, file);
    const units = existsSync(full) ? partUnits(judge, file, readFileSync(full, 'utf8')) : [];
    const set = new Set(units.map((unit) => unit.text));
    texts.set(file, set);
    return set;
  };
  return kept.flatMap((entry) => {
    if (!judge.config.classes.includes(entry.class)) return [`${entry.file}: class ${entry.class} outside the set`];
    if (!MUST_STAY.includes(entry.class)) return [];
    return unitTexts(entry.file).has(entry.text)
      ? []
      : [`${entry.file}: kept ${entry.class} entry gone: ${entry.text}`];
  });
}

/** Check d: the files of the area at the base with a Dutch unit or a recall hit, against the listed and deferred files. */
function coverageFindings(root: string, judge: Judge, fixture: Fixture): string[] {
  // `.` is the repository root: it matches every path, and the part's `inArea` filter decides (part V, root files).
  const prefixes = fixture.area.map((prefix) => (prefix === '.' ? '' : prefix.replace(/\/?$/, '/')));
  const inArea = (file: string): boolean =>
    prefixes.some((prefix) => file.startsWith(prefix)) && (judge.config.inArea?.(file) ?? true);
  const tree = run(root, ['ls-tree', '-r', '--name-only', '-z', fixture.base]).stdout.split('\u0000');
  const counted = new Set(
    tree
      .filter((file) => file !== '' && inArea(file))
      .filter((file) => {
        const blob = run(root, ['show', `${fixture.base}:${file}`]);
        return blob.status === 0 && hasDutch(judge, file, blob.stdout);
      }),
  );
  const covered = new Set([
    ...fixture.files,
    ...fixture.deferred.map((entry) => entry.file),
    ...fixture.removed.map((entry) => entry.file),
  ]);
  return [
    ...[...counted]
      .filter((file) => !covered.has(file))
      .map((file) => `${file}: Dutch at the base but neither listed, deferred nor removed`),
    ...fixture.files
      .filter((file) => !counted.has(file))
      .map((file) => `${file}: listed but without a Dutch unit or recall hit at the base`),
    ...removedFindings(root, fixture.removed, counted),
  ];
}

/**
 * A removed entry (spec schaduwmodus-weg): a file deleted after the base. It must have had a Dutch unit or recall hit at
 * the base, must be gone at the head and must carry a reason; nothing is skipped silently.
 */
function removedFindings(root: string, removed: readonly Removed[], counted: ReadonlySet<string>): string[] {
  return removed.flatMap((entry) => {
    if (entry.reason.trim() === '') return [`${entry.file}: removed without a reason`];
    if (existsSync(path.join(root, entry.file))) return [`${entry.file}: marked removed but still present at the head`];
    return counted.has(entry.file) ? [] : [`${entry.file}: removed but without a Dutch unit or recall hit at the base`];
  });
}

/**
 * A dropped AC id (spec schaduwmodus-weg): it belongs to a listed file, is not also in `acIds`, carries a reason and is
 * no longer named at the head (a dropped id that is still named belongs in `acIds`).
 */
function droppedFindings(root: string, fixture: Fixture): string[] {
  return fixture.droppedAcIds.flatMap((entry) => {
    if (entry.ac === null) return [`${entry.file}: dropped entry without a readable AC id`];
    const id = joinAc(entry.ac);
    if (entry.reason.trim() === '') return [`${entry.file}: ${id} dropped without a reason`];
    if (!fixture.files.includes(entry.file)) return [`${entry.file}: ${id} dropped for a file that is not listed`];
    if ((fixture.acIds[entry.file] ?? []).some((kept) => joinAc(kept) === id))
      return [`${entry.file}: ${id} both in acIds and dropped`];
    const full = path.join(root, entry.file);
    const value = existsSync(full) ? readFileSync(full, 'utf8') : '';
    return wholeWord(id).test(value) ? [`${entry.file}: ${id} marked dropped but still named at the head`] : [];
  });
}

/** Check f: each deferred entry has a reason and an unticked checkbox plan line naming its AC id. */
function deferredFindings(root: string, deferred: readonly Deferred[]): string[] {
  const plan = existsSync(path.join(root, PLAN)) ? readFileSync(path.join(root, PLAN), 'utf8').split('\n') : [];
  return deferred.flatMap((entry) => {
    if (entry.reason.trim() === '') return [`${entry.file}: deferred without a reason`];
    if (entry.ac === null) return [`${entry.file}: deferred without an AC id`];
    const id = joinAc(entry.ac);
    // Only a checkbox line schedules work: a mention of the id in prose or a heading is no plan line.
    const line = plan.find((candidate) => /^\s*[-*]\s+\[[ xX]\]/.test(candidate) && wholeWord(id).test(candidate));
    if (line === undefined) return [`${entry.file}: deferred, but ${PLAN} has no plan line for ${id}`];
    return /^\s*[-*]\s+\[[xX]\]/.test(line) ? [`${entry.file}: deferred, but the plan line of ${id} is ticked`] : [];
  });
}

/**
 * The findings of a part fixture over the working tree and the base of `root` (rule 7, checks a to f). Throws when the
 * base commit is missing (check g).
 */
export function partFindings(root: string, raw: unknown, config: PartConfig): PartFindings {
  const fixture = parseFixture(raw);
  if (run(root, ['cat-file', '-e', `${fixture.base}^{commit}`]).status !== 0)
    throw new Error(
      `part ${fixture.part}: base ${fixture.base} is not in this clone; run git fetch --unshallow (spec english-conversion-strings, Check rule 7g)`,
    );
  const keptKeys = new Set(fixture.kept.map((entry) => `${entry.file}\u0000${entry.text}`));
  const judge: Judge = {
    keywords: keywordsOf(root),
    config,
    kept: (file, value) => keptKeys.has(`${file}\u0000${value}`),
  };
  const findings: PartFindings = { unkept: [], stale: [], lost: [], coverage: [], recall: [], deferred: [] };
  for (const file of fixture.files) {
    const head = headFindings(root, judge, { file, ids: fixture.acIds[file] ?? [] });
    findings.unkept.push(...head.unkept);
    findings.lost.push(...head.lost);
    findings.recall.push(...head.recall);
  }
  findings.lost.push(...droppedFindings(root, fixture));
  findings.stale.push(...staleFindings(root, judge, fixture.kept));
  findings.coverage.push(...coverageFindings(root, judge, fixture));
  findings.deferred.push(...deferredFindings(root, fixture.deferred));
  return findings;
}

/**
 * The namespaced AC ids a text names (`<ns>/AC-n`), in the form the AC coverage reads them. A part fixture stores the
 * ids of each file split as `{ ns, ac }`, so a bare `AC-n` cannot be stored; only namespaced ids are pinned, as in
 * phase 5 (spec english-conversion-strings, D5).
 */
export const namedAcIds = (value: string): Set<string> =>
  new Set([...value.matchAll(AC_PATTERN)].filter((match) => match[1] !== undefined).map((match) => match[0]));

/** The whole AC id of a part, written as a literal in the part file so the AC coverage finds it there. */
export type StringsPartAc = `english-conversion-strings/AC-${number}`;

export interface StringsPartOptions {
  /** The part letter, lower case: the fixture is `strings/<letter>.json`. */
  letter: string;
  ac: StringsPartAc;
  /** The kinds the part translates (D5: `string` and `testName`; part X also `comment`). */
  kinds: readonly UnitKind[];
  inArea?: ((file: string) => boolean) | undefined;
  /** Hold the checks only in the template: outside it they read nothing and report nothing (no skipped test). */
  templateGate: boolean;
}

/** Register the standard suite of a part: the fixture shape and one test per check of rule 7. */
export function registerStringsPart(options: StringsPartOptions): void {
  const raw: unknown = JSON.parse(readFileSync(path.join(STRINGS_FIXTURES, `${options.letter}.json`), 'utf8'));
  const fixture = parseFixture(raw);
  const { ac } = options;
  const active = (): boolean => !options.templateGate || templateCheck(ROOT);
  let cached: PartFindings | null = null;
  const findings = (): PartFindings =>
    (cached ??= partFindings(ROOT, raw, { kinds: options.kinds, classes: STRING_CLASSES, inArea: options.inArea }));
  describe(`${ac}: part ${options.letter.toUpperCase()} against its fixture`, () => {
    test(`${ac}: the fixture has its part, area, base, sorted files and lists`, () => {
      expect(fixture.part).toBe(options.letter);
      expect(fixture.area.length).toBeGreaterThan(0);
      expect(fixture.base).toMatch(/^[0-9a-f]{40}$/);
      expect([...fixture.files].sort((a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b)))).toEqual(fixture.files);
      expect(Object.keys(fixture.acIds).filter((file) => !fixture.files.includes(file))).toEqual([]);
      expect(fixture.removed.filter((entry) => fixture.files.includes(entry.file))).toEqual([]);
    });
    test(`${ac}: the AC ids of each listed file are the ids it named at the base`, () => {
      for (const file of active() ? fixture.files : []) {
        const blob = run(ROOT, ['show', `${fixture.base}:${file}`]);
        const dropped = fixture.droppedAcIds.filter((entry) => entry.file === file).flatMap((entry) => entry.ac ?? []);
        const stored = [...(fixture.acIds[file] ?? []), ...dropped].map(joinAc).sort();
        expect(stored, `${file}: acIds of the fixture against the base`).toEqual([...namedAcIds(blob.stdout)].sort());
      }
    });
    // The first of these reads every file of the part at the base and at the head: 8 s alone for parts P and T, above the
    // default 15 s in a full gate:fast run on a slow machine.
    for (const check of ['unkept', 'stale', 'lost', 'coverage', 'recall', 'deferred'] as const)
      test(`${ac}: no ${check} finding`, () => {
        expect(active() ? findings()[check] : []).toEqual([]);
      }, 60_000);
  });
}

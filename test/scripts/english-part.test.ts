// Tests for part A of docs/template/specs/english-conversion-strings.md, check rule 7 (AC-7): the shared part helper
// test/scripts/helpers/english-part.ts. `partFindings(root, fixture, config)` judges a temporary template repo with a
// base commit and a head working tree and returns its findings per check (a unkept, b stale, c lost, d coverage,
// e recall, f deferred); a missing base commit (g) throws naming `git fetch --unshallow`. The helper is loaded
// dynamically, so a missing module is a failed assertion. AC ids of the temporary repo are joined at run time, so this
// file names no foreign AC id; Dutch samples come from test/scripts/fixtures/english-conversion/ (D14).
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';
import { FIXTURES, GATES_TEMPLATE_MIN, ROOT, cleanup, corpusLines, readJson, tempDir } from './check-language-kit.ts';
import { type Part, type Removed, isRecord, removedProblems } from './helpers/english-comments-part.ts';

type UnitKind = 'string' | 'testName' | 'comment';
interface PartConfig {
  kinds: readonly UnitKind[];
  classes: readonly string[];
  inArea?: (file: string) => boolean;
}
interface PartFindings {
  unkept: string[];
  stale: string[];
  lost: string[];
  coverage: string[];
  recall: string[];
  deferred: string[];
}
interface HelperModule {
  STRING_CLASSES: readonly string[];
  partFindings: (root: string, fixture: unknown, config: PartConfig) => PartFindings;
  namedAcIds: (value: string) => Set<string>;
}
interface AcRef {
  ns: string;
  ac: number;
  suffix?: string;
}
interface KeptEntry {
  file: string;
  text: string;
  class: string;
  owner?: string;
}
interface DeferredEntry {
  file: string;
  reason: string;
  ac: AcRef;
}
interface Fixture {
  part: string;
  area: string | string[];
  base: string;
  files: string[];
  acIds: Record<string, AcRef[]>;
  kept: KeptEntry[];
  deferred: DeferredEntry[];
  // ADDED (spec schaduwmodus-weg, AC-9): files deleted after the base and AC ids dropped after it.
  removed?: { file: string; reason: string }[];
  droppedAcIds?: { file: string; ac: AcRef; reason: string }[];
}

const HELPER = path.join(ROOT, 'test/scripts/helpers/english-part.ts');
const CLASSES = ['ui-text', 'other-track', 'parsed-dutch', 'dutch-on-purpose', 'quote'];
const NS = 'spec-x';
const nl = corpusLines('dutch', 'strings.txt');
const nlString = nl[1] ?? '';
const nlTestName = nl[4] ?? '';
const nlComment = nl[9] ?? '';
const nlOther = nl[12] ?? '';
// Read only when present, so that on a base without the fixture the suite still loads and fails on its assertions
// (leerpunt-bewijs runs this file on the base; spec leerlus-bewijs).
const SAMPLES = path.join(FIXTURES, 'strings-tools/samples.json');
const { recallWord } = existsSync(SAMPLES)
  ? unsafeCast<{ recallWord: string }>(readJson(SAMPLES), 'fixture shape')
  : { recallWord: '' };

afterEach(cleanup);

async function loadHelper(): Promise<HelperModule> {
  expect(
    existsSync(HELPER),
    'test/scripts/helpers/english-part.ts does not exist yet (spec english-conversion-strings)',
  ).toBe(true);
  const mod = unsafeCast<Record<string, unknown>>(await import(HELPER), 'dynamic import');
  expect(typeof mod.partFindings, 'english-part.ts does not export partFindings').toBe('function');
  expect(Array.isArray(mod.STRING_CLASSES), 'english-part.ts does not export STRING_CLASSES').toBe(true);
  return unsafeCast<HelperModule>(mod, 'shape checked above');
}

// --- the temporary repo ------------------------------------------------------------------------------------------------

/** `<ns>/AC-<n>`, joined at run time. */
const joinId = (ns: string, ac: number): string => [ns, `AC-${String(ac)}`].join('/');
const lit = (value: string): string => JSON.stringify(value);
const sourceFile = (message: string, id = joinId(NS, 3)): string =>
  `// Reads the file (${id}).\nexport const message = ${lit(message)};\n`;
const testFile = (name: string): string => `import { test } from 'vitest';\ntest(${lit(name)}, () => {});\n`;
const PLAN = [
  '# Plan',
  '',
  `- [ ] Part B: strings of src (${joinId(NS, 9)})`,
  `- [x] Part A: tools (${joinId(NS, 8)})`,
  '',
].join('\n');

const BASE: Record<string, string> = {
  '.claude/gates.json': GATES_TEMPLATE_MIN,
  '.kit/parser-keywords.json': `${JSON.stringify({ version: 1, entries: [] })}\n`,
  // An empty word list in the temporary repo: the recall check reads the list of the kit, not of the repo it judges.
  '.kit/parser-dutch-words.json': `${JSON.stringify({ version: 1, words: [] })}\n`,
  'docs/english-conversion.md': PLAN,
  'src/a.ts': sourceFile(nlString),
  'src/a.test.ts': testFile(nlTestName),
  'src/plain.ts': "export const plain = 'Plain English text';\n",
};
const CLEAN_HEAD: Record<string, string> = {
  'src/a.ts': sourceFile('The file could not be read'),
  'src/a.test.ts': testFile('gives an error on empty input'),
};

function put(root: string, files: Record<string, string | null>): void {
  for (const [file, content] of Object.entries(files)) {
    const full = path.join(root, file);
    if (content === null) rmSync(full, { force: true });
    else {
      mkdirSync(path.dirname(full), { recursive: true });
      writeFileSync(full, content);
    }
  }
}

function git(root: string, ...args: string[]): { status: number | null; stdout: string } {
  const result = spawnSync('git', ['-C', root, '-c', 'user.name=t', '-c', 'user.email=t@t', ...args], {
    encoding: 'utf8',
  });
  expect(result.status, `git ${args.join(' ')}: ${result.stderr}`).toBe(0);
  return { status: result.status, stdout: result.stdout };
}

interface Repo {
  root: string;
  base: string;
}

/** A template repo whose base commit holds BASE plus `baseExtra`; the working tree is the clean head plus `head`. */
function partRepo(baseExtra: Record<string, string> = {}, head: Record<string, string | null> = {}): Repo {
  const root = tempDir('english-part-');
  put(root, { ...BASE, ...baseExtra });
  git(root, 'init', '-q');
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', 'base');
  const base = git(root, 'rev-parse', 'HEAD').stdout.trim();
  put(root, { ...CLEAN_HEAD, ...head });
  return { root, base };
}

function fixtureFor(base: string, over: Partial<Fixture> = {}): Fixture {
  return {
    part: 'b',
    area: 'src/',
    base,
    files: ['src/a.test.ts', 'src/a.ts'],
    acIds: { 'src/a.ts': [{ ns: NS, ac: 3 }] },
    kept: [],
    deferred: [],
    ...over,
  };
}

interface Judge {
  repo?: Repo;
  fixture?: Partial<Fixture>;
  config?: Partial<PartConfig>;
}

/** The findings of the helper for a repo (default: the clean repo) and a fixture built over its base. */
async function judge({ repo = partRepo(), fixture = {}, config = {} }: Judge = {}): Promise<PartFindings> {
  const { partFindings, STRING_CLASSES } = await loadHelper();
  const full: PartConfig = { kinds: ['string', 'testName'], classes: STRING_CLASSES, ...config };
  return partFindings(repo.root, fixtureFor(repo.base, fixture), full);
}

const names = (findings: readonly string[], file: string): boolean => findings.some((item) => item.includes(file));
const EMPTY: PartFindings = { unkept: [], stale: [], lost: [], coverage: [], recall: [], deferred: [] };

// --- the tests ---------------------------------------------------------------------------------------------------------

describe('english-conversion-strings/AC-7: the helper and its samples', () => {
  test('english-conversion-strings/AC-7: the samples are Dutch and the recall word is in the kit list but missed by isDutch (precondition)', async () => {
    const detector = unsafeCast<{ isDutch: (text: string, keywords: readonly string[]) => boolean }>(
      await import(path.join(ROOT, 'scripts/kit/language-detector.mjs')),
      'JS module without types',
    );
    for (const sample of [nlString, nlTestName, nlComment, nlOther])
      expect(detector.isDutch(sample, []), sample).toBe(true);
    expect(detector.isDutch(recallWord, [])).toBe(false);
    const words = unsafeCast<{ words: string[] }>(
      readJson(path.join(ROOT, '.kit/parser-dutch-words.json')),
      'kit word list shape',
    );
    expect(words.words).toContain(recallWord);
  });

  test('english-conversion-strings/AC-7: STRING_CLASSES is the closed class set of D10', async () => {
    const { STRING_CLASSES } = await loadHelper();
    expect([...STRING_CLASSES].sort()).toEqual([...CLASSES].sort());
  });

  test('english-conversion-strings/AC-7: a clean fixture over a translated head has no finding', async () => {
    expect(await judge()).toEqual(EMPTY);
  });
});

describe('english-conversion-strings/AC-7: (a) Dutch units outside the kept list', () => {
  test('english-conversion-strings/AC-7: a Dutch string unit outside the kept list is red', async () => {
    const findings = await judge({ repo: partRepo({}, { 'src/a.ts': sourceFile(nlString) }) });
    expect(names(findings.unkept, 'src/a.ts'), JSON.stringify(findings)).toBe(true);
  });

  test('english-conversion-strings/AC-7: a Dutch testName unit outside the kept list is red', async () => {
    const findings = await judge({ repo: partRepo({}, { 'src/a.test.ts': testFile(nlTestName) }) });
    expect(names(findings.unkept, 'src/a.test.ts'), JSON.stringify(findings)).toBe(true);
  });

  test('english-conversion-strings/AC-7: a Dutch string kept as ui-text in its own file is green', async () => {
    const repo = partRepo({}, { 'src/a.ts': sourceFile(nlString) });
    const findings = await judge({ repo, fixture: { kept: [{ file: 'src/a.ts', text: nlString, class: 'ui-text' }] } });
    expect(findings).toEqual(EMPTY);
  });

  test('english-conversion-strings/AC-7: a kept entry matches on file and text, so the same text kept for another file is red', async () => {
    const repo = partRepo({}, { 'src/a.ts': sourceFile(nlString) });
    const kept = [{ file: 'src/a.test.ts', text: nlString, class: 'ui-text' }];
    const findings = await judge({ repo, fixture: { kept } });
    expect(names(findings.unkept, 'src/a.ts'), JSON.stringify(findings)).toBe(true);
  });

  test('english-conversion-strings/AC-7: a Dutch comment counts only when the part configures the comment kind', async () => {
    const head = { 'src/a.ts': `// ${nlComment}\n${sourceFile('The file could not be read')}` };
    const strings = await judge({ repo: partRepo({}, head) });
    expect(strings.unkept).toEqual([]);
    const comments = await judge({ repo: partRepo({}, head), config: { kinds: ['comment'] } });
    expect(names(comments.unkept, 'src/a.ts'), JSON.stringify(comments)).toBe(true);
  });
});

describe('english-conversion-strings/AC-7: (b) kept entries that must stay', () => {
  test.each(['parsed-dutch', 'dutch-on-purpose', 'quote'])(
    'english-conversion-strings/AC-7: a missing %s entry is stale',
    async (kind) => {
      const findings = await judge({ fixture: { kept: [{ file: 'src/a.ts', text: nlOther, class: kind }] } });
      expect(names(findings.stale, 'src/a.ts'), JSON.stringify(findings)).toBe(true);
    },
  );

  test.each([
    { file: 'src/a.ts', text: nlOther, class: 'ui-text' },
    { file: 'src/a.ts', text: nlOther, class: 'other-track', owner: 'phase-7' },
  ])('english-conversion-strings/AC-7: a gone $class entry is released, not stale', async (entry) => {
    expect(await judge({ fixture: { kept: [entry] } })).toEqual(EMPTY);
  });
});

describe('english-conversion-strings/AC-7: (c) AC ids of the base', () => {
  test('english-conversion-strings/AC-7: an AC id the file no longer names is lost', async () => {
    const repo = partRepo({}, { 'src/a.ts': "export const message = 'The file could not be read';\n" });
    const findings = await judge({ repo });
    expect(names(findings.lost, 'src/a.ts'), JSON.stringify(findings)).toBe(true);
  });

  test('english-conversion-strings/AC-7: an AC id is matched as a whole word, so a longer id does not keep it', async () => {
    const repo = partRepo({}, { 'src/a.ts': sourceFile('The file could not be read', joinId(NS, 31)) });
    const findings = await judge({ repo });
    expect(names(findings.lost, 'src/a.ts'), JSON.stringify(findings)).toBe(true);
  });

  test('english-conversion-strings/AC-7: namedAcIds pins a namespaced AC id but not a bare one, which a fixture cannot store', async () => {
    const { namedAcIds } = await loadHelper();
    expect(typeof namedAcIds, 'english-part.ts does not export namedAcIds').toBe('function');
    const bare = `AC-${String(4)}`;
    const text = `// Reads the file (${joinId(NS, 3)}, ${bare}).\n`;
    expect([...namedAcIds(text)]).toEqual([joinId(NS, 3)]);
  });

  test('english-conversion-strings/AC-7: a suffixed AC id stored as { ns, ac, suffix } is pinned: lost when gone, green when present', async () => {
    const suffixed = `${joinId(NS, 3)}a`;
    const acIds = { 'src/a.ts': [{ ns: NS, ac: 3, suffix: 'a' }] };
    const present = partRepo({}, { 'src/a.ts': sourceFile('The file could not be read', suffixed) });
    expect(await judge({ repo: present, fixture: { acIds } })).toEqual(EMPTY);
    // Only the bare number remains: the suffixed id is gone and must be reported, not kept alive by `AC-3`.
    const gone = partRepo({}, { 'src/a.ts': sourceFile('The file could not be read', joinId(NS, 3)) });
    const findings = await judge({ repo: gone, fixture: { acIds } });
    expect(findings.lost, JSON.stringify(findings)).toEqual([`src/a.ts: ${suffixed} lost`]);
  });
});

describe('english-conversion-strings/AC-7: (d) coverage of the area at the base', () => {
  const unlisted = { 'src/c.ts': sourceFile(nlOther) };

  test('english-conversion-strings/AC-7: a file of the area with a Dutch unit at the base that is neither listed nor deferred is red', async () => {
    const findings = await judge({ repo: partRepo(unlisted) });
    expect(names(findings.coverage, 'src/c.ts'), JSON.stringify(findings)).toBe(true);
  });

  test('english-conversion-strings/AC-7: a file of the area with only a recall hit at the base that is not listed is red', async () => {
    const findings = await judge({ repo: partRepo({ 'src/r.ts': `export const label = ${lit(recallWord)};\n` }) });
    expect(names(findings.coverage, 'src/r.ts'), JSON.stringify(findings)).toBe(true);
  });

  test('english-conversion-strings/AC-7: a listed file without a Dutch unit or recall hit at the base is red', async () => {
    const findings = await judge({ fixture: { files: ['src/a.test.ts', 'src/a.ts', 'src/plain.ts'] } });
    expect(names(findings.coverage, 'src/plain.ts'), JSON.stringify(findings)).toBe(true);
  });

  test('english-conversion-strings/AC-7: area takes a list of prefixes', async () => {
    const repo = partRepo({ 'lib/c.ts': sourceFile(nlOther) });
    const findings = await judge({ repo, fixture: { area: ['src/', 'lib/'] } });
    expect(names(findings.coverage, 'lib/c.ts'), JSON.stringify(findings)).toBe(true);
  });

  test('english-conversion-strings/AC-7: a Dutch file outside the area or outside inArea is not counted', async () => {
    const repo = partRepo({ ...unlisted, 'lib/c.ts': sourceFile(nlOther) });
    const findings = await judge({ repo, config: { inArea: (file) => file !== 'src/c.ts' } });
    expect(findings.coverage).toEqual([]);
  });

  test('english-conversion-strings/AC-7: an area `.` is the repository root, so a Dutch root file counts and inArea decides the rest', async () => {
    const repo = partRepo({ ...unlisted, 'root.ts': sourceFile(nlOther) });
    const inArea = (file: string): boolean => !file.includes('/');
    const findings = await judge({ repo, fixture: { area: ['.'], files: [], acIds: {} }, config: { inArea } });
    expect(
      findings.coverage.map((line) => line.split(':')[0]),
      JSON.stringify(findings),
    ).toEqual(['root.ts']);
  });

  test('english-conversion-strings/AC-7: a deferred file with a reason and an unticked plan line is covered', async () => {
    const deferred = [{ file: 'src/c.ts', reason: 'cannot be read in this environment', ac: { ns: NS, ac: 9 } }];
    expect(await judge({ repo: partRepo(unlisted), fixture: { deferred } })).toEqual(EMPTY);
  });
});

describe('english-conversion-strings/AC-7: (e) recall at the head', () => {
  const head = { 'src/a.ts': sourceFile(recallWord) };

  test('english-conversion-strings/AC-7: a unit of a listed file with a word of the kit list that isDutch misses is red', async () => {
    const findings = await judge({ repo: partRepo({}, head) });
    expect(names(findings.recall, 'src/a.ts'), JSON.stringify(findings)).toBe(true);
  });

  test('english-conversion-strings/AC-7: a recall hit on the kept list is green', async () => {
    const kept = [{ file: 'src/a.ts', text: recallWord, class: 'other-track', owner: 'phase-7' }];
    expect(await judge({ repo: partRepo({}, head), fixture: { kept } })).toEqual(EMPTY);
  });
});

describe('english-conversion-strings/AC-7: (f) deferred entries', () => {
  const repo = (): Repo => partRepo({ 'src/c.ts': sourceFile(nlOther) });
  const entry = (reason: string, ac: number): DeferredEntry[] => [{ file: 'src/c.ts', reason, ac: { ns: NS, ac } }];

  test('english-conversion-strings/AC-7: a deferred entry without a reason is red', async () => {
    const findings = await judge({ repo: repo(), fixture: { deferred: entry('', 9) } });
    expect(names(findings.deferred, 'src/c.ts'), JSON.stringify(findings)).toBe(true);
  });

  test('english-conversion-strings/AC-7: a deferred entry whose plan line is ticked is red', async () => {
    const findings = await judge({ repo: repo(), fixture: { deferred: entry('cannot be read here', 8) } });
    expect(names(findings.deferred, 'src/c.ts'), JSON.stringify(findings)).toBe(true);
  });

  const withPlan = (plan: string): Repo => {
    const made = repo();
    put(made.root, { 'docs/english-conversion.md': plan });
    return made;
  };

  test('english-conversion-strings/AC-7: a deferred entry whose AC id is only mentioned in prose is red', async () => {
    const plan = `# Plan\n\nA reference to ${joinId(NS, 9)}, with no scheduled checkbox.\n`;
    const findings = await judge({ repo: withPlan(plan), fixture: { deferred: entry('cannot be read here', 9) } });
    expect(names(findings.deferred, 'src/c.ts'), JSON.stringify(findings)).toBe(true);
  });

  test('english-conversion-strings/AC-7: a prose mention before an unticked plan line does not hide that line', async () => {
    const plan = `# Plan\n\nSee ${joinId(NS, 9)} below.\n\n- [ ] Part B: strings of src (${joinId(NS, 9)})\n`;
    const findings = await judge({ repo: withPlan(plan), fixture: { deferred: entry('cannot be read here', 9) } });
    expect(findings.deferred, JSON.stringify(findings)).toEqual([]);
  });

  test('english-conversion-strings/AC-7: a prose mention before a ticked plan line is still red', async () => {
    const plan = `# Plan\n\nSee ${joinId(NS, 9)} below.\n\n- [x] Part B: strings of src (${joinId(NS, 9)})\n`;
    const findings = await judge({ repo: withPlan(plan), fixture: { deferred: entry('cannot be read here', 9) } });
    expect(names(findings.deferred, 'src/c.ts'), JSON.stringify(findings)).toBe(true);
  });

  test('english-conversion-strings/AC-7: a deferred entry whose AC id has no plan line is red', async () => {
    const findings = await judge({ repo: repo(), fixture: { deferred: entry('cannot be read here', 7) } });
    expect(names(findings.deferred, 'src/c.ts'), JSON.stringify(findings)).toBe(true);
  });
});

describe('schaduwmodus-weg/AC-9: removed files and dropped AC ids', () => {
  const dutchAtBase = { 'src/c.ts': sourceFile(nlOther) };
  const removed = (reason: string): { file: string; reason: string }[] => [{ file: 'src/c.ts', reason }];

  test('schaduwmodus-weg/AC-9: a file Dutch at the base, gone at the head and removed with a reason is covered', async () => {
    const repo = partRepo(dutchAtBase, { 'src/c.ts': null });
    expect(await judge({ repo, fixture: { removed: removed('deleted with its feature') } })).toEqual(EMPTY);
  });

  test('schaduwmodus-weg/AC-9: a removed file that is still at the head is red', async () => {
    const findings = await judge({ repo: partRepo(dutchAtBase), fixture: { removed: removed('deleted') } });
    expect(names(findings.coverage, 'src/c.ts'), JSON.stringify(findings)).toBe(true);
  });

  test('schaduwmodus-weg/AC-9: a removed entry without a reason is red', async () => {
    const repo = partRepo(dutchAtBase, { 'src/c.ts': null });
    const findings = await judge({ repo, fixture: { removed: removed(' ') } });
    expect(names(findings.coverage, 'src/c.ts'), JSON.stringify(findings)).toBe(true);
  });

  test('schaduwmodus-weg/AC-9: a removed file without a Dutch unit or recall hit at the base is red', async () => {
    const repo = partRepo({}, { 'src/plain.ts': null });
    const findings = await judge({ repo, fixture: { removed: [{ file: 'src/plain.ts', reason: 'deleted' }] } });
    expect(names(findings.coverage, 'src/plain.ts'), JSON.stringify(findings)).toBe(true);
  });

  const withoutId = (): Repo => partRepo({}, { 'src/a.ts': "export const message = 'The file could not be read';\n" });
  const dropped = (reason: string): { file: string; ac: AcRef; reason: string }[] => [
    { file: 'src/a.ts', ac: { ns: NS, ac: 3 }, reason },
  ];

  test('schaduwmodus-weg/AC-9: an AC id gone at the head and dropped with a reason is not lost', async () => {
    const fixture = { acIds: {}, droppedAcIds: dropped('the code that named it is removed') };
    expect(await judge({ repo: withoutId(), fixture })).toEqual(EMPTY);
  });

  test('schaduwmodus-weg/AC-9: a dropped AC id that the file still names is red', async () => {
    const findings = await judge({ fixture: { acIds: {}, droppedAcIds: dropped('removed') } });
    expect(names(findings.lost, 'src/a.ts'), JSON.stringify(findings)).toBe(true);
  });

  test('schaduwmodus-weg/AC-9: a dropped AC id without a reason, or also kept in acIds, is red', async () => {
    const noReason = await judge({ repo: withoutId(), fixture: { acIds: {}, droppedAcIds: dropped('') } });
    expect(names(noReason.lost, 'src/a.ts'), JSON.stringify(noReason)).toBe(true);
    const both = await judge({ repo: withoutId(), fixture: { droppedAcIds: dropped('removed') } });
    expect(
      both.lost.filter((line) => line.includes('both')),
      JSON.stringify(both),
    ).toHaveLength(1);
  });
});

describe('schaduwmodus-weg/AC-9: the comment part helper checks removed the same way', () => {
  // The comment helper reads the base with `git show` in this repo, so the cases use the real base of comment part J,
  // where scripts/kit/schaduw.mjs held Dutch comments, and an empty directory as the head where every file is gone.
  const jFixture = readJson(path.join(FIXTURES, 'comments/j.json'));
  const jBase = isRecord(jFixture) && typeof jFixture.base === 'string' ? jFixture.base : '';
  const part = (removed: Removed[], files: string[] = []): Part => ({
    letter: 'x',
    fixture: { base: jBase },
    files,
    kept: [],
    acIds: {},
    removed,
  });
  const gone = (): string => tempDir('removed-comments-');
  const SHADOW = 'scripts/kit/schaduw.mjs';

  test('schaduwmodus-weg/AC-9: a file with a Dutch comment at the base, gone and removed with a reason holds', () => {
    expect(removedProblems(gone(), part([{ file: SHADOW, reason: 'deleted with shadow mode' }]))).toEqual([]);
  });

  test('schaduwmodus-weg/AC-9: a removed comment file without a reason, listed or still at the head is red', () => {
    expect(removedProblems(gone(), part([{ file: SHADOW, reason: ' ' }]))).toHaveLength(1);
    expect(removedProblems(gone(), part([{ file: SHADOW, reason: 'deleted' }], [SHADOW]))).toHaveLength(1);
    expect(removedProblems(ROOT, part([{ file: 'package.json', reason: 'deleted' }])).join('\n')).toMatch(
      /still present at the head/,
    );
  });

  test('schaduwmodus-weg/AC-9: a removed comment file without a Dutch comment at the base is red', () => {
    const problems = removedProblems(gone(), part([{ file: 'package.json', reason: 'deleted' }]));
    expect(problems.join('\n')).toMatch(/no Dutch comment at the base/);
    expect(removedProblems(gone(), part([{ file: 'never/was/here.mjs', reason: 'deleted' }]))).toHaveLength(1);
  });
});

describe('english-conversion-strings/AC-7: (g) a missing base commit', () => {
  test('english-conversion-strings/AC-7: in a shallow clone without the base commit it throws naming `git fetch --unshallow`', async () => {
    const repo = partRepo();
    git(repo.root, 'add', '-A');
    git(repo.root, 'commit', '-q', '-m', 'head');
    const clone = tempDir('english-part-shallow-');
    const cloned = spawnSync('git', ['clone', '-q', '--depth', '1', `file://${repo.root}`, clone], {
      encoding: 'utf8',
    });
    expect(cloned.status, cloned.stderr).toBe(0);
    const probe = spawnSync('git', ['-C', clone, 'cat-file', '-e', `${repo.base}^{commit}`], { encoding: 'utf8' });
    expect(probe.status, 'the base commit is missing in the shallow clone (precondition)').not.toBe(0);
    expect(readFileSync(path.join(clone, 'src/a.ts'), 'utf8')).toContain('The file could not be read');
    const { partFindings, STRING_CLASSES } = await loadHelper();
    const config: PartConfig = { kinds: ['string', 'testName'], classes: STRING_CLASSES };
    expect(() => partFindings(clone, fixtureFor(repo.base), config)).toThrow(/git fetch --unshallow/);
  });
});

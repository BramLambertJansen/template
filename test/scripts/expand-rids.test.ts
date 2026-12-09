// Tests for deel K of docs/template/specs/english-conversion-expand.md (R-ids): AC-28 check-docs rule 10, AC-29 the strict
// channel `old-rids`, AC-30 invariance B1 and the test helper that resolves rulebook ids. The data lives in the fixture
// file test/scripts/fixtures/english-conversion/expand/deel-k/cases.json.
//
// API pinned here (the module does not exist yet; it is loaded dynamically so a missing module is a failed assertion):
//   scripts/kit/old-rids.mjs   oldRidsViolations(root) Violation[] | Promise<Violation[]>, strict channel `old-rids`.
//     Violation = { key, message }, key non-empty and unique per violation. For each line added against the comparison
//     base (vergelijkingsbasis) that cites an old R-id, as a whole id, of a prefix in state `both` or `new-only`, one
//     violation whose message starts with `<file>:<line>: ` and names the id. Not read: docs/normen-vervallen.md,
//     .kit/rename-map.json, .kit/parser-keywords.json, docs/roadmap-archief.md, docs/template-changelog.md,
//     docs/reviews/ and test/scripts/fixtures/english-conversion/ (the AC-29 list). Without a base: at least one violation. Outside the
//     template: none.
//   check-docs rule 10 keeps its key shapes: `docs:<file>:r-id:<id>` for an unresolved citation and
//   `docs:docs/framework.md:r-id-dubbel:<id>` for a duplicate definition; the duplicate message names both ids.
//   test/support/rule-ids.ts   resolveRuleId(id, rulebook, entries) and ruleId(id): the helper of AC-30.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, test } from 'vitest';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';
import { expectNegativeTable } from '../support/negative-table.ts';
import { docsViolations } from '../../scripts/kit/check-docs.mjs';
import {
  acItems,
  nederlandseRids,
  nederlandseWoorden,
  normaliseer,
  specViolations,
} from '../../scripts/kit/ac-toets.mjs';
import { acTekstViolations } from '../../scripts/kit/ac-tekst.mjs';
import { dutchRid, readRenameMap, ridPrefixEntries } from '../../scripts/kit/rename-map.mjs';
import { specKoppenViolations } from '../../scripts/kit/spec-koppen.mjs';
import {
  GATES_APP,
  GATES_TEMPLATE,
  SCHADUW_MODULE,
  controle,
  git,
  laad,
  maakRepo,
  ruimOp,
  tekst,
} from '../rails/schaduw-kit.ts';
import { resolveRuleId, ruleId } from '../support/rule-ids.ts';
import { cleanUp, commit, makeRepo, rangeFromBase, runCli, type RenameEntry } from './invariance-kit.ts';

const ROOT = path.resolve(import.meta.dirname, '../..');
const MODULE = path.join(ROOT, 'scripts/kit/old-rids.mjs');

interface Cases {
  prefix: { old: string; new: string };
  other: { old: string; new: string };
  oldId: string;
  newId: string;
  otherOldId: string;
  wholeIds: { foreignPrefix: string; suffixed: string };
  excluded: string[];
  paths: { rulebook: string; rule: string; notes: string };
  text: Record<
    | 'rulebookLine'
    | 'rule'
    | 'b1Span'
    | 'b1SpanText'
    | 'notesBase'
    | 'notesHead'
    | 'notesBaseCited'
    | 'notesHeadUncited'
    | 'b1',
    string
  >;
}
const CASES = unsafeCast<Cases>(
  JSON.parse(
    readFileSync(path.join(import.meta.dirname, 'fixtures/english-conversion/expand/deel-k/cases.json'), 'utf8'),
  ),
  'fixture cases.json has the shape of Cases',
);
const withId = (template: string, id: string): string => template.replaceAll('{{id}}', id);

type State = 'planned' | 'both' | 'new-only';
const entry = (pair: { old: string; new: string }, state: State): RenameEntry => ({
  kind: 'rid-prefix',
  old: pair.old,
  new: pair.new,
  state,
});
/** The rename map with the first prefix in `state` and the second prefix in `other`. */
const renameMap = (state: State, other: State = 'planned'): RenameEntry[] => [
  entry(CASES.prefix, state),
  entry(CASES.other, other),
];
const mapText = (entries: RenameEntry[]): string => `${JSON.stringify({ version: 1, entries }, null, 2)}\n`;

afterEach(() => {
  ruimOp();
  cleanUp();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

// --- AC-28: check-docs rule 10 ------------------------------------------------------------------------------------------

describe('english-conversion-expand/AC-28: check-docs rule 10 resolves English R-ids', () => {
  const KEY = (id: string): string => `docs:${CASES.paths.rule}:r-id:${id}`;
  const DUPLICATE = `docs:${CASES.paths.rulebook}:r-id-dubbel:`;

  async function check(state: State, definitions: string[], cited: string) {
    const dir = maakRepo({
      extraBestanden: {
        '.kit/rename-map.json': mapText(renameMap(state)),
        [CASES.paths.rulebook]: definitions.map((id) => withId(CASES.text.rulebookLine, id)).join(''),
        [CASES.paths.rule]: withId(CASES.text.rule, cited),
      },
    });
    return await docsViolations(dir);
  }

  test.each<State>(['both', 'new-only'])(
    'english-conversion-expand/AC-28: a citation of the English id of a defined old id resolves with the prefix in state %s',
    async (state) => {
      const found = await check(state, [CASES.oldId], CASES.newId);
      expect(found.map((v) => v.key)).not.toContain(KEY(CASES.newId));
    },
  );

  test('english-conversion-expand/AC-28: an id defined under both names is a duplicate, naming both ids', async () => {
    const found = await check('both', [CASES.oldId, CASES.newId], CASES.oldId);
    const duplicate = found.find((v) => v.key.startsWith(DUPLICATE));
    expect(duplicate, 'a duplicate definition violation').toBeDefined();
    expect(duplicate?.message).toContain(CASES.oldId);
    expect(duplicate?.message).toContain(CASES.newId);
  });

  test.each<State>(['both', 'new-only'])(
    'english-conversion-expand/AC-28: a citation of the old id of a rule defined under the English name resolves with the prefix in state %s',
    async (state) => {
      const found = await check(state, [CASES.newId], CASES.oldId);
      expect(found.map((v) => v.key)).not.toContain(KEY(CASES.oldId));
    },
  );

  test('english-conversion-expand/AC-28: with the prefix in state planned the old id of an English definition is undefined', async () => {
    const found = await check('planned', [CASES.newId], CASES.oldId);
    expect(found.map((v) => v.key)).toContain(KEY(CASES.oldId));
  });

  test('english-conversion-expand/AC-28: the duplicate has the key of the canonical Dutch id and names both forms', async () => {
    const found = await check('both', [CASES.oldId, CASES.newId], CASES.oldId);
    const duplicate = found.find((v) => v.key === `${DUPLICATE}${CASES.oldId}`);
    expect(duplicate, found.map((v) => v.key).join('\n')).toBeDefined();
    expect(duplicate?.message).toContain(CASES.oldId);
    expect(duplicate?.message).toContain(CASES.newId);
  });

  test('english-conversion-expand/AC-28: with the prefix in state planned the English id is undefined', async () => {
    const found = await check('planned', [CASES.oldId], CASES.newId);
    expect(found.map((v) => v.key)).toContain(KEY(CASES.newId));
  });

  test('english-conversion-expand/AC-28: the citation of the old id keeps resolving', async () => {
    const found = await check('both', [CASES.oldId], CASES.oldId);
    expect(found.map((v) => v.key)).not.toContain(KEY(CASES.oldId));
  });

  test('english-conversion-expand/AC-28: an English id of an unmapped prefix stays undefined', async () => {
    const found = await check('both', [CASES.oldId], CASES.otherOldId.replace(CASES.other.old, CASES.other.new));
    expect(found.map((v) => v.key)).toContain(KEY(CASES.otherOldId.replace(CASES.other.old, CASES.other.new)));
  });
});

// --- AC-29: the strict channel old-rids ---------------------------------------------------------------------------------

interface Violation {
  key: string;
  message: string;
}
type OldRids = (root: string) => Violation[] | Promise<Violation[]>;

async function oldRids(root: string): Promise<Violation[]> {
  expect(
    existsSync(MODULE),
    'scripts/kit/old-rids.mjs does not exist yet (spec english-conversion-expand, deel K)',
  ).toBe(true);
  const mod = unsafeCast<Record<string, unknown>>(await import(pathToFileURL(MODULE).href), 'dynamic import');
  expect(typeof mod['oldRidsViolations'], 'old-rids.mjs does not export oldRidsViolations').toBe('function');
  return await unsafeCast<OldRids>(mod['oldRidsViolations'], 'shape checked above')(root);
}

const dirs: string[] = [];
function write(dir: string, files: Record<string, string>): void {
  for (const [file, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    writeFileSync(path.join(dir, file), content);
  }
}

interface Setup {
  gates?: string;
  map?: RenameEntry[];
  base?: Record<string, string>;
  head: Record<string, string>;
  withoutOrigin?: boolean;
}
/** A repo with a base commit (origin/main) and a head commit on top of it. */
function repo(setup: Setup): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'old-rids-'));
  dirs.push(dir);
  write(dir, {
    '.claude/gates.json': setup.gates ?? GATES_TEMPLATE,
    '.kit/rename-map.json': mapText(setup.map ?? renameMap('both')),
    [CASES.paths.notes]: CASES.text.notesBase,
    ...setup.base,
  });
  git(dir, undefined, 'init', '-q');
  git(dir, '2026-10-01T12:00:00Z', 'add', '-A');
  git(dir, '2026-10-01T12:00:00Z', 'commit', '-qm', 'base');
  if (setup.withoutOrigin !== true) git(dir, undefined, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  write(dir, setup.head);
  git(dir, '2026-10-02T12:00:00Z', 'add', '-A');
  git(dir, '2026-10-02T12:00:00Z', 'commit', '-q', '--allow-empty', '-m', 'head');
  return dir;
}
const citing = (id: string): Record<string, string> => ({
  [CASES.paths.notes]: withId(CASES.text.notesHead, id),
});

describe('english-conversion-expand/AC-29: strict channel old-rids', () => {
  test.each<State>(['both', 'new-only'])(
    'english-conversion-expand/AC-29: an added line citing the old id is red with the prefix in state %s',
    async (state) => {
      const found = await oldRids(repo({ map: renameMap(state), head: citing(CASES.oldId) }));
      expect(found).toHaveLength(1);
      expect(found[0]?.key).not.toBe('');
      expect(found[0]?.message.startsWith(`${CASES.paths.notes}:2: `), found[0]?.message).toBe(true);
      expect(found[0]?.message).toContain(CASES.oldId);
      expect(found[0]?.message).toBe(`${CASES.paths.notes}:2: old R-id ${CASES.oldId}, use ${CASES.newId}`);
    },
  );

  test('english-conversion-expand/AC-29: with every prefix in state planned the channel returns nothing', async () => {
    const found = await oldRids(repo({ map: renameMap('planned'), head: citing(CASES.oldId) }));
    expect(found).toEqual([]);
  });

  test('english-conversion-expand/AC-29: only the prefixes in state both or new-only are red', async () => {
    const map = renameMap('both', 'planned');
    expect(await oldRids(repo({ map, head: citing(CASES.otherOldId) }))).toEqual([]);
    expect(await oldRids(repo({ map, head: citing(CASES.oldId) }))).toHaveLength(1);
  });

  test('english-conversion-expand/AC-29: the new id is no hit', async () => {
    expect(await oldRids(repo({ head: citing(CASES.newId) }))).toEqual([]);
  });

  test('english-conversion-expand/AC-29: an old id already in the base and a line without one are no hit', async () => {
    const found = await oldRids(
      repo({
        base: { [CASES.paths.notes]: withId(CASES.text.notesBaseCited, CASES.oldId) },
        head: { [CASES.paths.notes]: withId(CASES.text.notesHeadUncited, CASES.oldId) },
      }),
    );
    expect(found).toEqual([]);
  });

  test('english-conversion-expand/AC-29: an id of a longer prefix is no hit', async () => {
    expect(await oldRids(repo({ head: citing(CASES.wholeIds.foreignPrefix) }))).toEqual([]);
  });

  test('english-conversion-expand/AC-29: an id with a letter suffix is reported as the whole id', async () => {
    const found = await oldRids(repo({ head: citing(CASES.wholeIds.suffixed) }));
    expect(found).toHaveLength(1);
    expect(found[0]?.message).toContain(CASES.wholeIds.suffixed);
    expect(found[0]?.message).toBe(
      `${CASES.paths.notes}:2: old R-id ${CASES.wholeIds.suffixed}, use ${CASES.wholeIds.suffixed.replace(CASES.prefix.old, CASES.prefix.new)}`,
    );
  });

  test('english-conversion-expand/AC-29: an unreadable rename map returns nothing', async () => {
    const head = { ...citing(CASES.oldId), '.kit/rename-map.json': '{ not json' };
    expect(await oldRids(repo({ head }))).toEqual([]);
  });

  test.each(CASES.excluded)('english-conversion-expand/AC-29: an added old id in %s is no hit', async (file) => {
    expect(await oldRids(repo({ head: { [file]: withId(CASES.text.notesHead, CASES.oldId) } }))).toEqual([]);
  });

  describe.each<[string, [string, string][]]>([
    ['diff.noprefix=true', [['diff.noprefix', 'true']]],
    ['diff.mnemonicPrefix=true', [['diff.mnemonicPrefix', 'true']]],
    [
      'diff.srcPrefix=old/ and diff.dstPrefix=new/',
      [
        ['diff.srcPrefix', 'old/'],
        ['diff.dstPrefix', 'new/'],
      ],
    ],
  ])('with a user git config of %s', (_name, settings) => {
    const configured = (head: Record<string, string>): string => {
      const dir = repo({ head });
      for (const [key, value] of settings) git(dir, undefined, 'config', key, value);
      return dir;
    };

    test('english-conversion-expand/AC-29: an old id added in a normal file is reported with the right file and line', async () => {
      const found = await oldRids(configured(citing(CASES.oldId)));
      expect(found.map((v) => v.message)).toEqual([
        `${CASES.paths.notes}:2: old R-id ${CASES.oldId}, use ${CASES.newId}`,
      ]);
    });

    test.each(['docs/template-changelog.md', 'docs/reviews/2026-10-09-demo.md'])(
      'english-conversion-expand/AC-29: an old id added in the excluded file %s is no hit',
      async (file) => {
        const dir = configured({ [file]: withId(CASES.text.notesHead, CASES.oldId) });
        expect(await oldRids(dir)).toEqual([]);
      },
    );
  });

  test('english-conversion-expand/AC-29: without a merge-base the channel reports a hit, never a skip', async () => {
    const found = await oldRids(repo({ head: citing(CASES.newId), withoutOrigin: true }));
    expect(found.length, 'a hit without a comparison base').toBeGreaterThan(0);
    expect(found.every((v) => v.key !== '')).toBe(true);
  });

  test('english-conversion-expand/AC-29: in a repository that is not the template the channel returns nothing', async () => {
    expect(await oldRids(repo({ gates: GATES_APP, head: citing(CASES.oldId) }))).toEqual([]);
  });

  test('english-conversion-expand/AC-29: the committed repository is green', async () => {
    expect(await oldRids(ROOT)).toEqual([]);
  });
});

// --- AC-30: invariance B1 and the id helper -----------------------------------------------------------------------------

describe('english-conversion-expand/AC-30: invariance B1 maps R-id prefixes', () => {
  const trailer = 'Invariance: docs: rename the R-id prefix';

  function run(from: string, to: string, state: State) {
    const dir = makeRepo({ [CASES.paths.notes]: withId(CASES.text.b1, from) }, renameMap(state));
    commit(dir, { write: { [CASES.paths.notes]: withId(CASES.text.b1, to) } }, trailer);
    return runCli(dir, rangeFromBase(dir));
  }

  test.each<State>(['both', 'new-only'])(
    'english-conversion-expand/AC-30: replacing the old id by the new id is green with the prefix in state %s',
    (state) => {
      const result = run(CASES.oldId, CASES.newId, state);
      expect(result.output).not.toContain('B1');
      expect(result.status).toBe(0);
    },
  );

  test('english-conversion-expand/AC-30: replacing the new id by the old id is green too', () => {
    const result = run(CASES.newId, CASES.oldId, 'both');
    expect(result.output).not.toContain('B1');
    expect(result.status).toBe(0);
  });

  test('english-conversion-expand/AC-30: replacing an id by a different number is still red', () => {
    const result = run(CASES.oldId, CASES.newId.replace('07', '08'), 'both');
    expect(result.status).toBe(1);
    expect(result.output).toContain('B1');
  });

  test('english-conversion-expand/AC-30: replacing an id of an unmapped prefix is still red', () => {
    const result = run(CASES.otherOldId, CASES.otherOldId.replace(CASES.other.old, CASES.other.new), 'both');
    expect(result.status).toBe(1);
    expect(result.output).toContain('B1');
  });

  describe('B1 maps an R-id inside a code span', () => {
    interface Span {
      from: string;
      to: string;
      template?: string;
      words?: [string, string];
    }
    const span = ({ from, to, template = CASES.text.b1Span, words = ['', ''] }: Span, state: State) => {
      const text = (id: string, word: string): string => withId(template, id).replaceAll('{{word}}', word);
      const dir = makeRepo({ [CASES.paths.notes]: text(from, words[0]) }, renameMap(state));
      commit(dir, { write: { [CASES.paths.notes]: text(to, words[1]) } }, trailer);
      return runCli(dir, rangeFromBase(dir));
    };

    test.each<State>(['both', 'new-only'])(
      'english-conversion-expand/AC-30: a backticked id renamed to the new prefix is green with the prefix in state %s',
      (state) => {
        const result = span({ from: CASES.oldId, to: CASES.newId }, state);
        expect(result.output).not.toContain('B1');
        expect(result.status).toBe(0);
      },
    );

    test('english-conversion-expand/AC-30: a backticked id renamed with the prefix in state planned is red', () => {
      const result = span({ from: CASES.oldId, to: CASES.newId }, 'planned');
      expect(result.status).toBe(1);
      expect(result.output).toContain('B1');
    });

    test('english-conversion-expand/AC-30: a code span whose other text changes too stays red in state both', () => {
      const result = span(
        { from: CASES.oldId, to: CASES.newId, template: CASES.text.b1SpanText, words: ['old', 'new'] },
        'both',
      );
      expect(result.status).toBe(1);
      expect(result.output).toContain('B1');
    });
  });

  describe('A4 maps R-id prefixes in the string tokens of code', () => {
    const CODE = 'src/ids.ts';
    const code = (id: string): string => `export const rule = '${id}';\n`;
    const a4 = (from: string, to: string, state: State) => {
      const dir = makeRepo({ [CODE]: code(from) }, renameMap(state));
      commit(dir, { write: { [CODE]: code(to) } }, 'Invariance: comments: rename the R-id prefix');
      return runCli(dir, rangeFromBase(dir));
    };

    test.each<State>(['both', 'new-only'])(
      'english-conversion-expand/AC-30: A4 accepts an R-id in a string literal renamed to the new prefix with the prefix in state %s',
      (state) => {
        const result = a4(CASES.oldId, CASES.newId, state);
        expect(result.output).not.toContain('A4');
        expect(result.status).toBe(0);
      },
    );

    test('english-conversion-expand/AC-30: A4 is red on the same rename with the prefix in state planned', () => {
      const result = a4(CASES.oldId, CASES.newId, 'planned');
      expect(result.status).toBe(1);
      expect(result.output).toContain('A4');
    });

    test('english-conversion-expand/AC-30: A4 is red when the number of the renamed id differs', () => {
      const result = a4(CASES.oldId, CASES.newId.replace('07', '08'), 'both');
      expect(result.status).toBe(1);
      expect(result.output).toContain('A4');
    });
  });

  describe('the helper that resolves the rulebook ids of tests', () => {
    const rulebook = (id: string): string => withId(CASES.text.rulebookLine, id);
    const entries = renameMap('both');

    test('english-conversion-expand/AC-30: an id defined under the old name resolves to it from either form', () => {
      expect(resolveRuleId(CASES.oldId, rulebook(CASES.oldId), entries)).toBe(CASES.oldId);
      expect(resolveRuleId(CASES.newId, rulebook(CASES.oldId), entries)).toBe(CASES.oldId);
    });

    test('english-conversion-expand/AC-30: an id defined under the new name resolves to it from either form', () => {
      expect(resolveRuleId(CASES.oldId, rulebook(CASES.newId), entries)).toBe(CASES.newId);
      expect(resolveRuleId(CASES.newId, rulebook(CASES.newId), entries)).toBe(CASES.newId);
    });

    test('english-conversion-expand/AC-30: an id the rulebook does not define comes back unchanged', () => {
      expect(resolveRuleId(CASES.oldId, rulebook(CASES.otherOldId), entries)).toBe(CASES.oldId);
    });

    test('english-conversion-expand/AC-30: ruleId resolves a rulebook id of this repository to a defined id', () => {
      const book = readFileSync(path.join(ROOT, CASES.paths.rulebook), 'utf8');
      const resolved = ruleId(CASES.oldId);
      expect(book, `${resolved} is defined in the rulebook`).toMatch(
        new RegExp(`^\\s*(?:[-*]\\s+)?(?:\\*\\*)?${resolved}(?![\\w-])`, 'm'),
      );
    });
  });
});

// --- AC-38: altijdHard canonicalises the constant and the input ---------------------------------------------------------

interface HardList {
  voorvoegsels: string[];
  ids: string[];
}
interface HardCases {
  before: HardList;
  after: HardList;
  pairs: { single: [string, string]; prefix: [string, string] };
  single: { old: string; new: string; notHardOld: string; notHardNew: string };
  prefix: { old: string; new: string };
  unmapped: { old: string; new: string };
  register: { ids: string[]; message: string };
}
const HARD = unsafeCast<HardCases>(
  JSON.parse(
    readFileSync(path.join(import.meta.dirname, 'fixtures/english-conversion/expand/deel-k/altijd-hard.json'), 'utf8'),
  ),
  'fixture altijd-hard.json has the shape of HardCases',
);
interface HardInput {
  rid: string;
  aliases: Map<string, string>;
}
type AltijdHard = (rid: string, aliases?: Map<string, string>, lijst?: HardList) => boolean;
async function loadAltijdHard(): Promise<AltijdHard> {
  const mod = unsafeCast<Record<string, unknown>>(
    await import(pathToFileURL(SCHADUW_MODULE).href),
    'the module namespace is read by export name',
  );
  expect(typeof mod['altijdHard'], 'schaduw.mjs exports altijdHard').toBe('function');
  return unsafeCast<AltijdHard>(mod['altijdHard'], 'altijdHard(rid, aliases, lijst) is pinned by AC-38');
}
const [SINGLE_A, SINGLE_B] = HARD.pairs.single;
const [PREFIX_A, PREFIX_B] = HARD.pairs.prefix;
/** The same alias pairs in both directions: English to Dutch (as existing callers pass them) and Dutch to English. */
const DIRECTIONS: [string, Map<string, string>][] = [
  [
    'English to Dutch',
    new Map([
      [SINGLE_B, SINGLE_A],
      [PREFIX_B, PREFIX_A],
    ]),
  ],
  [
    'Dutch to English',
    new Map([
      [SINGLE_A, SINGLE_B],
      [PREFIX_A, PREFIX_B],
    ]),
  ],
];

describe('english-conversion-expand/AC-38: altijdHard canonicalises the constant and the input', () => {
  describe.each(DIRECTIONS)('aliases given %s', (_direction, aliases) => {
    test('english-conversion-expand/AC-38: constant in the old form, single id cited in the new form', async () => {
      const altijdHard = await loadAltijdHard();
      expect(altijdHard(HARD.single.new, aliases, HARD.before)).toBe(true);
      expect(altijdHard(HARD.single.old, aliases, HARD.before)).toBe(true);
    });

    test('english-conversion-expand/AC-38: constant in the new form, single id cited in the old form', async () => {
      const altijdHard = await loadAltijdHard();
      expect(altijdHard(HARD.single.old, aliases, HARD.after)).toBe(true);
      expect(altijdHard(HARD.single.new, aliases, HARD.after)).toBe(true);
    });

    test('english-conversion-expand/AC-38: constant in the old form, prefix id cited in the new form', async () => {
      const altijdHard = await loadAltijdHard();
      expect(altijdHard(HARD.prefix.new, aliases, HARD.before)).toBe(true);
      expect(altijdHard(HARD.prefix.old, aliases, HARD.before)).toBe(true);
    });

    test('english-conversion-expand/AC-38: constant in the new form, prefix id cited in the old form', async () => {
      const altijdHard = await loadAltijdHard();
      expect(altijdHard(HARD.prefix.old, aliases, HARD.after)).toBe(true);
      expect(altijdHard(HARD.prefix.new, aliases, HARD.after)).toBe(true);
    });

    // Each base is hard (check is true); each row changes one condition and the id turns not hard.
    const LISTS = [
      {
        name: 'the old form',
        list: HARD.before,
        hard: HARD.single.old,
        unmapped: HARD.unmapped.old,
        otherUnmapped: HARD.unmapped.new,
      },
      {
        name: 'the new form',
        list: HARD.after,
        hard: HARD.single.new,
        unmapped: HARD.unmapped.new,
        otherUnmapped: HARD.unmapped.old,
      },
    ];

    test.each(LISTS)(
      'english-conversion-expand/AC-38: with the constant in $name an id that is not hard stays false',
      async ({ list, hard }) => {
        const altijdHard = await loadAltijdHard();
        expectNegativeTable<HardInput>({
          base: { rid: hard, aliases },
          check: (input) => altijdHard(input.rid, input.aliases, list),
          cases: [
            { name: 'an id not listed, old form', change: (b) => ({ ...b, rid: HARD.single.notHardOld }) },
            { name: 'an id not listed, new form', change: (b) => ({ ...b, rid: HARD.single.notHardNew }) },
          ],
        });
      },
    );

    test.each(LISTS)(
      'english-conversion-expand/AC-38: with the constant in $name the other form of an unmapped prefix stays false',
      async ({ list, unmapped, otherUnmapped }) => {
        const altijdHard = await loadAltijdHard();
        expectNegativeTable<HardInput>({
          base: { rid: unmapped, aliases },
          check: (input) => altijdHard(input.rid, input.aliases, list),
          cases: [
            { name: 'the other form of a prefix without an alias', change: (b) => ({ ...b, rid: otherUnmapped }) },
          ],
        });
      },
    );
  });

  test.each([
    { name: 'old', list: HARD.before, other: HARD.single.new },
    { name: 'new', list: HARD.after, other: HARD.single.old },
  ])(
    'english-conversion-expand/AC-38: with the constant in the $name form the other form is hard only with an alias',
    async ({ list, other }) => {
      const altijdHard = await loadAltijdHard();
      expectNegativeTable<HardInput>({
        base: { rid: other, aliases: DIRECTIONS[0]?.[1] ?? new Map<string, string>() },
        check: (input) => altijdHard(input.rid, input.aliases, list),
        cases: [{ name: 'no aliases at all', change: (b) => ({ ...b, aliases: new Map<string, string>() }) }],
      });
    },
  );

  describe('the shadow register', () => {
    const states: State[] = ['planned', 'both', 'new-only'];
    const map = (state: State): string =>
      mapText([
        { kind: 'rid-prefix', old: PREFIX_A, new: PREFIX_B, state },
        { kind: 'rid-prefix', old: SINGLE_A, new: SINGLE_B, state },
      ]);

    test.each(states.flatMap((state) => HARD.register.ids.map((rid) => [state, rid] as const)))(
      'english-conversion-expand/AC-38: with the rid-prefix entry in state %s a shadow row citing %s is refused',
      async (state, rid) => {
        const { registerViolations } = await laad();
        const dir = maakRepo({
          extraBestanden: { '.kit/rename-map.json': map(state) },
          register: [controle({ rids: [rid] })],
        });
        expect(tekst(await registerViolations(dir))).toContain(withId(HARD.register.message, rid));
      },
    );
  });
});

// --- AC-42 (D26): a renamed R-id in a spec is no change against the merge-base --------------------------------------------

describe('english-conversion-expand/AC-42: the spec checks read an R-id in the Dutch form of its prefix', () => {
  // WERK -> WORK is a real `rid-prefix` entry of .kit/rename-map.json; the scripts read that map module-relative.
  const OLD = 'R-WERK-07';
  const NEW = 'R-WORK-07';
  const item = (rid: string, extra = ''): string =>
    `---\nstatus: goedgekeurd\nnamespace: xn\n---\n\n# X\n\n## Acceptatiecriteria\n\n- **xn/AC-1** \u2014 Given a rule (${rid}), then it holds.${extra}\n`;
  const own = new Set<string | undefined>(['xn', 'x']);
  const texts = (spec: string): string[] => acItems(spec, own).map((entry) => entry.tekst);

  describe.each([
    ['old on the base, new in the tree', OLD, NEW],
    ['new on the base, old in the tree', NEW, OLD],
  ])('%s', (_name, base, head) => {
    test('english-conversion-expand/AC-42: acItems of both read equal', () => {
      expect(texts(item(head))).toStrictEqual(texts(item(base)));
      expect(texts(item(head))).toHaveLength(1);
    });

    test('english-conversion-expand/AC-42: normaliseer and nederlandseWoorden read both ids equal', () => {
      expect(normaliseer(`Given ${head}.`)).toBe(normaliseer(`Given ${base}.`));
      expect(nederlandseWoorden(`Given ${head}.`)).toBe(nederlandseWoorden(`Given ${base}.`));
    });

    test('english-conversion-expand/AC-42: ac-toets reports no item without Toets: that only had its R-id renamed', () => {
      const spec = {
        file: 'docs/template/specs/x.md',
        nu: item(head),
        toen: { file: 'docs/template/specs/x.md', tekst: item(base) },
      };
      expect(specViolations(spec, new Set<string>())).toStrictEqual([]);
    });

    test('english-conversion-expand/AC-42: spec-koppen reads a spec that only renamed an id in an AC item and a heading as unchanged', () => {
      const spec = (rid: string): string => `${item(rid)}\n## Regels (${rid})\n`;
      const violations = specKoppenViolations({ file: 'docs/template/specs/x.md', text: spec(head), oud: spec(base) });
      expect(violations).toStrictEqual([]);
    });

    test('english-conversion-expand/AC-42: ac-tekst (rule 20) treats the renamed-only AC as unchanged', () => {
      const specPath = 'docs/template/specs/x.md';
      const testPath = 'test/x.test.ts';
      const tree = (rid: string, changed: boolean) => {
        const files: Record<string, string> = {
          [specPath]: item(rid),
          [testPath]: `${changed ? '// GEWIJZIGD (xn/AC-1): reworded.\n' : ''}test('xn/AC-1: holds', () => {});\n`,
        };
        return { bestanden: Object.keys(files), lees: (file: string) => files[file] ?? null };
      };
      const keys = acTekstViolations({ basis: tree(base, false), nu: tree(head, true), hernoemd: {} }).map(
        (v) => v.key,
      );
      expect(keys).toStrictEqual(['docs:ac-tekst:x:AC-1']);
    });
  });

  test('english-conversion-expand/AC-42: a whole R-id with a letter suffix is mapped, R-WERK-7a equals R-WORK-7a', () => {
    expect(normaliseer('See R-WERK-7a.')).toBe(normaliseer('See R-WORK-7a.'));
    expect(normaliseer('See R-WORK-7a, and R-WERK-7a.')).toBe(normaliseer('See R-WERK-7a, and R-WERK-7a.'));
  });

  test('english-conversion-expand/AC-42: an id of an unmapped prefix and R-WERKX-1 stay as they are', () => {
    expect(normaliseer('See R-NOPE-07.')).not.toBe(normaliseer('See R-NOPEX-07.'));
    expect(nederlandseWoorden('See R-NOPE-07.')).toBe('See R-NOPE-07.');
    expect(nederlandseWoorden('See R-WERKX-1.')).toBe('See R-WERKX-1.');
    expect(normaliseer('See R-WERKX-1.')).not.toBe(normaliseer('See R-WORKX-1.'));
  });

  test('english-conversion-expand/AC-42: a changed number is still a change, R-WERK-07 against R-WORK-08', () => {
    expect(normaliseer('See R-WERK-07.')).not.toBe(normaliseer('See R-WORK-08.'));
    expect(texts(item(OLD))).not.toStrictEqual(texts(item('R-WORK-08')));
    const spec = {
      file: 'docs/template/specs/x.md',
      nu: item('R-WORK-08'),
      toen: { file: 'docs/template/specs/x.md', tekst: item(OLD) },
    };
    expect(specViolations(spec, new Set<string>()).map((v) => v.key)).toStrictEqual([
      'docs:ac-toets:docs/template/specs/x.md:10:AC-1',
    ]);
    const heading = (rid: string): string => `${item('R-WERK-01')}\n## Regels (${rid})\n`;
    const koppen = specKoppenViolations({
      file: 'docs/template/specs/x.md',
      text: heading('R-WORK-08'),
      oud: heading(OLD),
    });
    expect(koppen.length).toBeGreaterThan(0);
  });

  describe.each(['planned', 'both', 'new-only'])('with the rid-prefix entry in state %s', (state) => {
    test('english-conversion-expand/AC-42: dutchRid maps the whole id whatever the state', () => {
      const root = mkdtempSync(path.join(tmpdir(), 'ac42-'));
      try {
        mkdirSync(path.join(root, '.kit'), { recursive: true });
        const entry = { kind: 'rid-prefix', old: 'WERK', new: 'WORK', state };
        writeFileSync(path.join(root, '.kit/rename-map.json'), JSON.stringify({ version: 1, entries: [entry] }));
        const map = readRenameMap(root);
        const entries = 'error' in map ? [] : map.entries.filter((item) => item.kind === 'rid-prefix');
        expect(entries).toHaveLength(1);
        expect(dutchRid('R-WORK-07', entries)).toBe('R-WERK-07');
        expect(dutchRid('R-WERK-07', entries)).toBe('R-WERK-07');
        expect(dutchRid('R-WORKX-1', entries)).toBe('R-WORKX-1');
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    });
  });

  const mapRoot = (content: string | undefined): string => {
    const root = mkdtempSync(path.join(tmpdir(), 'ac42-seam-'));
    dirs.push(root);
    if (content !== undefined) {
      mkdirSync(path.join(root, '.kit'), { recursive: true });
      writeFileSync(path.join(root, '.kit/rename-map.json'), content);
    }
    return root;
  };
  const rid = (old: string, next: string, state = 'both'): RenameEntry => ({
    kind: 'rid-prefix',
    old,
    new: next,
    state: unsafeCast<RenameEntry['state']>(state, 'test state'),
  });

  test('english-conversion-expand/AC-42: ridPrefixEntries returns every rid-prefix entry whatever its state and no other kind', () => {
    const planned = rid('AAA', 'BBB', 'planned');
    const both = rid('CCC', 'DDD', 'both');
    const newOnly = rid('EEE', 'FFF', 'new-only');
    const other = { kind: 'token', old: 'GGG', new: 'HHH', state: 'both' };
    const root = mapRoot(mapText(unsafeCast<RenameEntry[]>([planned, other, both, newOnly], 'mixed kinds')));
    expect(ridPrefixEntries(root)).toStrictEqual([planned, both, newOnly]);
  });

  test.each([
    ['a missing map', undefined],
    ['malformed JSON', '{ not json'],
    [
      'a malformed entry',
      JSON.stringify({ version: 1, entries: [rid('AAA', 'BBB'), { kind: 'rid-prefix', old: 'CCC' }] }),
    ],
  ])('english-conversion-expand/AC-42: ridPrefixEntries returns [] for %s', (_name, content) => {
    expect(ridPrefixEntries(mapRoot(content))).toStrictEqual([]);
  });

  describe.each(['planned', 'both', 'new-only'])('nederlandseRids with the entry in state %s', (state) => {
    test('english-conversion-expand/AC-42: nederlandseRids maps the new prefix to the old one', () => {
      const entries = [rid('WERK', 'WORK', state)];
      expect(nederlandseRids('See R-WORK-07 and R-WORK-7a.', entries)).toBe('See R-WERK-07 and R-WERK-7a.');
      expect(nederlandseRids('See R-NOPE-07.', entries)).toBe('See R-NOPE-07.');
    });
  });

  test('english-conversion-expand/AC-42: nederlandseRids leaves the text unchanged with no entries', () => {
    expect(nederlandseRids('See R-WORK-07.', [])).toBe('See R-WORK-07.');
  });

  test('english-conversion-expand/AC-42: nederlandseRids maps one step only along a chain A->B, B->C', () => {
    const chain = [rid('AAA', 'BBB'), rid('BBB', 'CCC')];
    expect(nederlandseRids('R-CCC-1', chain)).toBe('R-BBB-1');
    expect(nederlandseRids('R-BBB-1', chain)).toBe('R-AAA-1');
  });

  test('english-conversion-expand/AC-42: nederlandseRids lets the first of two entries sharing one new prefix win', () => {
    expect(nederlandseRids('R-NEW-1', [rid('ONE', 'NEW'), rid('TWO', 'NEW')])).toBe('R-ONE-1');
  });
});

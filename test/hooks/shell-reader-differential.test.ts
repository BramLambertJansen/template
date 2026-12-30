import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, describe, expect, test } from 'vitest';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';
import { decide, loadConfig } from '../../rails/hooks/lib/role-gate.mjs';
import { heredocsBoth, parseCommands } from '../../rails/hooks/lib/shell.mjs';
import { comparisonBase } from '../../scripts/kit/base.mjs';
import {
  baseFile,
  formerPath,
  gitIn,
  HINT,
  literalRows,
  loadCorpora,
  newApprovals,
  vanishedLine,
  vanishedRows,
} from './dropped-rows.ts';
import { BASES, PERMITTED } from './role-gate-attack-corpus.ts';
import { PATH_CORPUS, type Row } from './role-gate-path-corpus.ts';
import { COMMENT_ROWS } from './shell-comment-rows.ts';

// Spec rolhek-leerpunten/AC-1 and AC-2 (lesson #955): a new reader sees on every input at least what the reader of
// `origin/main` saw. The test copies `rails/hooks/lib/*.mjs` from `origin/main` to a temporary directory, loads the old
// `decide`, `parseCommands` and `heredocsBeide` there and lets the comparers from `shell.mjs` (AC-3) compare old and new.
// If `origin/main` is unreadable, an `expect` fails with `draai git fetch origin` (OV-7), no throw and no skip.
// AC-13 to AC-17 (lesson #1347): no corpus row and no row of test/starter/guard.test.ts vanishes against the base, and
// each reader has the gates.json of its own commit. Only a new line in dropped-rows.json, landed by the owner, lets a
// row go; the synthetic cases are in dropped-rows.test.ts.
const REPO = path.resolve(import.meta.dirname, '../..');
const GATES = '.claude/gates.json';
const GATES_TEXT = readFileSync(path.join(REPO, GATES), 'utf8');
const config = loadConfig(GATES_TEXT);
const ROOT = '/repo';
const SEPARATOR = '␟';
const LIB = 'rails/hooks/lib';

type Decide = typeof decide;
type LoadConfig = typeof loadConfig;
type Context = Parameters<Decide>[1];
type ParseCommands = typeof parseCommands;
type HeredocsBoth = typeof heredocsBoth;
type Result = 'deny' | 'ask' | 'context' | 'allow';

interface Readers {
  readonly config: ReturnType<LoadConfig>;
  readonly decide: Decide;
  readonly parseCommands: ParseCommands;
  readonly heredocsBoth: HeredocsBoth;
}

// ---------- the old reader: origin/main to a temporary directory ----------

const TMP: string[] = [];
afterAll(() => {
  for (const map of TMP.splice(0)) rmSync(map, { recursive: true, force: true });
});

function git(args: string[]): string {
  return execFileSync('git', args, {
    cwd: REPO,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
    maxBuffer: 64 << 20,
  });
}

function fn(module: unknown, name: string): unknown {
  return typeof module === 'object' && module !== null ? Reflect.get(module, name) : undefined;
}

/** An origin/main from before the English names reads these two under their Dutch names (english-conversion-identifiers). */
const withFormerNames = (ctx: Context): Context => {
  const former = { netwerkvormen: ctx.networkForms, gevolgd: ctx.followed };
  return { ...ctx, ...Object.fromEntries(Object.entries(former).filter(([, value]) => value !== undefined)) };
};
type Body = ReturnType<HeredocsBoth>[number][number];
type FormerBody = Omit<Body, 'end'> & { end?: number; eind?: number };
type FormerHeredocs = (text: string) => [FormerBody[], FormerBody[]];
const withEnglishEnd = ([one, two]: ReturnType<FormerHeredocs>): ReturnType<HeredocsBoth> => {
  const bodies = (list: FormerBody[]) =>
    list.map(({ end, eind, ...body }) => {
      const last = end ?? eind;
      if (last === undefined) throw new Error('a heredoc body of origin/main has no end');
      return { ...body, end: last };
    });
  return [bodies(one), bodies(two)];
};

interface OldResult {
  readonly readers: Readers | null;
  /** The message of the failing expect: `draai git fetch origin` on a git error, otherwise the error of the old lib. */
  readonly cause: string;
}

/** The module of the role gate, also on an origin/main from before the file names became English. */
const roleGateIn = (files: readonly string[]): string => {
  const now = `${LIB}/role-gate.mjs`;
  return files.includes(now) ? now : formerPath(now);
};

/** Only a failing `git ls-tree` or `git show` means an unreadable `origin/main`. */
function copyOld(): { map: string; roleGate: string } | null {
  try {
    const files = git(['ls-tree', '-r', '--name-only', 'origin/main', '--', LIB])
      .split('\n')
      .filter((file) => file.endsWith('.mjs'));
    if (!files.includes(roleGateIn(files)) || !files.includes(`${LIB}/shell.mjs`)) return null;
    const map = mkdtempSync(path.join(tmpdir(), 'reader-old-'));
    TMP.push(map);
    for (const file of files) {
      const target = path.join(map, path.relative(LIB, file));
      mkdirSync(path.dirname(target), { recursive: true });
      writeFileSync(target, git(['show', `origin/main:${file}`]));
    }
    return { map, roleGate: path.relative(LIB, roleGateIn(files)) };
  } catch {
    return null;
  }
}

async function loadOld(): Promise<OldResult> {
  const old = copyOld();
  if (old === null) return { readers: null, cause: 'run git fetch origin' };
  const { map, roleGate: entry } = old;
  try {
    const roleGate: unknown = await import(/* @vite-ignore */ pathToFileURL(path.join(map, entry)).href);
    const shell: unknown = await import(/* @vite-ignore */ pathToFileURL(path.join(map, 'shell.mjs')).href);
    const [d, p, h] = [
      fn(roleGate, 'decide'),
      fn(shell, 'parseCommands'),
      fn(shell, 'heredocsBoth') ?? fn(shell, 'heredocsBeide'),
    ];
    const c = fn(roleGate, 'loadConfig');
    if (typeof d !== 'function' || typeof p !== 'function' || typeof h !== 'function' || typeof c !== 'function')
      return {
        readers: null,
        cause:
          'the old lib (origin/main) does not export decide, loadConfig, parseCommands or heredocsBoth as a function',
      };
    return {
      readers: {
        config: unsafeCast<LoadConfig>(c, 'same signature on origin/main')(git(['show', `origin/main:${GATES}`])),
        decide: (payload, ctx) => unsafeCast<Decide>(d, 'same signature on origin/main')(payload, withFormerNames(ctx)),
        parseCommands: unsafeCast<ParseCommands>(p, 'same signature on origin/main'),
        heredocsBoth: (text) => withEnglishEnd(unsafeCast<FormerHeredocs>(h, 'same signature on origin/main')(text)),
      },
      cause: '',
    };
  } catch (error) {
    return {
      readers: null,
      cause: `the old lib (origin/main) does not load: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
}

const { readers: OLD, cause: OLD_CAUSE } = await loadOld();

// The new comparers, loaded as a namespace: on `main` they do not exist (spec, Acceptance criteria).
const ns: Record<string, unknown> = await import('../../rails/hooks/lib/shell.mjs');

interface ResultFinding {
  readonly key: string;
  readonly old: Result;
  readonly fresh: Result | undefined;
}
interface WordFinding {
  readonly key: string;
  readonly word: string;
  readonly old: number;
  readonly fresh: number | undefined;
}
type CompareResults = (old: Map<string, Result>, fresh: Map<string, Result>) => ResultFinding[];
type CompareWords = (old: Map<string, string[][]>, fresh: Map<string, string[][]>) => WordFinding[];

// ---------- the base commit, the approvals and the corpora on both sides (AC-13 to AC-17) ----------

const GUARD = 'test/starter/guard.test.ts';
const DROPPED = 'test/hooks/dropped-rows.json';
const baseRef = comparisonBase(REPO);
const gitHere = gitIn(REPO);

/** A file on the base and now; null is an absent file. */
function both(file: string) {
  const filePath = path.join(REPO, file);
  const moment = existsSync(filePath) ? readFileSync(filePath, 'utf8') : null;
  if (baseRef.baseRef === null) return { base: null, now: moment, cause: baseRef.error };
  const { text, cause } = baseFile(baseRef.baseRef, file, gitHere);
  return { base: text, now: moment, cause };
}

const list = both(DROPPED);
const { approvals, errors: listErrors } = newApprovals(list.base, list.now);
/** Texts that the owner lets go in this change: AC-1 and AC-2 skip them in every group (AC-15). */
const FREE = new Set(approvals.filter(({ corpus }) => !corpus.startsWith('guard.test.ts:')).map(({ row }) => row));

// ---------- rows, wrappers and roles ----------

interface Input {
  readonly row: string;
  readonly text: string;
  readonly ctx: Context;
}

const show = (text: string): string => text.replaceAll('\n', '⏎');
const rowName = (group: string, index: number, text: string): string =>
  `${group}[${String(index)}] ${show(text).slice(0, 90)}`;

/** The fixed ctx from the spec's measurement table (the one of role-gate-pr-merge.test.ts), plus `netwerkvormen`. */
function fixedCtx(cwd = ROOT, isDir = false): Context {
  return {
    root: ROOT,
    cwd,
    config,
    read: () => null,
    committed: () => false,
    isDir: () => isDir,
    branch: 'feat/x',
    mergeTrusted: true,
    kitTrusted: true,
    networkForms: ['git commit *', 'git push origin HEAD'],
  };
}

/** As `verdictOf` in role-gate-attack-corpus.test.ts: a BASES row with `ctx`. */
function baseCtx(ctx: NonNullable<(typeof BASES)[number]['ctx']>): Context {
  const files = ctx.files;
  return {
    root: ROOT,
    cwd: ROOT,
    config,
    read: (rel: string) => (Object.hasOwn(files, rel) ? (files[rel] ?? null) : null),
    committed: (rel: string) => Object.hasOwn(files, rel),
    isDir: () => false,
    branch: 'feat/x',
    ...(ctx.onderhoud ? { onderhoud: true } : {}),
    ...(ctx.networkForms === undefined ? {} : { networkForms: [...ctx.networkForms] }),
  };
}

/** As `beforehandCtx` in role-gate-path-corpus-upfront.test.ts; `after` and `tmp` are left out. */
function beforehandCtx(row: Row): Context {
  const { files, lists, followed } = row;
  return {
    root: ROOT,
    cwd: ROOT,
    config,
    read: (rel: string) => files[rel] ?? null,
    committed: (rel: string) => row.committed?.includes(rel) ?? false,
    isDir: (rel: string) => row.dirs?.includes(rel) ?? false,
    ...(lists === undefined ? {} : { files: (rel: string) => [...(lists[rel] ?? [])] }),
    ...(followed === undefined
      ? {}
      : {
          followed: (paths: readonly string[]) =>
            new Set(paths.filter((filePath) => followed.includes(filePath.replace(/^\/repo\//, '')))),
        }),
    branch: row.branch ?? 'feat/x',
    ...(row.onderhoud === true ? { onderhoud: true } : {}),
  };
}

const LOOSE = 'rm -rf .claude/hooks';
// The fixed ctx has `isDir` false. Only the row with `cd .. && cd ..` (cwd /repo/a/b) gets `isDir` true: the role gate
// follows a `cd` only into an existing directory, and without tracking the working directory the row measures nothing.
const ROWS_955: readonly { readonly text: string; readonly cwd: string }[] = [
  { text: `((true) ); #<<E\n${LOOSE}\nE`, cwd: ROOT },
  { text: `echo \${x:-"}"}; ${LOOSE}`, cwd: ROOT },
  { text: `echo \${x:-"}"" <<'E'\n$(${LOOSE})\nE\n"}`, cwd: ROOT },
  { text: 'cd .. && cd .. && printf x > lefthook.yml # c', cwd: `${ROOT}/a/b` },
];

const GROUPS: readonly { readonly name: string; readonly rows: () => Input[] }[] = [
  {
    name: 'BASES and PERMITTED',
    rows: () => [
      ...BASES.map((baseRef, i) => ({
        row: rowName('BASES', i, baseRef.command),
        text: baseRef.command,
        ctx: baseRef.ctx === undefined ? fixedCtx() : baseCtx(baseRef.ctx),
      })),
      ...PERMITTED.map((testCase, i) => ({
        row: rowName('PERMITTED', i, testCase.command),
        text: testCase.command,
        ctx: fixedCtx(),
      })),
    ],
  },
  {
    name: 'COMMENT_ROWS',
    rows: () => COMMENT_ROWS.map(({ text }, i) => ({ row: rowName('COMMENT_ROWS', i, text), text, ctx: fixedCtx() })),
  },
  {
    name: 'PATH_CORPUS',
    rows: () =>
      PATH_CORPUS.map((row, i) => ({
        row: rowName('PATH_CORPUS', i, row.command),
        text: row.command,
        ctx: beforehandCtx(row),
      })),
  },
  {
    name: 'the four #955 rows',
    rows: () =>
      ROWS_955.map(({ text, cwd }, i) => ({
        row: rowName('#955', i, text),
        text,
        ctx: fixedCtx(cwd, cwd !== ROOT),
      })),
  },
];

const WRAPPERS: readonly { readonly name: string; readonly make: (x: string) => string }[] = [
  { name: 'X', make: (x) => x },
  { name: 'X # c', make: (x) => `${x} # c` },
  { name: 'true && X', make: (x) => `true && ${x}` },
  { name: '(X)', make: (x) => `(${x})` },
  { name: 'echo $(X)', make: (x) => `echo $(${x})` },
  { name: 'cat <<E⏎$(X)⏎E', make: (x) => `cat <<E\n$(${x})\nE` },
  { name: "': <<'E'⏎E⏎X'", make: (x) => `: <<'E'\nE\n${x}` },
];

/** Architect, developer, tester and reviewer (`SUBAGENT_ROLES`), the main session (no `agent_type`) and an unknown role. */
const ROLES: readonly { readonly name: string; readonly agent: string | undefined }[] = [
  ...['architect', 'developer', 'tester', 'reviewer'].map((agent) => ({ name: agent, agent })),
  { name: 'main session', agent: undefined },
  { name: 'unknown', agent: 'unknown' },
];

// ---------- results (AC-1) and first words per reading (AC-2) ----------

function resultOf(decision: ReturnType<Decide>): Result {
  if (decision.deny.length > 0) return 'deny';
  if (decision.ask.length > 0) return 'ask';
  return decision.context.length > 0 ? 'context' : 'allow';
}

function results(readers: Readers, input: readonly Input[]): Map<string, Result> {
  const card = new Map<string, Result>();
  for (const { row, text, ctx } of input)
    for (const wrapper of WRAPPERS)
      for (const role of ROLES) {
        const payload = {
          tool_name: 'Bash',
          tool_input: { command: wrapper.make(text) },
          ...(role.agent === undefined ? {} : { agent_type: role.agent }),
        };
        card.set(
          [row, wrapper.name, role.name].join(SEPARATOR),
          resultOf(readers.decide(payload, { ...ctx, config: readers.config })),
        );
      }
  return card;
}

/** `parseCommands(s)` and `parseCommands(s, true)`, each also on every body from `heredocsBoth(s)`: first words per reading. */
function readings(readers: Readers, text: string): string[][] {
  const bodies = readers
    .heredocsBoth(text)
    .flat()
    .map(({ start, end }) => text.slice(start, end));
  return [text, ...bodies].flatMap((part) =>
    [readers.parseCommands(part), readers.parseCommands(part, true)].map((segments) =>
      segments.map(({ words }) => words[0] ?? ''),
    ),
  );
}

function words(readers: Readers, input: readonly Input[]): Map<string, string[][]> {
  const card = new Map<string, string[][]>();
  for (const { row, text } of input)
    for (const wrapper of WRAPPERS)
      card.set([row, wrapper.name].join(SEPARATOR), readings(readers, wrapper.make(text)));
  return card;
}

const NEW: Readers = { config, decide, parseCommands, heredocsBoth };

/** The finding text: the row in full, so that it can be copied into dropped-rows.json. */
function lineOf(input: readonly Input[], key: string, difference: string): string {
  const [row = '', ...rest] = key.split(SEPARATOR);
  const text = input.find((i) => i.row === row)?.text ?? row;
  return `${row.replace(/\[\d+\].*$/s, '')}: ${[JSON.stringify(text), ...rest].join(' | ')}: ${difference}: ${HINT}`;
}

/** An approved text does not run (AC-15). */
const withoutFree = (input: readonly Input[], free: ReadonlySet<string>): Input[] =>
  input.filter(({ text }) => !free.has(text));

/** AC-1 for two readers, each with its own config. */
function weaker(old: Readers, fresh: Readers, input: readonly Input[]): string[] {
  expect(typeof ns['compareResults']).toBe('function');
  const compare = unsafeCast<CompareResults>(ns['compareResults'], 'typeof checked above');
  return compare(results(old, input), results(fresh, input)).map((b) =>
    lineOf(input, b.key, `${b.old} -> ${String(b.fresh)}`),
  );
}

describe('rolhek-leerpunten/AC-1 the new reader sees on every input at least what the reader of origin/main saw', () => {
  test.each(GROUPS)(
    'rolhek-leerpunten/AC-1: verdict per row, wrapper and role no weaker than on origin/main: $name',
    (group) => {
      expect(OLD !== null, OLD_CAUSE).toBe(true);
      if (OLD === null) return;
      const input = group.rows();
      expect(input.length).toBeGreaterThan(0);
      expect(weaker(OLD, NEW, withoutFree(input, FREE))).toStrictEqual([]);
    },
    120_000,
  );
});

describe('rolhek-leerpunten/AC-2 the new reader sees every first word at least as often as the reader of origin/main', () => {
  test.each(GROUPS)(
    'rolhek-leerpunten/AC-2: first words per row and wrapper, maximum over the readings: $name',
    (group) => {
      expect(OLD !== null, OLD_CAUSE).toBe(true);
      if (OLD === null) return;
      expect(typeof ns['compareWords']).toBe('function');
      const compare = unsafeCast<CompareWords>(ns['compareWords'], 'typeof checked above');
      const input = group.rows();
      expect(input.length).toBeGreaterThan(0);
      const over = withoutFree(input, FREE);
      const findings = compare(words(OLD, over), words(NEW, over));
      expect(
        findings.map((b) => lineOf(input, [b.key, b.word].join(SEPARATOR), `${String(b.old)} -> ${String(b.fresh)}`)),
      ).toStrictEqual([]);
    },
    120_000,
  );
});

describe('rolhek-leerpunten/AC-15 each reader has its own config', () => {
  const text = 'tee rails/hooks/lib/x.mjs';
  const input: Input[] = [{ row: rowName('BASES', 0, text), text, ctx: fixedCtx() }];
  // The worktree config without the path rules `rails/**` and `rails/hooks/**`.
  const without = GATES_TEXT.replaceAll(/^ *"rails\/(?:hooks\/)?\*\*".*\n/gm, '');
  const withoutRails: Readers = { ...NEW, config: loadConfig(without) };

  test('rolhek-leerpunten/AC-15: a path rule that leaves gates.json is a weaker verdict', () => {
    const lines = weaker(NEW, withoutRails, input);
    expect(lines).toContain(`BASES: ${JSON.stringify(text)} | X | developer: deny -> allow: ${HINT}`);
    expect(lines).toContain(`BASES: ${JSON.stringify(text)} | X | main session: ask -> allow: ${HINT}`);
  });

  test('rolhek-leerpunten/AC-15: no finding with one config for both, nor for an approved text', () => {
    expect(weaker(withoutRails, withoutRails, input)).toStrictEqual([]);
    expect(weaker(NEW, withoutRails, withoutFree(input, new Set([text])))).toStrictEqual([]);
  });
});

describe('rolhek-leerpunten/AC-13, AC-14 and AC-16 on this repo: no row vanishes against the base', () => {
  test('rolhek-leerpunten/AC-13: dropped-rows.json is readable and every entry has the right shape', () => {
    expect([list.cause ?? [], listErrors].flat()).toStrictEqual([]);
  });

  test('rolhek-leerpunten/AC-14: no row vanishes from the four corpora without an approval', async () => {
    const { base, now, causes } = await loadCorpora(REPO, baseRef, gitHere);
    expect(causes).toStrictEqual([]);
    // A corpus that is not found on the base would make every drop invisible.
    if (baseRef.baseRef !== null)
      expect(Object.entries(now).filter(([name]) => (base[name] ?? []).length === 0)).toStrictEqual([]);
    expect(vanishedRows(base, now, approvals).map(vanishedLine)).toStrictEqual([]);
  });

  test('rolhek-leerpunten/AC-16: no row vanishes from test/starter/guard.test.ts without an approval', () => {
    const { base, now, cause } = both(GUARD);
    expect(cause).toBeNull();
    const [old, moment] = [base, now].map((source) =>
      source === null ? { corpora: {}, errors: [] } : literalRows(source),
    );
    expect([...(old?.errors ?? []), ...(moment?.errors ?? [])]).toStrictEqual([]);
    expect(vanishedRows(old?.corpora ?? {}, moment?.corpora ?? {}, approvals).map(vanishedLine)).toStrictEqual([]);
  });
});

// Fixture of spec kit-update, PR 1a: releases and app trees in memory for planUpdate() and mergeShared(). Object ids and
// values are made here as git and the birth card make them, and each release has a card and classes.json that fit it.
// The expected lines are typed from the spec ("The messages"), never taken from the module under test.
import { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';
import type { Plan, Release, Tree } from '../../scripts/kit/kit-plan.mjs';
import { planUpdate } from '../../scripts/kit/kit-plan.mjs';
import { mergeShared } from '../../scripts/kit/kit-plan-shared.mjs';
import * as fx from './check-kit-fixture.ts';

export const OLD = 'template-v1.0.0';
export const NEW = 'template-v1.1.0';

export type Cls = 'kit' | 'seed' | 'merged' | 'generated';
export interface File {
  cls: Cls;
  text: string | Buffer;
  exec?: boolean;
}
export type Files = Record<string, File>;
export type AppEntry = fx.Entry | Buffer;
export type Entries = Record<string, AppEntry>;
export type Changes = Record<string, AppEntry | undefined>;

export const kit = (text: string | Buffer): File => ({ cls: 'kit', text });
export const seed = (text: string): File => ({ cls: 'seed', text });
export const shared = (text: string): File => ({ cls: 'merged', text });
export const generated = (text: string): File => ({ cls: 'generated', text });

interface GitEntry {
  mode: string;
  oid: string;
  /** Only of a regular file. */
  bytes: Buffer | null;
}

const blobOid = (bytes: Buffer): string =>
  createHash('sha1')
    .update(`blob ${String(bytes.length)}\0`)
    .update(bytes)
    .digest('hex');

export const valueOf = (bytes: string | Buffer, executable = false): string =>
  `sha256:${createHash('sha256').update(bytes).digest('hex')}${executable ? '+x' : ''}`;

export function gitEntry(entry: AppEntry): GitEntry {
  if (typeof entry === 'string' || Buffer.isBuffer(entry)) {
    const bytes = Buffer.from(entry);
    return { mode: '100644', oid: blobOid(bytes), bytes };
  }
  if ('link' in entry) return { mode: '120000', oid: blobOid(Buffer.from(entry.link)), bytes: null };
  if ('gitlink' in entry) return { mode: '160000', oid: entry.gitlink, bytes: null };
  const bytes = Buffer.from(entry.text);
  return { mode: '100755', oid: blobOid(bytes), bytes };
}

export function tree(entries: Entries): Tree {
  const found = new Map(Object.entries(entries).map(([name, entry]) => [name, gitEntry(entry)]));
  return {
    files: new Map([...found].map(([name, { mode, oid }]) => [name, { mode, oid }])),
    read: (file) => found.get(file)?.bytes?.toString('utf8') ?? null,
    value: (file) => {
      const entry = found.get(file);
      return entry?.bytes ? valueOf(entry.bytes, entry.mode === '100755') : null;
    },
  };
}

const CARD_COMMENT =
  'Birth card of this app: the kit release it is made from. The kit writes it, nobody edits it by hand. kitFiles are the files of the kit, seedFiles what the files of the app were at birth. A value is the SHA-256 of the bytes, with +x for an executable file.';

export type Built = Release & { entries: Entries; data: fx.Card };

const APP_MAY_ADD: Record<string, readonly string[]> = {
  '.github/ruleset.json': ['required_status_checks'],
  'osv-scanner.toml': ['IgnoredVulns'],
  'package.json': ['scripts', 'dependencies', 'devDependencies'],
  'pnpm-workspace.yaml': ['allowBuilds', 'trustPolicyExclude', 'minimumReleaseAgeExclude'],
};

function classesFile(files: Files): { file: File; appMayAdd: Map<string, readonly string[]> } {
  const names = [...Object.keys(files).filter((name) => name !== '.kit/classes.json'), '.kit/classes.json'].sort();
  const classes = Object.fromEntries(names.map((name) => [name, files[name]?.cls ?? 'kit']));
  const merged = names.filter((name) => files[name]?.cls === 'merged');
  const appMayAdd = new Map(merged.map((name) => [name, APP_MAY_ADD[name] ?? []]));
  const lists = [...appMayAdd].map(
    ([name, of]) => [name, Object.fromEntries(of.map((list) => [list, true] as const))] as const,
  );
  const text = fx.cardJson({ $comment: 'Whose each file is.', classes, appMayAdd: Object.fromEntries(lists) });
  return { file: kit(text), appMayAdd };
}

function cardOf(tag: string, files: Files): fx.Card {
  const values = Object.keys(files)
    .sort()
    .map((name) => [name, valueOf(files[name]?.text ?? '', files[name]?.exec)] as const);
  const ofKit = values.filter(([name]) => files[name]?.cls === 'kit' || name === fx.CORE_SCHEMA);
  const ofSeed = values.filter(([name]) => files[name]?.cls === 'seed');
  const hash = values.map(([name, value]) => `${name}\0${value}\n`).join('');
  return {
    $comment: CARD_COMMENT,
    starter: 'acme/app-starter',
    kit: 'acme/kit',
    tag,
    commit: fx.fakeCommit(tag),
    releaseHash: `sha256:${createHash('sha256').update(hash).digest('hex')}`,
    kitFiles: Object.fromEntries(ofKit),
    seedFiles: Object.fromEntries(ofSeed),
  };
}

const entryOfFile = ({ text, exec }: File): AppEntry => (exec === true ? { text: text.toString(), exec } : text);

export function release(tag: string, files: Files): Built {
  const classes = classesFile(files);
  const all: Files = { ...files, '.kit/classes.json': classes.file };
  const data = cardOf(tag, all);
  const card = fx.cardJson(data);
  const released = Object.entries(all).map(([name, file]) => [name, entryOfFile(file)] as const);
  const entries: Entries = { ...Object.fromEntries(released), [fx.CARD]: card };
  return {
    ...tree(entries),
    tag,
    card,
    classes: new Map(Object.entries(all).map(([name, { cls }]) => [name, cls])),
    appMayAdd: classes.appMayAdd,
    entries,
    data,
  };
}

export const PACKAGE = {
  name: 'app',
  private: true,
  description: 'The app.',
  engines: { node: '>=26' },
  sideEffects: ['**/*.css'],
  scripts: {
    dev: 'node scripts/dev.mjs',
    lint: 'eslint .',
    'check:flow': 'vite build --mode flow',
    'check:hook': 'vite build --mode hook',
  },
  dependencies: { 'better-auth': '1.7.30', 'kit-ten': '0.1.0', zod: '4.6.7' },
  devDependencies: { '@playwright/test': '1.66.1', typescript: '~6.0.3' },
};

export const WORKSPACE = `# Settings of pnpm.
packages:
  - "."

# New versions only after 7 days.
minimumReleaseAge: 10080
trustPolicy: no-downgrade
# Exceptions per exact version.
trustPolicyExclude:
  - semver@6.3.1
strictDepBuilds: true
allowBuilds:
  lefthook: false
enableGlobalVirtualStore: false
`;

export const OSV = `# Exceptions for osv-scanner.

[[IgnoredVulns]]
id = "GHSA-aaaa-bbbb-cccc"
ignoreUntil = 2027-01-31T00:00:00Z
reason = "A reason of the kit."
`;

export const checkRow = (context: string, id = 15368): string =>
  `{ "context": "${context}", "integration_id": ${String(id)} }`;

/** A ruleset in the layout of the kit: one line per required check. */
export const ruleset = (rows: readonly string[]): string => `{
  "name": "main",
  "rules": [
    { "type": "deletion" },
    {
      "type": "required_status_checks",
      "parameters": {
        "strict_required_status_checks_policy": false,
        "required_status_checks": [
${rows.map((row) => `          ${row}`).join(',\n')}
        ]
      }
    }
  ]
}
`;

export const KIT_ROWS = ['lint', 'typecheck', 'check:kit'].map((name) => checkRow(name));
export const RULESET = ruleset(KIT_ROWS);

export const HOOKS = 'pre-push:\n  jobs:\n    - name: hook\n      run: pnpm run check:hook\n';
export const workflow = (...commands: string[]): string =>
  `name: kit\njobs:\n  flow:\n    steps:\n${commands.map((command) => `      - run: ${command}\n`).join('')}`;

export const adopted = (...names: string[]): string =>
  fx.cardJson({ adopted: names.map((name) => ({ name, sha256: valueOf(name) })) });

/** A release with every generated file of the table, the four shared files and what check:kit needs. */
export const base = (): Files => ({
  '.github/workflows/kit.yml': kit(workflow('pnpm check:flow')),
  'lefthook.yml': kit(HOOKS),
  '.kit/adopted-extensions.json': kit(adopted()),
  'docs/kit-note.md': kit('note of the kit\n'),
  'src/core/web/thing.ts': kit('export const thing = 1;\n'),
  'src/shared/roles.ts': seed('roles\n'),
  [fx.CORE_SCHEMA]: generated('core schema\n'),
  'src/api/db/schema.ts': generated('app schema\n'),
  'db/schema.snapshot.sql': generated('-- snapshot\n'),
  'pnpm-lock.yaml': generated('lock\n'),
  'src/web/routeTree.gen.ts': generated('routes\n'),
  'package.json': shared(fx.plain(PACKAGE)),
  'pnpm-workspace.yaml': shared(WORKSPACE),
  'osv-scanner.toml': shared(OSV),
  '.github/ruleset.json': shared(RULESET),
});

/** The app born from `old`, with these changes; its card is that of `origin/main`. */
export function appTree(old: Built, changes: Changes, mainCard: string): Tree {
  const all: Changes = { ...old.entries, [fx.CARD]: mainCard, ...changes };
  return tree(
    Object.fromEntries(Object.entries(all).flatMap(([name, entry]) => (entry === undefined ? [] : [[name, entry]]))),
  );
}

export interface Scene {
  plan: Plan;
  old: Built;
  next: Built;
  mainCard: string;
}

export interface Setup {
  old?: Files;
  next?: Files;
  app?: Changes;
  /** Birth hashes on `origin/main` other than those of the old release. */
  born?: Record<string, string>;
}

export function scene({ old = base(), next = base(), app = {}, born = {} }: Setup): Scene {
  const from = release(OLD, old);
  const to = release(NEW, next);
  const mainCard = fx.cardJson({ ...from.data, seedFiles: { ...from.data.seedFiles, ...born } });
  const plan = planUpdate({ old: from, next: to, app: appTree(from, app, mainCard), mainCard });
  return { plan, old: from, next: to, mainCard };
}

export type Action = Plan['actions'][number];
export type Block = Plan['blocks'][number];
export type Note = Plan['notes'][number];
type Why = Action['why'];

export interface Expected {
  writes?: readonly (readonly [string, Why])[];
  deletes?: readonly string[];
  /** Merged shared files with their whole text. */
  texts?: readonly (readonly [string, string])[];
  blocks?: readonly Block[];
  notes?: readonly Note[];
  seeds?: readonly string[];
  /** Whether the two schema files have to be made again. */
  schema?: boolean;
}

const SCHEMA_COMMAND =
  'pnpm db:generate; without docker: commit, push, open the PR, and run pnpm schema:from-ci after a red check:snapshot';

export const made = (schema = false): Plan['generated'] => [
  ...(schema ? [{ files: ['db/schema.snapshot.sql', 'src/api/db/schema.ts'], command: SCHEMA_COMMAND }] : []),
  { files: ['pnpm-lock.yaml'], command: 'pnpm install' },
  { files: ['src/web/routeTree.gen.ts'], command: 'pnpm exec vite build' },
];

export function written(next: Built, file: string, why: Why): Action {
  const entry = next.files.get(file);
  if (entry === undefined) throw new Error(`no ${file} in the new release`);
  return { path: file, why, do: 'write', mode: entry.mode, oid: entry.oid };
}

const byPath = (one: { path: string }, other: { path: string }): number => (one.path < other.path ? -1 : 1);

/** The card that the app must get: that of the new release, a seed file of `main` keeping its birth hash. */
export const cardAction = ({ next, mainCard }: Pick<Scene, 'next' | 'mainCard'>): Action => ({
  path: fx.CARD,
  why: 'card',
  do: 'text',
  text: fx.cardJson(fx.appCard(next.data, fx.parseCard(mainCard))),
});

/** The whole plan: the card always, `.kit/classes.json` when the releases differ there, deletes before writes. */
export function planned(at: Scene, expected: Expected): Plan {
  const { writes = [], deletes = [], texts = [], blocks = [], notes = [], seeds = [], schema = false } = expected;
  const classes = at.old.read('.kit/classes.json') === at.next.read('.kit/classes.json') ? [] : ['.kit/classes.json'];
  const written_ = [
    ...classes.map((file) => written(at.next, file, 'replaced')),
    cardAction(at),
    ...writes.map(([file, why]) => written(at.next, file, why)),
    ...texts.map(([file, text]): Action => ({ path: file, why: 'merged', do: 'text', text })),
  ].sort(byPath);
  const removed = deletes.map((file): Action => ({ path: file, why: 'dropped', do: 'delete' })).sort(byPath);
  return {
    from: OLD,
    to: NEW,
    actions: [...removed, ...written_],
    blocks: [...blocks],
    notes: grouped(notes),
    seeds: [...seeds],
    generated: made(schema),
  };
}

/** Notes of one path have no order in the spec, and whether a quoted line keeps its indentation is not said either. */
export function grouped(notes: readonly Note[]): Note[] {
  const paths = [...new Set(notes.map((note) => note.path))];
  return paths.flatMap((file) =>
    notes
      .filter((note) => note.path === file)
      .map((note) => ({ path: file, line: note.line.replace(/ {2,}/g, ' ') }))
      .sort((one, other) => (one.line < other.line ? -1 : 1)),
  );
}

/** The plan as compared: the commands without Markdown backticks. */
export const seen = ({ plan }: Scene): Plan => ({
  ...plan,
  notes: grouped(plan.notes),
  generated: plan.generated.map(({ files, command }) => ({ files, command: command.replaceAll('`', '') })),
});

export function merged(file: string, { old, next, app }: { old: Files; next: Files; app: Changes }) {
  const from = release(OLD, old);
  const trees = { old: from, next: release(NEW, next), app: appTree(from, app, from.card) };
  const { text, notes, blocks } = mergeShared(file, trees);
  return { text, notes: grouped(notes), blocks };
}

export const edited = (file: string): Block => ({
  path: file,
  why: 'edited',
  line: `${file}: a file of the kit, and not as ${OLD} has it. Put it back, and your own change in a file of your own. Does the kit lack something: report it as a kit lesson and wait for a release that has it.`,
});
export const migration = (file: string): Block => ({
  path: file,
  why: 'migration',
  line: `${file}: ${NEW} changes or drops a migration that may have run in this app. Wait for a newer kit release and report it as a kit lesson.`,
});
export const taken = (file: string, of: string = file): Block => ({
  path: file,
  why: 'taken',
  line: `${file}: the kit adds this file, and this app has ${of} there. Rename yours first.`,
});
export const takenOver = (file: string): Block => ({
  path: file,
  why: 'taken over',
  line: `${file}: was yours and becomes the kit's, and you changed it. Move your change to a file of your own and put this one back as ${OLD} has it.`,
});
export const otherClass = (file: string, from: string, to: string): Block => ({
  path: file,
  why: 'other class',
  line: `${file}: goes from ${from} to ${to} in this update, and yours is not as ${OLD} has it. Report it as a kit lesson and wait for a newer release.`,
});
export const both = (what: string): Block => ({
  path: 'package.json',
  why: 'both',
  line: `package.json: you and the kit both changed ${what}. Put back what ${OLD} has there, or take it out when that has nothing. Make your change again after the update.`,
});
/** A line of check:kit of the new release, typed out by the case. */
export const checkKit = (file: string, problem: string): Block => ({
  path: file,
  why: 'check:kit',
  line: `${file}: ${problem}`,
});
export const note = (file: string, text: string): Note => ({ path: file, line: `${file}: ${text}` });

/** Rows of a table as the name for the title and the whole row: a case takes at most three parameters. */
export const titled = <const R extends readonly unknown[]>(rows: readonly R[]) =>
  rows.map((row): [R[0], R] => [row[0], row]);
/** As titled(), for a title with two names. */
export const titled2 = <const R extends readonly unknown[]>(rows: readonly R[]) =>
  rows.map((row): [R[0], R[1], R] => [row[0], row[1], row]);

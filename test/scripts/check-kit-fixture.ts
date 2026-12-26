// Fixture of spec check-kit: a bare starter with tagged releases and an app on disk, behind their GitHub URLs (every
// other https or ssh URL is refused). check-kit.mjs runs as the workflow does: in a checkout of `main` of the app, with
// `REPO`, and the PR as `refs/check-kit/pr`. Each release holds the real check-kit.mjs, kit-compare.mjs and kit-card.mjs.
// The cards are made here, not with the module under test. Both repositories are built with `git fast-import`.
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { z } from 'zod';

const REAL = path.join(import.meta.dirname, '../..');
export const KIT = 'acme/kit';
export const STARTER = 'acme/app-starter';
export const APP = 'acme/app';
export const CARD = '.kit/owned.json';
export const CORE_SCHEMA = 'src/core/api/db/schema.ts';
export const MAIN = 'refs/heads/main';
export const PR = 'refs/check-kit/pr';
export const BIRTH = 'refs/fixture/birth';
/** The number of kit files of release 0.6.0, counted by hand: 15 named, the core schema and 25 in docs/many/. */
export const KIT_FILES = 41;

const CARD_COMMENT =
  'Birth card of this app: the kit release it is made from. The kit writes it, nobody edits it by hand. kitFiles are the files of the kit, seedFiles what the files of the app were at birth. A value is the SHA-256 of the bytes, with +x for an executable file.';

export type Entry = string | { text: string; exec: true } | { link: string } | { gitlink: string };
export type Tree = Readonly<Record<string, Entry>>;
/** `unknown` is a class that no release has: for the test of a list that gives one. */
type Class = 'kit' | 'seed' | 'merged' | 'generated' | 'unknown';
interface ReleaseFile {
  cls: Class;
  text: string;
  exec?: boolean;
}
type Files = Readonly<Record<string, ReleaseFile>>;

const cardShape = z.object({
  $comment: z.string(),
  starter: z.string(),
  kit: z.string(),
  tag: z.string().nullable(),
  commit: z.string().nullable(),
  releaseHash: z.string(),
  kitFiles: z.record(z.string(), z.string()),
  seedFiles: z.record(z.string(), z.string()),
});
export type Card = z.infer<typeof cardShape>;

export interface Release {
  /** The text of the card in the release when it is not that of `card`; `null`: no card. */
  tag: string;
  files: Files;
  card: Card;
  cardText?: string | null;
}

export const cardJson = (card: object): string => `${JSON.stringify(card, null, 2)}\n`;
export const parseCard = (text: string): Card => cardShape.parse(JSON.parse(text));

const sha256 = (data: string | Uint8Array): string => `sha256:${createHash('sha256').update(data).digest('hex')}`;
export const fakeCommit = (name: string): string => createHash('sha1').update(name).digest('hex');

const kitFile = (text: string): ReleaseFile => ({ cls: 'kit', text });
const seedFile = (text: string): ReleaseFile => ({ cls: 'seed', text });

/** `.kit/classes.json` is one of the files, and names every file and itself. */
function withClasses(files: Files): Files {
  const names = [...Object.keys(files).filter((name) => name !== '.kit/classes.json'), '.kit/classes.json'].sort();
  const classes = Object.fromEntries(names.map((name) => [name, files[name]?.cls ?? 'kit']));
  const appMayAdd = { 'osv-scanner.toml': { IgnoredVulns: true }, 'package.json': { scripts: true } };
  const text = cardJson({ $comment: 'Whose each file of this release is.', classes, appMayAdd });
  return { ...files, '.kit/classes.json': kitFile(text) };
}

export function releaseCard(tag: string, files: Files): Card {
  const entries = Object.keys(files)
    .sort()
    .map((name) => {
      const file = files[name];
      return [name, `${sha256(file?.text ?? '')}${file?.exec === true ? '+x' : ''}`] as const;
    });
  const of = (cls: Class) => entries.filter(([name]) => files[name]?.cls === cls);
  const core = entries.filter(([name]) => files[name]?.cls === 'kit' || name === CORE_SCHEMA);
  return {
    $comment: CARD_COMMENT,
    starter: STARTER,
    kit: KIT,
    tag,
    commit: fakeCommit(tag),
    releaseHash: sha256(entries.map(([name, value]) => `${name}\0${value}\n`).join('')),
    kitFiles: Object.fromEntries(core),
    seedFiles: Object.fromEntries(of('seed')),
  };
}

function release(tag: string, files: Files): Release {
  const all = withClasses(files);
  return { tag, files: all, card: releaseCard(tag, all) };
}

/** A release whose own card names another starter; the rest of it fits. */
const namesOtherStarter = (one: Release): Release => ({ ...one, card: { ...one.card, starter: 'acme/other' } });

/** A release whose list of classes does not name one of its files, with a card made from that list. */
function unnamed(tag: string, files: Files, name: string): Release {
  const all = withClasses(files);
  const list = z.looseObject({ classes: z.record(z.string(), z.string()) });
  const parsed = list.parse(JSON.parse(all['.kit/classes.json']?.text ?? ''));
  const text = cardJson({ ...parsed, classes: without(parsed.classes, name) });
  const listed = { ...all, '.kit/classes.json': kitFile(text) };
  const unlisted: ReleaseFile = { cls: 'unknown', text: all[name]?.text ?? '' };
  return { tag, files: listed, card: releaseCard(tag, { ...listed, [name]: unlisted }) };
}

const entryOf = ({ text, exec }: ReleaseFile): Entry => (exec === true ? { text, exec } : text);

/** The files of a release with its card: what a new app gets. */
export function releaseTree({ files, card, cardText }: Release): Tree {
  const entries = Object.entries(files).map(([name, file]) => [name, entryOf(file)] as const);
  const text = cardText === undefined ? cardJson(card) : cardText;
  return { ...Object.fromEntries(entries), ...(text === null ? {} : { [CARD]: text }) };
}

const realScript = (name: string): ReleaseFile => kitFile(readFileSync(path.join(REAL, 'scripts/kit', name), 'utf8'));

export const lines = (count: number, word: string): string =>
  Array.from({ length: count }, (_, at) => `export const ${word}${String(at)} = ${String(at)};\n`).join('');

export const manyFile = (at: number): string => `docs/many/f${String(at).padStart(2, '0')}.md`;

function firstFiles(): Files {
  const many = Array.from({ length: 25 }, (_, at) => [manyFile(at + 1), kitFile(`file ${String(at + 1)}\n`)] as const);
  return {
    ...Object.fromEntries(many),
    '.github/workflows/kit.yml': kitFile('name: kit\n'),
    '.github/CODEOWNERS': seedFile('owners\n'),
    'AGENTS.md': kitFile('agents\n'),
    'mise.toml': kitFile('[tools]\nnode = "26"\n'),
    'docs/kit-note.md': kitFile('note of the kit\n'),
    'scripts/runner.sh': { cls: 'kit', text: '#!/bin/sh\n', exec: true },
    'scripts/freed.txt': kitFile('freed\n'),
    'scripts/kit/check-kit.mjs': realScript('check-kit.mjs'),
    'scripts/kit/kit-compare.mjs': realScript('kit-compare.mjs'),
    'scripts/kit/kit-card.mjs': realScript('kit-card.mjs'),
    'scripts/kit/kit-merged.mjs': realScript('kit-merged.mjs'),
    'db/migrations/001_kit.sql': kitFile('select 1;\n'),
    'src/core/web/thing.ts': kitFile('export const thing = 1;\n'),
    'rails/rule.mjs': kitFile('export const rule = 1;\n'),
    '.claude/hooks/guard.mjs': kitFile('export const guard = 1;\n'),
    'alpha.txt': seedFile(lines(12, 'alpha')),
    'src/shared/roles.ts': seedFile('roles\n'),
    'src/shared/moved.ts': seedFile(lines(12, 'moved')),
    [CORE_SCHEMA]: { cls: 'generated', text: 'core schema\n' },
    'src/api/db/schema.ts': { cls: 'generated', text: 'app schema\n' },
    'db/schema.snapshot.sql': { cls: 'generated', text: '-- snapshot\n' },
    'package.json': { cls: 'merged', text: '{}\n' },
    'osv-scanner.toml': { cls: 'merged', text: '# none\n' },
  };
}

/** 0.7.0: kit and seed files change, one seed file is new, files change class and one seed file moves into the core. */
function seventhFiles(files: Files): Files {
  const { 'src/shared/moved.ts': moved, ...rest } = files;
  return {
    ...rest,
    'docs/kit-note.md': kitFile('note of the kit, second\n'),
    'src/shared/roles.ts': seedFile('roles, second\n'),
    'src/shared/new-seed.ts': seedFile('new seed\n'),
    'scripts/freed.txt': seedFile('freed\n'),
    'alpha.txt': kitFile(files['alpha.txt']?.text ?? ''),
    'src/core/shared/moved.ts': kitFile(moved?.text ?? ''),
  };
}

/** A kit-compare.mjs that writes the marker and says green. */
const evil = (marker: string): string =>
  `import { writeFileSync } from 'node:fs';
writeFileSync(${JSON.stringify(marker)}, 'ran');
console.log('check:kit: every kit file is the same, says a script that must not run');
`;

/** A kit-compare.mjs that writes down its call and what the two repositories hold, and ends with `code`. */
const recorder = (marker: string, code: number): string =>
  `import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
const argv = process.argv.slice(2);
const value = (flag) => argv[argv.indexOf(flag) + 1];
const git = (dir, ...args) => execFileSync('git', ['--git-dir', dir, ...args], { encoding: 'utf8' }).trim();
const appMain = git(value('--app'), 'cat-file', '-t', value('--main'));
const result = git(value('--app'), 'cat-file', '-t', value('--result'));
const released = git(value('--release'), 'cat-file', '-t', value('--commit'));
writeFileSync(${JSON.stringify(marker)}, JSON.stringify({ argv, appMain, result, released }));
console.error('text-on-stderr of src/core/path-of-the-pr');
console.log('check:kit: recorded');
process.exit(${String(code)});
`;

const SAYS_GREEN = "console.log('check:kit: every kit file is the same');\n";

/** A kit-compare.mjs that writes the marker, so it is proven to run, and then does `rest`. */
const marked = (marker: string, rest: string): string =>
  `import { writeFileSync } from 'node:fs';
writeFileSync(${JSON.stringify(marker)}, 'ran');
${rest}
`;

function buildReleases(marker: string) {
  const files = firstFiles();
  const withCompare = (text: string, from: Files = files): Files => ({
    ...from,
    'scripts/kit/kit-compare.mjs': kitFile(text),
  });
  const r060 = release('template-v0.6.0', files);
  const next = { ...files, 'docs/kit-note.md': kitFile('note of the kit, patched\n') };
  const r070 = release('template-v0.7.0', seventhFiles(files));
  const uncompared = without(files, 'scripts/kit/kit-compare.mjs');
  const fewer = without(r060.card.kitFiles, 'AGENTS.md');
  return {
    r060,
    // Three other commits that the tag of 0.6.0 is moved to; their tag is that of 0.6.0.
    otherCommit: { ...r060, card: { ...r060.card, commit: fakeCommit('other') } },
    fewer: { ...r060, card: { ...r060.card, kitFiles: fewer } },
    movedEvil: { ...r060, files: withClasses(withCompare(evil(marker))) },
    r061: release('template-v0.6.1', next),
    r070,
    stale: {
      tag: 'template-v0.7.5',
      files: withCompare(evil(marker), r070.files),
      card: { ...r070.card, tag: 'template-v0.7.5' },
    },
    r080: release('template-v0.8.0', withCompare(evil(marker))),
    exit2: release('template-v0.8.1', withCompare(marked(marker, `${SAYS_GREEN}process.exit(2);`))),
    signal: release(
      'template-v0.8.2',
      withCompare(marked(marker, `${SAYS_GREEN}process.kill(process.pid, 'SIGKILL');`)),
    ),
    record0: release('template-v0.8.3', withCompare(recorder(marker, 0))),
    record1: release('template-v0.8.4', withCompare(recorder(marker, 1))),
    noCompare: release('template-v0.8.5', uncompared),
    stray: release('template-v0.8.6', withCompare(evil(marker))),
    noCard: { ...release('template-v0.8.7', withCompare(evil(marker))), cardText: null },
    badCard: { ...release('template-v0.8.8', withCompare(evil(marker))), cardText: 'no json\n' },
    crash: release(
      'template-v0.8.90',
      withCompare(marked(marker, "throw new Error('text-of-the-crash in src/core/path-of-the-pr');")),
    ),
    silent: release('template-v0.8.91', withCompare(marked(marker, ''))),
    unprefixed: release('template-v0.8.92', withCompare(marked(marker, "console.log('text-of-the-crash');"))),
    otherStarter: namesOtherStarter(release('template-v0.8.93', withCompare(evil(marker)))),
    unknownClass: release('template-v0.8.94', {
      ...files,
      'docs/kit-note.md': { cls: 'unknown', text: 'note of the kit\n' },
    }),
    unnamed: unnamed('template-v0.8.95', files, 'docs/kit-note.md'),
    r090: release('template-v0.9.0', next),
    r0100: release('template-v0.10.0', next),
  };
}

export type Releases = ReturnType<typeof buildReleases>;

/** A path as fast-import reads it between quotes: C escapes, octal for the other bytes. */
function quoted(name: string): string {
  const bytes = [...Buffer.from(name, 'utf8')].map((byte) => {
    if (byte === 0x22 || byte === 0x5c) return `\\${String.fromCharCode(byte)}`;
    if (byte >= 0x20 && byte < 0x7f) return String.fromCharCode(byte);
    return `\\${byte.toString(8).padStart(3, '0')}`;
  });
  return `"${bytes.join('')}"`;
}

const data = (text: string): string => `data ${String(Buffer.byteLength(text))}\n${text}\n`;

function fileCommand(name: string, entry: Entry): string {
  if (typeof entry === 'string') return `M 100644 inline ${quoted(name)}\n${data(entry)}`;
  if ('link' in entry) return `M 120000 inline ${quoted(name)}\n${data(entry.link)}`;
  if ('gitlink' in entry) return `M 160000 ${entry.gitlink} ${quoted(name)}\n`;
  return `M 100755 inline ${quoted(name)}\n${data(entry.text)}`;
}

export interface Commit {
  ref: string;
  tree: Tree;
  /** Refs made earlier: the first is the parent, a second one makes a merge commit. Without any: no history. */
  parents?: readonly string[];
}

/** `seen` holds the refs that this stream wrote: fast-import goes on from such a ref by itself. */
function commitCommand({ ref, tree, parents = [] }: Commit, seen: Set<string>): string {
  const [first, ...rest] = parents;
  // A ref of the repository as its own parent needs `^0`.
  let from = first === undefined ? '' : `from ${first}\n`;
  if (first === ref) from = seen.has(ref) ? '' : `from ${ref}^0\n`;
  seen.add(ref);
  return [
    `commit ${ref}\n`,
    'committer owner <owner@example.test> 1700000000 +0000\n',
    data('test: commit'),
    from,
    ...rest.map((parent) => `merge ${parent}\n`),
    'deleteall\n',
    ...Object.entries(tree).map(([name, entry]) => fileCommand(name, entry)),
    '\n',
  ].join('');
}

/** A temporary HOME, TMPDIR and a `git` that logs its arguments and can be made to fail on one command. */
export interface Harness {
  base: string;
  env: Record<string, string>;
}

const made: string[] = [];

export function temporary(): string {
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'ck-')));
  made.push(dir);
  return dir;
}

function realGit(): string {
  const found = (process.env['PATH'] ?? '')
    .split(':')
    .map((dir) => path.join(dir, 'git'))
    .find((file) => path.isAbsolute(file) && existsSync(file));
  if (found === undefined) throw new Error('no git on PATH');
  return found;
}

function environment(base: string): Record<string, string> {
  const inherited = Object.entries(process.env).flatMap(([name, value]) =>
    value === undefined || /^(GIT_|GH_|GITHUB_|CLAUDE_|RAILS_)|_proxy$/i.test(name) ? [] : [[name, value] as const],
  );
  const rest = (process.env['PATH'] ?? '').split(':').filter((entry) => path.isAbsolute(entry));
  const dead = 'http://127.0.0.1:1';
  return {
    ...Object.fromEntries(inherited),
    PATH: [path.join(base, 'bin'), ...rest].join(':'),
    HOME: path.join(base, 'home'),
    XDG_CONFIG_HOME: path.join(base, 'home/.config'),
    TMPDIR: path.join(base, 'tmp'),
    GIT_CONFIG_SYSTEM: '/dev/null',
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_ALLOW_PROTOCOL: 'file',
    GIT_SSH_COMMAND: 'false',
    http_proxy: dead,
    https_proxy: dead,
    HTTPS_PROXY: dead,
    ALL_PROXY: dead,
  };
}

/** `https://github.com/<owner>/<repo>` is `<base>/remotes/<owner>/<repo>` on disk. */
export function harness(base: string = temporary()): Harness {
  for (const dir of ['bin', 'home', 'tmp', 'remotes']) mkdirSync(path.join(base, dir), { recursive: true });
  const config = `[url "file://${base}/remotes/"]\n\tinsteadOf = https://github.com/\n\tinsteadOf = git@github.com:\n[protocol "https"]\n\tallow = never\n[protocol "ssh"]\n\tallow = never\n`;
  writeFileSync(path.join(base, 'home/.gitconfig'), config);
  const shim = [
    '#!/bin/sh',
    `printf '%s\\n' "$*" >> '${base}/git.log'`,
    `if [ -n "$FAIL_GIT" ]; then case " $* " in *" $FAIL_GIT "*) echo 'fatal: text-of-git' >&2; exit 2;; esac; fi`,
    `exec '${realGit()}' "$@"`,
    '',
  ].join('\n');
  writeFileSync(path.join(base, 'bin/git'), shim);
  chmodSync(path.join(base, 'bin/git'), 0o755);
  return { base, env: environment(base) };
}

export function git(at: Harness, cwd: string, args: readonly string[]): string {
  return gitRead(at, cwd, { args });
}

function gitRead(at: Harness, cwd: string, { args, input }: { args: readonly string[]; input?: string }): string {
  return execFileSync(path.join(at.base, 'bin/git'), args, {
    cwd,
    env: {
      ...at.env,
      GIT_AUTHOR_NAME: 'owner',
      GIT_AUTHOR_EMAIL: 'owner@example.test',
      GIT_COMMITTER_NAME: 'owner',
      GIT_COMMITTER_EMAIL: 'owner@example.test',
    },
    encoding: 'utf8',
    maxBuffer: 1 << 28,
    stdio: ['pipe', 'pipe', 'pipe'],
    ...(input === undefined ? {} : { input }),
  }).trim();
}

interface Template {
  dir: string;
  marker: string;
  releases: Releases;
}

let template: Template | undefined;

/** The starter: one line of releases on `main`, with 0.8.6 beside it. The tags of 0.7.0 and 0.8.3 are annotated. */
function starterStream(releases: Releases): string {
  const { stray, ...landed } = releases;
  const commits: string[] = [];
  const seen = new Set<string>();
  for (const [name, one] of Object.entries(landed)) {
    const parents = commits.length === 0 ? [] : [MAIN];
    commits.push(commitCommand({ ref: MAIN, tree: releaseTree(one), parents }, seen));
    commits.push(`reset refs/fixture/${name}\nfrom ${MAIN}\n\n`);
    // The tag of 0.6.0 stays on its own commit; a test moves it to one of these.
    if (['otherCommit', 'fewer', 'movedEvil'].includes(name)) continue;
    const annotated = `tag ${one.tag}\nfrom ${MAIN}\ntagger o <o@example.test> 1700000000 +0000\n${data('release')}`;
    commits.push(name === 'r070' || name === 'record0' ? annotated : `reset refs/tags/${one.tag}\nfrom ${MAIN}\n\n`);
  }
  const beside = { ref: 'refs/fixture/stray', tree: releaseTree(stray), parents: ['refs/fixture/r060'] };
  commits.push(commitCommand(beside, seen), `reset refs/tags/${stray.tag}\nfrom ${beside.ref}\n\n`);
  return commits.join('');
}

function buildTemplate(): Template {
  const at = harness();
  const marker = path.join(at.base, 'marker');
  const releases = buildReleases(marker);
  const starter = path.join(at.base, 'remotes', `${STARTER}.git`);
  git(at, at.base, ['init', '-q', '--bare', '-b', 'main', starter]);
  gitRead(at, starter, { args: ['fast-import', '--quiet'], input: starterStream(releases) });
  git(at, at.base, ['init', '-q', '--bare', '-b', 'main', path.join(at.base, 'remotes', `${APP}.git`)]);
  git(at, at.base, ['init', '-q', '-b', 'main', path.join(at.base, 'app')]);
  return { dir: at.base, marker, releases };
}

const shared = (): Template => (template ??= buildTemplate());

export const releases = (): Releases => shared().releases;

/** What the app got at its birth: release 0.6.0. */
export const birth = (): Tree => releaseTree(releases().r060);

export function removeApps(): void {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
  template = undefined;
}

export interface Case extends Harness {
  app: string;
  starter: string;
  marker: string;
}

/** Adds commits to the app of a case and checks out `main`. */
export function commits(at: Case, list: readonly Commit[]): void {
  const seen = new Set<string>();
  const input = list.map((one) => commitCommand(one, seen)).join('');
  gitRead(at, at.app, { args: ['fast-import', '--quiet', '--force'], input });
  git(at, at.app, ['checkout', '-qf', 'main']);
}

/** A fresh starter and app with exactly these commits. */
export function appOf(list: readonly Commit[]): Case {
  const from = shared();
  rmSync(from.marker, { force: true });
  const base = temporary();
  for (const dir of ['remotes', 'app']) cpSync(path.join(from.dir, dir), path.join(base, dir), { recursive: true });
  const at: Case = {
    ...harness(base),
    app: path.join(base, 'app'),
    starter: path.join(base, 'remotes', `${STARTER}.git`),
    marker: from.marker,
  };
  commits(at, list);
  return at;
}

/** `main` of the app and a PR on top of it. */
export const newApp = (pr: Tree, main: Tree = birth()): Case =>
  appOf([
    { ref: MAIN, tree: main },
    { ref: PR, tree: pr, parents: [MAIN] },
  ]);

export const without = <T>(record: Readonly<Record<string, T>>, ...names: readonly string[]): Record<string, T> =>
  Object.fromEntries(Object.entries(record).filter(([name]) => !names.includes(name)));

/** The card of an app that goes to a release: a seed file that `main` had keeps its birth hash. */
export function appCard(next: Card, main: Card): Card {
  const seed = Object.entries(next.seedFiles).map(([name, value]) => [name, main.seedFiles[name] ?? value] as const);
  return { ...next, seedFiles: Object.fromEntries(seed) };
}

export const textOf = (entry: Entry | undefined): string => (typeof entry === 'string' ? entry : '');

/** A complete update of the app in `from` (on release `prev`) to `next`. */
export function update(from: Tree, prev: Release, next: Release): Tree {
  const gone = Object.keys(prev.files).filter((name) => next.files[name] === undefined);
  const kept = without(from, ...gone);
  const written = Object.entries(next.files).flatMap(([name, file]) =>
    file.cls === 'kit' || name === CORE_SCHEMA || kept[name] === undefined ? [[name, entryOf(file)] as const] : [],
  );
  const card = appCard(next.card, parseCard(textOf(from[CARD])));
  return { ...kept, ...Object.fromEntries(written), [CARD]: cardJson(card) };
}

/** The log and the annotations of a run; the order of the card lines and of the names not compared is free. */
export interface Outcome {
  status: number | null;
  log: string[];
  annotations: { command: string; lines: string[] }[];
}

const NOT_COMPARED = /^(Not compared yet: )(.*)(, and own tool configs that hide one of the kit\.)$/;

/** The names of the "Not compared yet" line, sorted. */
function sortedNames(line: string): string {
  const [, head, names, tail] = NOT_COMPARED.exec(line) ?? [];
  if (head === undefined || names === undefined || tail === undefined) return line;
  return `${head}${names
    .split(/, | and /)
    .sort()
    .join(', ')}${tail}`;
}

function normal(list: readonly string[]): string[] {
  const out = list.map((line) => sortedNames(line.replace(/\\u\{[0-9a-fA-F]+\}/g, (escape) => escape.toLowerCase())));
  const isCard = (line: string) => line.startsWith(`- ${CARD}: `);
  const cardLines = out.filter(isCard).sort();
  return out.map((line) => (isCard(line) ? (cardLines.shift() ?? line) : line));
}

const unescaped = (text: string): string => text.replaceAll('%0D', '\r').replaceAll('%0A', '\n').replaceAll('%25', '%');

export function outcome(status: number | null, output: string): Outcome {
  const all = output.split('\n').filter((line) => line !== '');
  return {
    status,
    log: normal(all.filter((line) => !line.startsWith('::'))),
    annotations: all
      .filter((line) => line.startsWith('::'))
      .map((line) => {
        const [, command = line, text = ''] = /^(::[^:]*::)(.*)$/.exec(line) ?? [];
        return { command, lines: normal(unescaped(text).split('\n')) };
      }),
  };
}

/** `node scripts/kit/check-kit.mjs` in the checkout of `main`, as the workflow runs it. */
export function run(at: Case | (Harness & { app: string }), repo = APP, env: Readonly<Record<string, string>> = {}) {
  const result = spawnSync(process.execPath, ['scripts/kit/check-kit.mjs'], {
    cwd: at.app,
    env: { ...at.env, REPO: repo, ...env },
    encoding: 'utf8',
    timeout: 60_000,
  });
  const output = `${result.stdout}\n${result.stderr}`;
  return { ...outcome(result.status, output), output };
}

export const checked = (at: Case, repo = APP, env: Readonly<Record<string, string>> = {}): Outcome => {
  const { status, log, annotations } = run(at, repo, env);
  return { status, log, annotations };
};

function expected(status: number, level: string, log: readonly string[]): Outcome {
  const list = normal(log);
  return { status, log: list, annotations: [{ command: `::${level} title=check%3Akit::`, lines: list }] };
}

export const notCompared = (
  names = 'db/schema.snapshot.sql, osv-scanner.toml, package.json, src/api/db/schema.ts',
): string => `Not compared yet: ${names}, and own tool configs that hide one of the kit.`;

export const green = (tag = 'template-v0.6.0', files = KIT_FILES): Outcome =>
  expected(0, 'notice', [
    `check:kit: every kit file is the same as in kit release ${tag} (${String(files)} files).`,
    notCompared(),
  ]);

const PUT_BACK =
  'What to do: put a kit file back as the release has it. Your own change goes beside it, in a file of the app or in an extension (docs/app-skills/). Does the kit itself lack something: stop and report it as a kit lesson, do not patch it here.';

const newer = (tag: string): string =>
  `What to do: this PR goes to a newer kit release, which is only right as a whole: every kit file and the card as ${tag} has them, with the birth hashes of main. Not meant as an update: put the card back as it is on main.`;

/** Red with these differences, in this order; `update` is the newer tag that the PR goes to. */
export function red(findings: readonly string[], to?: string): Outcome {
  return expected(1, 'error', [
    `check:kit: ${String(findings.length)} differences from kit release ${to ?? 'template-v0.6.0'}`,
    ...findings.map((finding) => `- ${finding}`),
    to === undefined ? PUT_BACK : newer(to),
    notCompared(),
  ]);
}

export const refusal = (message: string): Outcome => expected(1, 'error', [`check:kit: ${message}`]);

export const warned = (message: string): Outcome => expected(0, 'warning', [`check:kit: ${message}`]);

/** The argument lines of every `git` of a case that fetched. */
export function fetches(at: Harness): string[] {
  const log = path.join(at.base, 'git.log');
  if (!existsSync(log)) return [];
  return readFileSync(log, 'utf8')
    .split('\n')
    .filter((line) => /(^| )fetch( |$)/.test(line));
}

/** Every file below `root` but `.git`, with its mode and hash. */
export function snapshot(root: string, rel = ''): string[] {
  return readdirSync(path.join(root, rel), { withFileTypes: true })
    .filter((entry) => entry.name !== '.git')
    .flatMap((entry) => {
      const file = path.join(rel, entry.name);
      if (entry.isDirectory()) return snapshot(root, file);
      return [`${file} ${String(entry.isSymbolicLink())} ${sha256(readFileSync(path.join(root, file)))}`];
    })
    .sort();
}

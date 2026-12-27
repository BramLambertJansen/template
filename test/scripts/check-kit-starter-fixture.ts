// Fixture of spec check-kit-starter: a small bare kit behind its GitHub URL, with the real assembler and tagged releases,
// and a repository of the starter that holds an assembly of it on `main`. One of both per test file: a case only writes the
// refs `main` and `refs/check-kit/pr`. check-kit.mjs runs as the workflow does, offline, in a checkout of `main`.
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { STARTER } from '../../scripts/kit/kit-card.mjs';
import * as fx from './check-kit-fixture.ts';

const REAL = path.join(import.meta.dirname, '../..');
export { STARTER };
export const KIT = 'acme/kit';
export const ASSEMBLER = 'scripts/kit/starter-assemble.mjs';

/** The assembler and all that it imports, then the check itself: what the small kit takes from this repository. */
const SCRIPTS = [
  'check-kit.mjs',
  'kit-card.mjs',
  'kit-release.mjs',
  'starter-assemble.mjs',
  'starter-error.mjs',
  'starter-extensions.mjs',
  'starter-release-notes.mjs',
  'starter-versions.mjs',
].map((name) => `scripts/kit/${name}`);

const SHIPPED = [
  'scripts/kit/check-kit.mjs',
  'scripts/kit/kit-card.mjs',
  'scripts/kit/kit-release.mjs',
  'README.md',
  'docs/note.md',
  'run.sh',
];
const OWN_KINDS = ['seed.txt', 'gen.txt', 'merged.toml'];

function manifest(files: readonly string[]): string {
  const classes = {
    kit: [{ path: '**', except: OWN_KINDS }],
    seed: ['seed.txt'],
    generated: ['gen.txt'],
    merged: [{ path: 'merged.toml', appMayAdd: ['own'] }],
  };
  return fx.plain({ files, classes });
}

const readReal = (file: string): string => readFileSync(path.join(REAL, file), 'utf8');

function firstKit(): fx.Tree {
  const listed = [...SHIPPED, ...OWN_KINDS, 'old.txt', 'tool.sh', '.gitignore'];
  return {
    ...Object.fromEntries(SCRIPTS.map((file) => [file, readReal(file)])),
    '.claude/gates.json': fx.plain({ template: { repository: KIT } }),
    '.kit/starter.json': manifest(listed),
    '.gitignore': '*.log\n',
    'README.md': 'the starter\n',
    'docs/note.md': 'a note\n',
    'run.sh': { text: '#!/bin/sh\n', exec: true },
    'seed.txt': 'seed\n',
    'gen.txt': 'generated\n',
    'merged.toml': 'own = []\n',
    'old.txt': 'gone in 0.6.0\n',
    'tool.sh': '#!/bin/sh\necho tool\n',
  };
}

/** 0.6.0 over 0.5.0: a file more, one changed, one gone and one that is now executable. */
function secondKit(first: fx.Tree): fx.Tree {
  const listed = [...SHIPPED, ...OWN_KINDS, 'docs/added.md', 'tool.sh', '.gitignore'];
  return {
    ...fx.without(first, 'old.txt'),
    '.kit/starter.json': manifest(listed),
    'docs/added.md': 'added in 0.6.0\n',
    'docs/note.md': 'a note, second\n',
    'tool.sh': { text: fx.textOf(first['tool.sh']), exec: true },
  };
}

/** The files of 0.7.0 that git would rewrite or leave out if the check let it. */
export const AWKWARD = ['docs/crlf.txt', 'docs/ident.txt', 'docs/ignored.log', 'docs/encoded.txt'];

function attributesKit(first: fx.Tree): fx.Tree {
  const listed = [...SHIPPED, ...OWN_KINDS, 'old.txt', 'tool.sh', '.gitignore', '.gitattributes', ...AWKWARD];
  return {
    ...first,
    '.kit/starter.json': manifest(listed),
    // The encoding on one file only: on `*` git would refuse the other files before anything is compared.
    '.gitattributes': '* text eol=crlf ident filter=nope\ndocs/encoded.txt working-tree-encoding=UTF-16LE\n',
    'docs/encoded.txt': 'stored as UTF-8\n',
    'docs/crlf.txt': 'one\r\ntwo\r\n',
    'docs/ident.txt': '$Id$\n',
    'docs/ignored.log': 'named by .gitignore\n',
  };
}

/** An assembler that writes the marker, so it is proven to run, and then does `rest`. */
const marked = (marker: string, rest: string): string =>
  `import { writeFileSync } from 'node:fs';
writeFileSync(${JSON.stringify(marker)}, 'ran');
${rest}
`;

const PRINTS = "console.log('text-of-the-assembler');\nconsole.error('text-of-the-assembler');\n";

/** Writes down its call and what stands around it. */
const recorder = (record: string): string =>
  `import { existsSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
const [script, target, ...rest] = process.argv.slice(1);
const kit = path.join(path.dirname(script), '../..');
writeFileSync(${JSON.stringify(record)}, JSON.stringify({
  script, target, rest, env: Object.keys(process.env),
  inTarget: existsSync(target) ? readdirSync(target) : null,
  inKit: readdirSync(kit).sort(),
}));
process.exit(1);
`;

/** The releases whose assembler is not the real one, each with its tag. */
function trustKits(first: fx.Tree, { marker, record }: { marker: string; record: string }) {
  const withAssembler = (text: string): fx.Tree => ({ ...first, [ASSEMBLER]: text });
  return {
    'template-v0.8.0': withAssembler(marked(marker, 'process.exit(1);')),
    'template-v0.10.0': withAssembler(recorder(record)),
    'template-v0.11.0': withAssembler(marked(marker, `${PRINTS}process.exit(1);`)),
    'template-v0.12.0': withAssembler(marked(marker, `${PRINTS}process.exit(2);`)),
    'template-v0.13.0': withAssembler(marked(marker, `${PRINTS}process.kill(process.pid, 'SIGKILL');`)),
    'template-v0.14.0': fx.without(first, ASSEMBLER),
  };
}

/** A commit of the marker assembler outside the history of `main` of the kit. */
export const OUTSIDE = 'template-v0.9.0';

function buildKit(at: fx.Case, paths: { marker: string; record: string }) {
  const first = firstKit();
  const releases = {
    'template-v0.5.0': first,
    'template-v0.6.0': secondKit(first),
    'template-v0.7.0': attributesKit(first),
    ...trustKits(first, paths),
  };
  const refOf = (tag: string) => `refs/rel/${tag}`;
  const list = Object.entries(releases).map(([tag, tree], index, all) => {
    const before = all[index - 1];
    return { ref: refOf(tag), tree, parents: before === undefined ? [] : [refOf(before[0])] };
  });
  const last = list.at(-1)?.ref ?? '';
  const beside = { ref: refOf(OUTSIDE), tree: releases['template-v0.8.0'], parents: [refOf('template-v0.5.0')] };
  fx.commits(at, [...list, beside, { ref: fx.MAIN, tree: first, parents: [last] }]);
  for (const tag of [...Object.keys(releases), OUTSIDE]) {
    fx.git(at, at.app, ['update-ref', `refs/tags/${tag}`, refOf(tag)]);
  }
  return releases;
}

const fileOf = (dir: string, name: string): fx.Entry => {
  const file = path.join(dir, name);
  const text = readFileSync(file, 'utf8');
  return (statSync(file).mode & 0o100) === 0 ? text : { text, exec: true };
};

/** The files below `dir` as a tree of the fixture. */
function treeAt(dir: string): fx.Tree {
  const names = readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => path.relative(dir, path.join(entry.parentPath, entry.name)));
  return Object.fromEntries(names.map((name) => [name, fileOf(dir, name)]));
}

/** The assembly of a kit release, made by its assembler with the call of the contract. */
function assemblyOf(base: string, tree: fx.Tree, release: { tag: string; commit: string }): fx.Tree {
  const source = path.join(base, 'kits', release.tag);
  for (const [name, entry] of Object.entries(tree)) {
    const file = path.join(source, name);
    mkdirSync(path.dirname(file), { recursive: true });
    if (typeof entry === 'string') writeFileSync(file, entry);
    else if ('text' in entry) {
      writeFileSync(file, entry.text);
      chmodSync(file, 0o755);
    }
  }
  const out = path.join(base, 'out', release.tag);
  const args = [path.join(source, ASSEMBLER), out, '--tag', release.tag, '--commit', release.commit];
  execFileSync(process.execPath, args, { stdio: 'pipe', env: {} });
  return treeAt(out);
}

function build() {
  const at: fx.Case = { ...fx.harness(), app: '', starter: '', marker: '' };
  at.app = path.join(at.base, 'app');
  const kit = path.join(at.base, 'remotes', `${KIT}.git`);
  const marker = path.join(at.base, 'marker');
  const record = path.join(at.base, 'record.json');
  fx.git(at, at.base, ['init', '-q', '-b', 'main', kit]);
  fx.git(at, at.base, ['init', '-q', '-b', 'main', at.app]);
  const releases = buildKit({ ...at, app: kit }, { marker, record });
  const commitOf = (tag: string) => fx.git(at, kit, ['rev-parse', `${tag}^{commit}`]);
  const assemble = (tag: 'template-v0.5.0' | 'template-v0.6.0' | 'template-v0.7.0') =>
    assemblyOf(at.base, releases[tag], { tag, commit: commitOf(tag) });
  const assemblies = {
    r050: assemble('template-v0.5.0'),
    r060: assemble('template-v0.6.0'),
    r070: assemble('template-v0.7.0'),
  };
  return { at, kit, marker, record, commitOf, assemblies };
}

export type Fixture = ReturnType<typeof build>;

let made: Fixture | undefined;
export const fixture = (): Fixture => (made ??= build());

export function removeFixture(): void {
  fx.removeApps();
  made = undefined;
}

export interface Proposal {
  pr: fx.Tree;
  /** `main` of the starter; without it the assembly of 0.5.0. */
  main?: fx.Tree;
  /** When `main` has moved since the branch of the PR left it. */
  base?: fx.Tree;
}

/** Writes `main` of the starter and the PR, and checks out `main`. */
export function propose({ pr, main = fixture().assemblies.r050, base }: Proposal): void {
  const from = base === undefined ? [] : [{ ref: 'refs/case/base', tree: base }];
  const parents = [base === undefined ? fx.MAIN : 'refs/case/base'];
  const onMain =
    base === undefined ? { ref: fx.MAIN, tree: main } : { ref: fx.MAIN, tree: main, parents: ['refs/case/base'] };
  fx.commits(fixture().at, [...from, onMain, { ref: fx.PR, tree: pr, parents }]);
}

/** One run of the check of `main`, with a clean log of git, no marker and no record. */
export function check(env: Readonly<Record<string, string>> = {}) {
  const { at, marker, record } = fixture();
  for (const file of [marker, record, path.join(at.base, 'git.log')]) rmSync(file, { force: true });
  const { output, ...verdict } = fx.run(at, STARTER, env);
  return { verdict, output };
}

export function judged(proposal: Proposal) {
  propose(proposal);
  return check();
}

/** Moves a tag of the kit to the commit of another one for the run of `body`. */
export function movedTag<T>(tag: string, to: string, body: () => T): T {
  const { at, kit, commitOf } = fixture();
  const before = commitOf(tag);
  fx.git(at, kit, ['update-ref', `refs/tags/${tag}`, commitOf(to)]);
  try {
    return body();
  } finally {
    fx.git(at, kit, ['update-ref', `refs/tags/${tag}`, before]);
  }
}

/** The tree with these fields of its card changed. */
export function withCard(tree: fx.Tree, changes: Partial<fx.Card>): fx.Tree {
  const card = fx.parseCard(fx.textOf(tree[fx.CARD]));
  return { ...tree, [fx.CARD]: fx.cardJson({ ...card, ...changes }) };
}

/** A PR that changes nothing but the tag in the card: all a refusal needs. */
export const toTag = (tag: string): fx.Tree => withCard(fixture().assemblies.r050, { tag });

export function git(args: readonly string[], input = ''): string {
  const { at } = fixture();
  const who = { GIT_AUTHOR_NAME: 'owner', GIT_AUTHOR_EMAIL: 'owner@example.test' };
  const env = { ...at.env, ...who, GIT_COMMITTER_NAME: 'owner', GIT_COMMITTER_EMAIL: 'owner@example.test' };
  const result = spawnSync('git', args, { cwd: at.app, env, input, encoding: 'utf8' });
  if (result.status !== 0) throw new Error(`git ${args.join(' ')}: ${result.stderr}`);
  return result.stdout.trim();
}

const outcomeOf = (status: number, level: string, lines: string[]): fx.Outcome => ({
  status,
  log: lines,
  annotations: [{ command: `::${level} title=check%3Akit::`, lines }],
});

export const green = (tag: string, tree: fx.Tree): fx.Outcome =>
  outcomeOf(0, 'notice', [
    `check:kit: every file is the same as in kit release ${tag} (${String(Object.keys(tree).length)} files).`,
  ]);

const WHAT_TO_DO = `What to do: nobody edits this repository by hand. Close this PR and make the change in ${KIT}: it comes with the next kit release. Is this the release PR itself: see docs/operations/kit-release.md there, "The kit check in the starter".`;

/** Red with these lines, each without the `- `, in this order. */
export const red = (tag: string, findings: readonly string[]): fx.Outcome =>
  outcomeOf(1, 'error', [
    `check:kit: ${String(findings.length)} differences from kit release ${tag}`,
    ...findings.map((finding) => `- ${finding}`),
    WHAT_TO_DO,
  ]);

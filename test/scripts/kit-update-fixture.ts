// Fixture of spec kit-update, PR 1b: releases of its own in a starter behind `https://github.com/` (`insteadOf`), an app
// on disk that runs its launcher as a process, and the two repositories that the update code reads. Each release holds the
// real scripts/kit/ of this repository, but where a test gives it a kit-plan-show.mjs that writes a mark. The cards are
// made by the fixture of PR 1a, with the starter of kit-card.mjs, never by the module under test.
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { closeSync, constants, cpSync, existsSync, fstatSync, lstatSync, mkdirSync, openSync } from 'node:fs';
import { readdirSync, readFileSync, readlinkSync } from 'node:fs';
import path from 'node:path';
import * as fx from './check-kit-fixture.ts';
import * as kp from './kit-plan-fixture.ts';

export const ROOT = path.join(import.meta.dirname, '../..');
export const SCRIPTS = path.join(ROOT, 'scripts/kit');
export const STARTER = 'BramLambertJansen/app-starter';
export const SHOW = 'scripts/kit/kit-plan-show.mjs';
export const MODULES = [
  'kit-card.mjs',
  'kit-compare.mjs',
  'kit-merged.mjs',
  'kit-plan-apply.mjs',
  'kit-plan-read.mjs',
  'kit-plan-shared.mjs',
  'kit-plan-show.mjs',
  'kit-plan.mjs',
  'kit-pr-text.mjs',
  'kit-release.mjs',
  'kit-update.mjs',
];

/** The files of a release of this fixture: those of PR 1a and the update code and launcher of this repository. */
export function files(changes: kp.Files = {}): kp.Files {
  const scripts = MODULES.map(
    (name) => [`scripts/kit/${name}`, kp.kit(readFileSync(path.join(SCRIPTS, name), 'utf8'))] as const,
  );
  return { ...kp.base(), ...Object.fromEntries(scripts), ...changes };
}

export interface Published {
  tag: string;
  entries: kp.Entries;
  data: fx.Card;
}

/** A release whose card names the starter that releases come from. */
export function published(tag: string, of: kp.Files = files()): Published {
  const built = kp.release(tag, of);
  const data = { ...built.data, starter: STARTER };
  return { tag, data, entries: { ...built.entries, [fx.CARD]: fx.cardJson(data) } };
}

/** The release with another card, or none. */
export function withCard(one: Published, card: Partial<fx.Card> | null): Published {
  if (card === null) return { ...one, entries: fx.without<kp.AppEntry>(one.entries, fx.CARD) };
  return { ...one, entries: { ...one.entries, [fx.CARD]: fx.cardJson({ ...one.data, ...card }) } };
}

/** The release hash by hand: each path with its value, in the order of the paths. */
export function hashOf(values: ReadonlyMap<string, string>): string {
  const lines = [...values.keys()].sort().map((name) => `${name}\0${values.get(name) ?? ''}\n`);
  return `sha256:${createHash('sha256').update(lines.join('')).digest('hex')}`;
}

const quoted = (name: string): string => {
  const bytes = [...Buffer.from(name, 'utf8')].map((byte) => {
    if (byte === 0x22 || byte === 0x5c) return `\\${String.fromCharCode(byte)}`;
    if (byte >= 0x20 && byte < 0x7f) return String.fromCharCode(byte);
    return `\\${byte.toString(8).padStart(3, '0')}`;
  });
  return `"${bytes.join('')}"`;
};

const data = (bytes: Buffer): Buffer[] => [Buffer.from(`data ${String(bytes.length)}\n`), bytes, Buffer.from('\n')];

function fileOf(name: string, entry: kp.AppEntry): Buffer[] {
  const inline = (mode: string, bytes: Buffer) => [Buffer.from(`M ${mode} inline ${quoted(name)}\n`), ...data(bytes)];
  if (typeof entry === 'string' || Buffer.isBuffer(entry)) return inline('100644', Buffer.from(entry));
  if ('link' in entry) return inline('120000', Buffer.from(entry.link));
  if ('gitlink' in entry) return [Buffer.from(`M 160000 ${entry.gitlink} ${quoted(name)}\n`)];
  return inline('100755', Buffer.from(entry.text));
}

export interface Commit {
  ref: string;
  entries: kp.Entries;
  /** A ref written earlier; without one a ref goes on from itself, and a new ref has no history. */
  from?: string;
  tag?: string;
}

export function importCommits(gitDir: string, commits: readonly Commit[]): void {
  const stream = commits.flatMap(({ ref, entries, from, tag }) => [
    Buffer.from(`commit ${ref}\ncommitter o <o@example.test> 1700000000 +0000\n`),
    ...data(Buffer.from('test: commit')),
    Buffer.from(`${from === undefined ? '' : `from ${from}\n`}deleteall\n`),
    ...Object.entries(entries).flatMap(([name, entry]) => fileOf(name, entry)),
    Buffer.from(`\n${tag === undefined ? '' : `reset refs/tags/${tag}\nfrom ${ref}\n\n`}`),
  ]);
  // A newer git refuses a name such as git~1 here; a case needs a release that holds it.
  execFileSync('git', ['-c', 'core.protectNTFS=false', '--git-dir', gitDir, 'fast-import', '--quiet'], {
    input: Buffer.concat(stream),
  });
}

export const bare = (dir: string): string => {
  execFileSync('git', ['init', '-q', '--bare', '-b', 'main', dir]);
  return dir;
};

export const revision = (gitDir: string, name: string): string =>
  execFileSync('git', ['--git-dir', gitDir, 'rev-parse', '--verify', name], { encoding: 'utf8' }).trim();

export const starterDir = (base: string, remotes = 'remotes'): string => path.join(base, remotes, `${STARTER}.git`);

/** The starter: one line of releases on `main`, each with its tag. */
export function publish(gitDir: string, releases: readonly Published[]): void {
  importCommits(
    bare(gitDir),
    releases.map(({ tag, entries }) => ({ ref: fx.MAIN, entries, tag })),
  );
}

/** The app born from a release, in `<base>/app`, with `origin/main` and `main` checked out. */
export function appOn(at: fx.Harness, born: Published, own: kp.Entries = {}): void {
  const root = path.join(at.base, 'app');
  execFileSync('git', ['init', '-q', '-b', 'main', root]);
  const gitDir = path.join(root, '.git');
  importCommits(gitDir, [{ ref: fx.MAIN, entries: { ...born.entries, ...own } }]);
  fx.git(at, root, ['reset', '-q', '--hard']);
  fx.git(at, root, ['update-ref', 'refs/remotes/origin/main', 'HEAD']);
}

/** A harness of its own over a copy of the folder that a test file built once. */
export function copied(template: string): fx.Harness {
  const at = fx.harness();
  for (const dir of ['app', 'remotes', 'other']) {
    const from = path.join(template, dir);
    if (existsSync(from)) cpSync(from, path.join(at.base, dir), { recursive: true });
  }
  return at;
}

/** The environment of a run: only the shim and the system folders on PATH. */
export const environment = (at: fx.Harness, more: Record<string, string> = {}): Record<string, string> => ({
  ...at.env,
  PATH: `${at.base}/bin:/usr/bin:/bin`,
  ...more,
});

export interface Ran {
  status: number | null;
  stdout: string;
  stderr: string;
}

export interface How {
  args?: readonly string[];
  env?: Record<string, string>;
  /** The worktree, when it is not `<base>/app`. */
  root?: string;
  /** The working directory, when it is not the worktree. */
  cwd?: string;
}

/** `node scripts/kit/kit-update.mjs` of the app, as `pnpm kit:update` starts it. */
export function update(at: fx.Harness, how: How = {}): Ran {
  const root = how.root ?? path.join(at.base, 'app');
  const args = how.args ?? [kp.NEW];
  const run = spawnSync(process.execPath, [path.join(root, 'scripts/kit/kit-update.mjs'), ...args], {
    cwd: how.cwd ?? root,
    env: environment(at, how.env),
    encoding: 'utf8',
    timeout: 60_000,
  });
  return { status: run.status, stdout: run.stdout, stderr: run.stderr };
}

export const refused = (text: string): Ran => ({
  status: 1,
  stdout: '',
  stderr: `✗ kit:update: ${text} Nothing was written.\n`,
});

export const answered = (status: number, lines: readonly string[]): Ran => ({
  status,
  stdout: `${lines.join('\n')}\n`,
  stderr: '',
});

export const compared = (head: string, main: string): string =>
  `Compared: commit ${head.slice(0, 7)} of this app, with origin/main at ${main.slice(0, 7)} as last fetched. Changes that are not committed do not count.`;

export const ALWAYS = ['- pnpm-lock.yaml: pnpm install', '- src/web/routeTree.gen.ts: pnpm exec vite build'];
export const ONLY_SHOWS = `This only shows the update. To put it on a new branch: pnpm kit:update ${kp.NEW} --apply. The checks of the app run after it.`;
export const WHAT_TO_DO = 'What to do: solve the blocks on this branch, commit, and run this again.';

/** Where a kit-plan-show.mjs of this fixture writes its mark: beside the app, found by its `--app`. */
const MARK_AT = `const argv = process.argv.slice(2);
const value = (flag) => argv[argv.indexOf(flag) + 1];
const mark = path.join(value('--app'), '../..', 'mark');`;

/** A kit-plan-show.mjs that writes down how it is started and says that the update fits. */
export const recorder = (name: string): string =>
  `import { execFileSync } from 'node:child_process';
import { appendFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
${MARK_AT}
const releases = value('--releases');
const type = (flag) => execFileSync('git', ['--git-dir', releases, 'cat-file', '-t', value(flag)], { encoding: 'utf8' }).trim();
const git = execFileSync('git', ['--version'], { encoding: 'utf8' }).slice(0, 11);
const files = readdirSync('.', { recursive: true, withFileTypes: true })
  .filter((one) => !one.isDirectory())
  .map((one) => path.relative(process.cwd(), path.resolve(one.parentPath, one.name)))
  .filter((file) => !path.resolve(file).startsWith(releases + path.sep))
  .sort();
writeFileSync(mark, JSON.stringify({ name: ${JSON.stringify(name)}, argv, env: Object.keys(process.env).sort(),
  path: process.env.PATH, tmpdir: process.env.TMPDIR, cwd: process.cwd(), script: process.argv[1], files, git,
  types: [type('--from'), type('--to')] }));
appendFileSync(mark + '-runs', ${JSON.stringify(`${name}\n`)});
console.log('kit:update: recorded by ' + ${JSON.stringify(name)});
`;

/** A kit-plan-show.mjs that writes its mark, so it is proven to run, and then does `rest`. */
export const marked = (rest: string): string =>
  `import { writeFileSync } from 'node:fs';
import path from 'node:path';
${MARK_AT}
writeFileSync(mark, 'ran');
${rest}
`;

export const markOf = (at: fx.Harness): string | null => {
  const file = path.join(at.base, 'mark');
  return existsSync(file) ? readFileSync(file, 'utf8') : null;
};

/** The mode and the hash of one opened file, so both are of the same one. */
function heldBy(file: string): string {
  const fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    return `${fstatSync(fd).mode.toString(8)} ${createHash('sha256').update(readFileSync(fd)).digest('hex')}`;
  } finally {
    closeSync(fd);
  }
}

/** Every file, folder and symlink below `root`, with its mode and what it holds. */
export function everyFile(root: string, rel = ''): string[] {
  return readdirSync(path.join(root, rel), { withFileTypes: true })
    .sort((one, other) => (one.name < other.name ? -1 : 1))
    .flatMap((entry) => {
      const file = path.join(rel, entry.name);
      const full = path.join(root, file);
      if (entry.isDirectory()) return [`${file}/ ${lstatSync(full).mode.toString(8)}`, ...everyFile(root, file)];
      return [`${file} ${entry.isSymbolicLink() ? `link ${readlinkSync(full)}` : heldBy(full)}`];
    });
}

/** A folder below the harness, made with its parents. */
export function folder(at: fx.Harness, rel: string): string {
  const dir = path.join(at.base, rel);
  mkdirSync(dir, { recursive: true });
  return dir;
}

/** git with an identity, for objects and refs that a test makes by hand. */
export const gitIn = (gitDir: string, args: readonly string[], input?: Buffer): string =>
  execFileSync('git', ['--git-dir', gitDir, ...args], {
    ...(input === undefined ? {} : { input }),
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: 'o',
      GIT_AUTHOR_EMAIL: 'o@example.test',
      GIT_COMMITTER_NAME: 'o',
      GIT_COMMITTER_EMAIL: 'o@example.test',
    },
    encoding: 'utf8',
  }).trim();

/** A tree object written byte for byte, so also with names that git refuses elsewhere. */
function rawTree(dir: string, entries: readonly { mode: string; name: string; oid: string }[]): string {
  const key = (one: { mode: string; name: string }) => Buffer.from(one.mode === '40000' ? `${one.name}/` : one.name);
  const bytes = [...entries]
    .sort((one, other) => Buffer.compare(key(one), key(other)))
    .flatMap(({ mode, name, oid }) => [Buffer.from(`${mode} ${name}\0`), Buffer.from(oid, 'hex')]);
  return gitIn(dir, ['hash-object', '-t', 'tree', '--literally', '-w', '--stdin'], Buffer.concat(bytes));
}

/**
 * Tags a commit on `main` that holds these entries, where the one at `name` (at most one folder deep, the text `x`) is
 * added by hand: git itself would not add such a path.
 */
export function publishWithPath(
  dir: string,
  { tag, entries }: { tag: string; entries: kp.Entries },
  name: string,
): void {
  const plain = `refs/fixture/plain-${tag}`;
  importCommits(dir, [{ ref: plain, entries: fx.without<kp.AppEntry>(entries, name) }]);
  const blob = gitIn(dir, ['hash-object', '-w', '--stdin'], Buffer.from('x\n'));
  const root = gitIn(dir, ['ls-tree', '-z', plain])
    .split('\0')
    .filter(Boolean)
    .map((line) => {
      const [meta = '', file = ''] = line.split('\t');
      const [mode = '', , oid = ''] = meta.split(' ');
      return { mode: mode.replace(/^0/, ''), name: file, oid };
    });
  const [folderName = '', inside] = name.split('/');
  const added =
    inside === undefined
      ? { mode: '100644', name, oid: blob }
      : {
          mode: '40000',
          name: folderName,
          oid: rawTree(dir, [{ mode: '100644', name: inside, oid: blob }]),
        };
  const tree = rawTree(dir, [...root, added]);
  const commit = gitIn(dir, ['commit-tree', tree, '-p', 'refs/heads/main', '-m', tag]);
  gitIn(dir, ['update-ref', 'refs/heads/main', commit]);
  gitIn(dir, ['update-ref', `refs/tags/${tag}`, commit]);
}

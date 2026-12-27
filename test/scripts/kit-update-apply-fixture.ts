// Fixture of spec kit-update-apply (2a), beside that of kit-update: an app with a name for its commits, the releases of an
// update with every kind of action, what is in a repository before and after a run, and a `git` that a case can change.
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import * as fx from './check-kit-fixture.ts';
import * as kp from './kit-plan-fixture.ts';
import * as ku from './kit-update-fixture.ts';

export const APPLY = 'scripts/kit/kit-plan-apply.mjs';
export const BRANCH = `kit-update/${kp.NEW}`;
export const PERSON = { name: 'Ann Dev', email: 'ann@example.test' };

export const rootOf = (at: fx.Harness): string => path.join(at.base, 'app');

export const once = <T>(make: () => T): (() => T) => {
  let made: T | undefined;
  return () => (made ??= make());
};

/** The name and email of the commit, in the configuration of the repository. */
export function identify(at: fx.Harness, root = rootOf(at)): void {
  fx.git(at, root, ['config', 'user.name', PERSON.name]);
  fx.git(at, root, ['config', 'user.email', PERSON.email]);
}

export function write(root: string, file: string, content: string): void {
  mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  writeFileSync(path.join(root, file), content);
}

export function commitFile(at: fx.Harness, file: string, content = 'own\n'): void {
  write(rootOf(at), file, content);
  fx.git(at, rootOf(at), ['add', file]);
  fx.git(at, rootOf(at), ['commit', '-q', '-m', 'own']);
}

export interface Setup {
  born: ku.Published;
  next: readonly ku.Published[];
  /** What `origin/main` of the app has beside the release it was born from. */
  own?: kp.Entries;
}

/** A starter with these releases and an app born from the first; the folder is a template for ku.copied(). */
export function built({ born, next, own = {} }: Setup): fx.Harness {
  const at = fx.harness();
  ku.publish(ku.starterDir(at.base), [born, ...next]);
  ku.appOn(at, born, own);
  identify(at);
  return at;
}

/** `pnpm kit:update <tag> --apply`. */
export const apply = (at: fx.Harness, how: ku.How = {}): ku.Ran =>
  ku.update(at, { ...how, args: how.args ?? [kp.NEW, '--apply'] });

export const rev = (at: fx.Harness, name: string, root = rootOf(at)): string =>
  fx.git(at, root, ['rev-parse', '--verify', name]);

/** The branches of the app that start with `kit-update`. */
export const kitBranches = (at: fx.Harness, root = rootOf(at)): string[] =>
  fx
    .git(at, root, ['for-each-ref', '--format=%(refname)', 'refs/heads/kit-update', 'refs/heads/kit-update*'])
    .split('\n')
    .filter((line) => line !== '');

export interface Difference {
  /** Lines of ku.everyFile() that are new, and those that are gone: a changed file is in both. */
  added: string[];
  gone: string[];
}

export function difference(before: readonly string[], after: readonly string[]): Difference {
  const [had, has] = [new Set(before), new Set(after)];
  return { added: after.filter((line) => !had.has(line)), gone: before.filter((line) => !has.has(line)) };
}

const OBJECTS = /(?:^|\/)\.git\/objects\//;

/** The names of what is new, but for objects. */
export const newBesideObjects = ({ added }: Difference): string[] =>
  added
    .filter((line) => !OBJECTS.test(line))
    .map((line) => line.split(' ')[0] ?? '')
    .sort();

/** All that a run that makes the branch may add beside objects: the branch and its log. */
export const branchAndLog = (prefix = ''): string[] =>
  ['logs/refs/heads/kit-update/', `logs/refs/heads/${BRANCH}`, 'refs/heads/kit-update/', `refs/heads/${BRANCH}`]
    .map((name) => `${prefix}.git/${name}`)
    .sort();

/** `<status> <new mode> <path>` per path in which the branch differs from HEAD. */
export const changedOn = (at: fx.Harness, root = rootOf(at)): string[] =>
  fx
    .git(at, root, ['diff-tree', '-r', '--no-renames', 'HEAD', `refs/heads/${BRANCH}`])
    .split('\n')
    .map((line) => {
      const [meta = '', file = ''] = line.split('\t');
      const [, mode = '', , , status = ''] = meta.split(' ');
      return `${status} ${mode} ${file}`;
    });

export const blobOn = (at: fx.Harness, file: string, ref = `refs/heads/${BRANCH}`): Buffer =>
  execFileSync('git', ['-C', rootOf(at), 'cat-file', 'blob', `${ref}:${file}`], { env: at.env });

export function bytesOf(release: ku.Published, file: string): Buffer {
  const entry = release.entries[file];
  if (entry === undefined) throw new Error(`the release has no ${file}`);
  if (typeof entry === 'string' || Buffer.isBuffer(entry)) return Buffer.from(entry);
  if ('text' in entry) return Buffer.from(entry.text);
  throw new Error(`${file} is no regular file`);
}

/** Puts a script of this case before the `git` of the harness; in it, `$next` is that git. */
export function wrapGit(at: fx.Harness, script: string): void {
  const shim = path.join(at.base, 'bin/git');
  renameSync(shim, `${shim}-harness`);
  writeFileSync(shim, `#!/bin/sh\nnext='${shim}-harness'\n${script}\nexec "$next" "$@"\n`);
  chmodSync(shim, 0o755);
}

/**
 * The git of the system in the place of the one that the harness found on PATH. A sandbox can put a wrapper there that
 * reads a repository without its hooks and programs; then a test of those would pass whatever the command does.
 */
export function systemGit(at: fx.Harness): void {
  wrapGit(at, 'next=/usr/bin/git');
}

const LOGO = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x00, 0xff, 0xfe, 0x80, 0x0a]);

const withBetterAuth = (version: string) => ({ ...kp.PACKAGE.dependencies, 'better-auth': version });

export const mixedBorn = (): ku.Published =>
  ku.published(
    kp.OLD,
    ku.files({
      'docs/dropped.md': kp.kit('dropped\n'),
      'docs/old-name.md': kp.kit('the same words\n'),
      'src/shared/taken-over.ts': kp.seed('taken\n'),
      'docs/handed.md': kp.kit('handed\n'),
    }),
  );

/** An update with every kind of action: replaced, added, deleted, renamed, taken over, now yours and merged. */
export const mixedNext = (): ku.Published =>
  ku.published(
    kp.NEW,
    ku.files({
      'docs/kit-note.md': kp.kit('note of the kit, second\n'),
      'docs/added.md': kp.kit('added\n'),
      'docs/new-name.md': kp.kit('the same words\n'),
      'docs/logo.png': kp.kit(LOGO),
      'docs/crlf.md': kp.kit('one\r\ntwo\r\n'),
      'scripts/run.sh': { cls: 'kit', text: '#!/bin/sh\necho run\n', exec: true },
      'src/shared/taken-over.ts': kp.kit('taken, second\n'),
      'docs/handed.md': kp.seed('handed, second\n'),
      'package.json': kp.shared(fx.plain({ ...kp.PACKAGE, dependencies: withBetterAuth('1.7.31') })),
    }),
  );

const OWN_SCRIPTS = { ...kp.PACKAGE.scripts, 'own:job': 'node own.mjs' };

export const MIXED_OWN: kp.Entries = {
  'docs/own.md': 'ours\n',
  'src/shared/own.ts': 'export const own = 1;\n',
  'package.json': fx.plain({ ...kp.PACKAGE, scripts: OWN_SCRIPTS }),
};

/** The shared file as the merge of the mixed update gives it. */
export const MIXED_PACKAGE = fx.plain({
  ...kp.PACKAGE,
  scripts: OWN_SCRIPTS,
  dependencies: withBetterAuth('1.7.31'),
});

export const MIXED_CHANGES = [
  'M 100644 .kit/classes.json',
  'M 100644 .kit/owned.json',
  'A 100644 docs/added.md',
  'A 100644 docs/crlf.md',
  'D 000000 docs/dropped.md',
  'M 100644 docs/handed.md',
  'M 100644 docs/kit-note.md',
  'A 100644 docs/logo.png',
  'A 100644 docs/new-name.md',
  'D 000000 docs/old-name.md',
  'M 100644 package.json',
  'A 100755 scripts/run.sh',
  'M 100644 src/shared/taken-over.ts',
];

const FROM_RELEASE = [
  ...['.kit/classes.json', 'docs/added.md', 'docs/crlf.md', 'docs/handed.md', 'docs/kit-note.md'],
  ...['docs/logo.png', 'docs/new-name.md', 'scripts/run.sh', 'src/shared/taken-over.ts'],
];

/** The paths that the mixed update writes, each with the bytes it must have on the branch. */
export function mixedBytes(born: ku.Published, next: ku.Published): Map<string, Buffer> {
  const card = fx.appCard(next.data, fx.parseCard(bytesOf(born, fx.CARD).toString()));
  return new Map([
    ...FROM_RELEASE.map((file) => [file, bytesOf(next, file)] as const),
    [fx.CARD, Buffer.from(fx.cardJson(card))],
    ['package.json', Buffer.from(MIXED_PACKAGE)],
  ]);
}

/** The template of the mixed update, with a commit of its own on a branch `work` above origin/main. */
export const mixed = once(() => {
  const [born, next] = [mixedBorn(), mixedNext()];
  const at = built({ born, next: [next], own: MIXED_OWN });
  fx.git(at, rootOf(at), ['switch', '-q', '-c', 'work']);
  commitFile(at, 'docs/own-note.md');
  return { dir: at.base, born, next };
});

export interface Direct {
  status: number | null;
  stdout: string;
}

/** The releases as the launcher leaves them, the scripts of `next` on disk, and the call of the contract. */
export function direct(at: fx.Harness, next: ku.Published, words: readonly string[] = []): Direct {
  const dir = ku.folder(at, 'direct');
  const releases = path.join(dir, 'releases.git');
  execFileSync('git', ['clone', '-q', '--bare', ku.starterDir(at.base), releases], { env: at.env });
  for (const name of Object.keys(next.entries).filter((file) => file.startsWith('scripts/kit/'))) {
    write(dir, name, bytesOf(next, name).toString());
  }
  const flags = {
    app: path.join(rootOf(at), '.git'),
    main: rev(at, 'refs/remotes/origin/main'),
    head: rev(at, 'HEAD'),
    releases,
    from: ku.revision(releases, `${kp.OLD}^{commit}`),
    to: ku.revision(releases, `${next.tag}^{commit}`),
  };
  const args = [
    ...Object.entries(flags).flatMap(([name, value]) => [`--${name}`, value]),
    `--as=${PERSON.name} <${PERSON.email}> 1700000000 +0100`,
    '--',
    ...words,
  ];
  const run = spawnSync(process.execPath, [path.join(dir, APPLY), ...args], {
    cwd: dir,
    env: { PATH: `${at.base}/bin:/usr/bin:/bin`, TMPDIR: dir },
    encoding: 'utf8',
    timeout: 60_000,
  });
  return { status: run.status, stdout: run.stdout };
}

/** A release whose kit-plan.mjs gives the plan of this repository with one more action; `action` sees `next`. */
export function withExtraAction(tag: string, action: string): ku.Published {
  const real = bytesOf(ku.published(tag), 'scripts/kit/kit-plan.mjs').toString();
  const wrapper = `export * from './kit-plan-real.mjs';
import { planUpdate as real } from './kit-plan-real.mjs';
export function planUpdate(input) {
  const { next } = input;
  const plan = real(input);
  return { ...plan, actions: [...plan.actions, ${action}] };
}
`;
  const files = { 'scripts/kit/kit-plan-real.mjs': kp.kit(real), 'scripts/kit/kit-plan.mjs': kp.kit(wrapper) };
  return ku.published(tag, ku.files(files));
}

/** The expression of a write of one more path, with the mode and bytes of a file of the release. */
export const writeOf = (file: string): string =>
  `{ path: ${JSON.stringify(file)}, why: 'added', do: 'write', mode: '100644', oid: next.files.get('docs/kit-note.md').oid }`;

export const deleteOf = (file: string): string => `{ path: ${JSON.stringify(file)}, why: 'dropped', do: 'delete' }`;

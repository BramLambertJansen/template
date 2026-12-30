// Fixture of spec starter-release: a small kit repository with the real scripts, a bare kit and a bare starter on disk, a
// stub `gh` that logs every call and a `git` that logs its arguments. Nothing reaches GitHub: the GitHub URLs are
// rewritten to the bare repositories by the gitconfig of the temporary HOME, every other https or ssh URL is refused
// (GIT_ALLOW_PROTOCOL, protocol.*.allow, a proxy on a closed port, GIT_SSH_COMMAND=false).
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  chmodSync,
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { z } from 'zod';
import { git, write } from '../support/github-route-fixture.ts';

const REAL = path.join(import.meta.dirname, '../..');
export const KIT = 'BramLambertJansen/template';
export const STARTER = 'BramLambertJansen/app-starter';
export const TAG = 'template-v0.5.0';
export const BRANCH = `release/${TAG}`;
export const PR_LINE = `PR #1 https://github.com/${STARTER}/pull/1\n`;

export const version = (number: string): string => `export const TEMPLATE_VERSION = '${number}';\n`;
export const changelog = (...releases: string[]): string =>
  [
    '# Template changes\n\n## [Unreleased]\n',
    ...releases.map((release) => `## [${release}] - 2026-12-10\n\n### Added\n\n- Change of ${release}.\n`),
  ].join('\n');

export const VERSION_FILE = 'src/core/shared/template-version.ts';
export const CHANGELOG_FILE = 'docs/template-changelog.md';
const MANIFEST = JSON.stringify({
  files: ['README.md', 'run.sh', 'crlf.txt', 'package.json', VERSION_FILE],
  classes: { kit: ['**'] },
});

const STUB = `#!${process.execPath}
const fs = require('node:fs');
const { execFileSync } = require('node:child_process');
const dir = __dirname + '/..';
const argv = process.argv.slice(2);
const option = (...names) => {
  const at = argv.findIndex((word) => names.includes(word));
  return at === -1 ? undefined : argv[at + 1];
};
const input = option('--input') === '-' ? fs.readFileSync(0, 'utf8') : null;
const method = option('-X', '--method') ?? (input === null ? 'GET' : 'POST');
const word = argv.find((entry) => /^\\/?repos\\//.test(entry)) ?? '';
const endpoint = decodeURIComponent(word.replace(/^\\//, '').split('?')[0]);
fs.appendFileSync(dir + '/gh.jsonl', JSON.stringify({ input, method, endpoint }) + '\\n');
const state = dir + '/pulls.json';
const pulls = fs.existsSync(state) ? JSON.parse(fs.readFileSync(state, 'utf8')) : [];
const reply = (body) => {
  const filter = option('--jq', '-q');
  const json = JSON.stringify(body);
  process.stdout.write(filter === undefined ? json : execFileSync('jq', ['-r', '-c', filter], { input: json }));
  process.exit(0);
};
const fail = () => {
  process.stderr.write('gh: Not Found (HTTP 404)\\n');
  process.exit(1);
};
const base = 'repos/${STARTER}/';
const rest = argv[0] === 'api' && endpoint.startsWith(base) ? endpoint.slice(base.length) : '';
if (method === 'GET' && rest.startsWith('git/ref/heads/')) {
  const ref = 'refs/' + rest.slice('git/ref/'.length);
  let sha = '';
  try {
    const bare = dir + '/remotes/app-starter.git';
    const env = { ...process.env, PATH: process.env.PATH.split(':').filter((entry) => entry !== __dirname).join(':') };
    sha = execFileSync('git', ['--git-dir', bare, 'rev-parse', '--verify', '-q', ref], { encoding: 'utf8', env }).trim();
  } catch {
    fail();
  }
  reply({ ref, object: { sha, type: 'commit' } });
}
if (method === 'GET' && rest === 'pulls') {
  const head = argv.find((entry) => entry.startsWith('head='));
  const onBase = argv.find((entry) => entry.startsWith('base='));
  const asked = pulls.filter((pull) => onBase === undefined || onBase === 'base=' + pull.base.ref);
  reply(asked.filter((pull) => head === undefined || head.endsWith(':' + pull.head.ref)));
}
if (method === 'POST' && rest === 'pulls') {
  const sent = JSON.parse(input);
  const number = pulls.length + 1;
  const html_url = 'https://github.com/${STARTER}/pull/' + number;
  const pull = { number, html_url, state: 'open', head: { ref: sent.head }, base: { ref: sent.base } };
  fs.writeFileSync(state, JSON.stringify([...pulls, pull]));
  reply(pull);
}
fail();
`;

const made: string[] = [];
let template: string | undefined;

export function removeKits(): void {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
  template = undefined;
}

function temporary(): string {
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'sr-')));
  made.push(dir);
  return dir;
}

/** The files of release 0.4.0: no starter yet. */
function writeKitSource(source: string): void {
  for (const dir of ['scripts', 'rails']) cpSync(path.join(REAL, dir), path.join(source, dir), { recursive: true });
  for (const name of readdirSync(path.join(REAL, '.kit'))) {
    if (name !== 'starter.json') cpSync(path.join(REAL, '.kit', name), path.join(source, '.kit', name));
  }
  const gates = readFileSync(path.join(REAL, '.claude/gates.json'), 'utf8')
    .replace(/^ *"(?:maintenance|maintenance)": .*\n/m, '')
    .replace(/^\{/, `{ "maintenance": { "repository": "${KIT}" },`);
  write(source, '.claude/gates.json', gates);
  write(source, 'README.md', 'the kit\n');
  write(source, 'crlf.txt', 'a line that keeps its CR\r\n');
  write(source, 'run.sh', '#!/bin/sh\necho run\n');
  chmodSync(path.join(source, 'run.sh'), 0o755);
  write(source, 'package.json', '{ "name": "kit" }\n');
  write(source, VERSION_FILE, version('0.4.0'));
  write(source, CHANGELOG_FILE, changelog('0.4.0'));
  write(source, 'starter/notes/app.md', 'an app note\n');
}

function commitAll(source: string, tag: string): void {
  git(source, ['add', '-A', '-f']);
  git(source, ['commit', '-q', '--no-verify', '-m', `chore: release ${tag}`]);
  git(source, ['tag', tag]);
}

/** `remotes/kit.git` with 0.4.0 and 0.5.0, `remotes/app-starter.git` with the tree of an older release. */
function buildTemplate(): string {
  const base = temporary();
  const source = path.join(base, 'source');
  mkdirSync(source);
  git(source, ['init', '-q', '-b', 'main']);
  writeKitSource(source);
  commitAll(source, 'template-v0.4.0');
  write(source, '.kit/starter.json', MANIFEST);
  write(source, VERSION_FILE, version('0.5.0'));
  write(source, CHANGELOG_FILE, changelog('0.5.0', '0.4.0'));
  commitAll(source, TAG);
  git(base, ['clone', '-q', '--bare', source, 'remotes/kit.git']);
  git(base, ['clone', '-q', path.join(base, 'remotes/kit.git'), 'work']);
  git(path.join(base, 'work'), ['config', 'remote.origin.url', `https://github.com/${KIT}.git`]);
  rmSync(source, { recursive: true });

  const old = path.join(base, 'old');
  mkdirSync(old);
  git(old, ['init', '-q', '-b', 'main']);
  write(old, 'README.md', 'an older starter\n');
  write(old, 'old-file.txt', 'gone in the next release\n');
  write(old, VERSION_FILE, version('0.4.0'));
  commitAll(old, 'template-v0.4.0');
  git(base, ['clone', '-q', '--bare', old, 'remotes/app-starter.git']);
  rmSync(old, { recursive: true });
  return base;
}

function gitconfig(base: string): string {
  const rewrite = (name: string, bare: string) =>
    [
      `[url "file://${base}/remotes/${bare}"]`,
      `\tinsteadOf = https://github.com/${name}`,
      `\tinsteadOf = git@github.com:${name}`,
      `\tinsteadOf = ssh://git@github.com/${name}`,
    ].join('\n');
  const closed = '[protocol "https"]\n\tallow = never\n[protocol "ssh"]\n\tallow = never\n';
  return `${rewrite(KIT, 'kit')}\n${rewrite(STARTER, 'app-starter')}\n${closed}`;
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
    GH_CONFIG_DIR: path.join(base, 'home/gh'),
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

export function executable(file: string, text: string): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
  chmodSync(file, 0o755);
}

/** Puts the shell lines of `body` before the `gh` or `git` of the fixture; that one runs when they do not exit. */
export function intercept(kit: { base: string }, name: 'gh' | 'git', body: string): void {
  const file = path.join(kit.base, 'bin', name);
  renameSync(file, `${file}.real`);
  executable(file, `#!/bin/sh\n${body}\nexec '${file}.real' "$@"\n`);
}

/** The temporary directories that the command left behind. */
export const leftBehind = (kit: { base: string }): string[] =>
  readdirSync(path.join(kit.base, 'tmp')).filter((name) => name.startsWith('starter-release-'));

/** A fresh copy of the fixture: the template is built once per test file. */
export function newKit() {
  template ??= buildTemplate();
  const base = temporary();
  cpSync(template, base, { recursive: true });
  const real = (process.env['PATH'] ?? '')
    .split(':')
    .map((dir) => path.join(dir, 'git'))
    .find((file) => path.isAbsolute(file) && existsSync(file));
  if (real === undefined) throw new Error('no git on PATH');
  executable(path.join(base, 'bin/gh'), STUB);
  executable(path.join(base, 'bin/git'), `#!/bin/sh\nprintf '%s\\n' "$*" >> '${base}/git.log'\nexec '${real}' "$@"\n`);
  write(base, 'home/.gitconfig', gitconfig(base));
  write(base, 'tmp/.keep', '');
  const work = path.join(base, 'work');
  git(work, ['update-index', '-q', '--refresh']);
  return {
    base,
    work,
    kit: path.join(base, 'remotes/kit.git'),
    starter: path.join(base, 'remotes/app-starter.git'),
    env: environment(base),
  };
}

export type Kit = ReturnType<typeof newKit>;

/** `pnpm starter:release <args>`: the script of the worktree, run in the worktree. */
export function release(kit: Kit, args: readonly string[], env: Readonly<Record<string, string>> = {}) {
  const script = path.join(kit.work, 'scripts/kit/starter-release.mjs');
  const result = spawnSync(process.execPath, [script, ...args], {
    cwd: kit.work,
    env: { ...kit.env, ...env },
    encoding: 'utf8',
    timeout: 90_000,
  });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

export const refused = (line: string) => ({ status: 1, stdout: '', stderr: `starter:release: ${line}\n` });
export const printed = (line: string) => ({ status: 0, stdout: line, stderr: '' });

function lines(file: string): string[] {
  return existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean) : [];
}

const logged = z.object({ input: z.string().nullable(), method: z.string(), endpoint: z.string() });

export function ghCalls(kit: Kit) {
  return lines(path.join(kit.base, 'gh.jsonl')).map((line) => logged.parse(JSON.parse(line)));
}

export const ghWrites = (kit: Kit) => ghCalls(kit).filter((call) => call.method !== 'GET');

/** The argument lines of every `git` that the command started. */
export const gitCalls = (kit: Kit): string[] => lines(path.join(kit.base, 'git.log'));

export const pushes = (kit: Kit): string[] => gitCalls(kit).filter((line) => /(^| )push /.test(line));

/** Every ref of a bare repository with its object. */
export const refs = (gitDir: string): string => git(gitDir, ['show-ref']);

export const revision = (gitDir: string, name: string): string => git(gitDir, ['rev-parse', '--verify', name]);

interface Change {
  parent: string;
  files: Readonly<Record<string, string | null>>;
  message?: string;
}

/** A commit on top of `parent` in a bare repository, `null` deletes a file. No ref moves. */
export function commitOn(kit: Kit, gitDir: string, { parent, files, message = 'test: change' }: Change): string {
  const tree = path.join(temporary(), 'tree');
  git(kit.base, ['clone', '-q', '--no-checkout', gitDir, tree]);
  git(tree, ['checkout', '-q', '--detach', parent]);
  for (const [file, text] of Object.entries(files)) {
    if (text === null) rmSync(path.join(tree, file));
    else write(tree, file, text);
  }
  git(tree, ['add', '-A', '-f']);
  git(tree, ['commit', '-q', '--no-verify', '--allow-empty', '-m', message]);
  const sha = git(tree, ['rev-parse', 'HEAD']);
  git(tree, ['push', '-q', 'origin', `${sha}:refs/test/${sha}`]);
  git(gitDir, ['update-ref', '-d', `refs/test/${sha}`]);
  return sha;
}

const card = z.looseObject({
  starter: z.string(),
  tag: z.string().nullable(),
  commit: z.string().nullable(),
  kitFiles: z.record(z.string(), z.string()),
});

/** The birth card (spec app-knows-its-kit) from its text. */
export const readCard = (text: string) => card.parse(JSON.parse(text));

export const setRef = (gitDir: string, ref: string, sha: string): void => {
  git(gitDir, ['update-ref', ref, sha]);
};

/**
 * The assembly of a kit commit, made by the assembler of that commit (equal to the real one in this fixture): the release
 * `tag`, or a trial without one.
 */
export function assembly(kit: Kit, sha: string, tag?: string): string {
  const base = temporary();
  const source = path.join(base, 'source');
  const out = path.join(base, 'out');
  git(base, ['clone', '-q', '--no-checkout', kit.kit, source]);
  git(source, ['checkout', '-q', '--detach', sha]);
  const named = tag === undefined ? ['--trial', '--commit', sha] : ['--tag', tag, '--commit', sha];
  execFileSync(process.execPath, [path.join(source, 'scripts/kit/starter-assemble.mjs'), out, ...named], {
    stdio: 'pipe',
  });
  return out;
}

/** A commit in the bare starter whose tree is exactly `dir`. No ref moves. */
export function starterCommit(kit: Kit, dir: string, options: { parents: string[]; message?: string }): string {
  const index = path.join(temporary(), 'index');
  const env = {
    ...kit.env,
    GIT_INDEX_FILE: index,
    GIT_DIR: kit.starter,
    GIT_WORK_TREE: dir,
    GIT_AUTHOR_NAME: 'owner',
    GIT_AUTHOR_EMAIL: 'owner@example.test',
    GIT_COMMITTER_NAME: 'owner',
    GIT_COMMITTER_EMAIL: 'owner@example.test',
    PATH: process.env['PATH'] ?? '',
  };
  const run = (args: string[]) => execFileSync('git', ['-c', 'core.bare=false', ...args], { cwd: dir, env });
  run(['add', '-A', '-f', '.']);
  const tree = run(['write-tree']).toString().trim();
  const parents = options.parents.flatMap((parent) => ['-p', parent]);
  return run(['commit-tree', tree, ...parents, '-m', options.message ?? 'test: landed'])
    .toString()
    .trim();
}

/** Every file below `root` with its mode and the hash of its content. */
export function snapshot(root: string, rel = ''): string[] {
  return readdirSync(path.join(root, rel))
    .sort()
    .flatMap((name) => {
      const file = path.join(rel, name);
      const stat = lstatSync(path.join(root, file));
      if (stat.isDirectory()) return snapshot(root, file);
      const hash = createHash('sha1')
        .update(readFileSync(path.join(root, file)))
        .digest('hex');
      return [`${file} ${stat.mode.toString(8)} ${hash}`];
    });
}

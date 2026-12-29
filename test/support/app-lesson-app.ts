// A real app repository with a birth card on origin/main and a `gh` that records its calls, for the tests of spec
// app-lessons. No network. One repository is prepared per test file; a case that changes it works in a copy.
import { execFile } from 'node:child_process';
import { chmodSync, cpSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { commit, git, tempDir, write } from './github-route-fixture.ts';
import type { Route } from './github-route-stub.ts';

export const KIT = 'acme/kit';
export const STARTER = 'acme/app-starter';
export const COMMIT = 'ab12'.repeat(10);
export const SCRIPT = path.resolve('scripts/kit/app-lesson.mjs');

const STUB = `#!${process.execPath}
const fs = require('node:fs');
const { execFileSync } = require('node:child_process');
const dir = process.env.GH_STUB_DIR;
const argv = process.argv.slice(2);
let method;
let input = null;
let filter;
let word = '';
const fields = [];
for (let at = 0; at < argv.length; at += 1) {
  const [flag, ...rest] = argv[at].startsWith('--') ? argv[at].split('=') : [argv[at]];
  const value = () => (rest.length > 0 ? rest.join('=') : argv[(at += 1)]);
  if (flag === '-X' || flag === '--method') method = value();
  else if (flag === '--input') input = value() === '-' ? fs.readFileSync(0, 'utf8') : 'a file';
  else if (flag === '--jq' || flag === '-q') filter = value();
  else if (['-f', '-F', '--field', '--raw-field'].includes(flag)) fields.push(value());
  else if (flag === '-H' || flag === '--header') value();
  else if (/^\\/?repos\\//.test(flag)) word = argv[at];
}
method ??= input !== null || fields.length > 0 ? 'POST' : 'GET';
const [plain, search = ''] = word.replace(/^\\//, '').split('?');
const endpoint = decodeURIComponent(plain);
const query = Object.fromEntries(new URLSearchParams(search));
if (method === 'GET') for (const field of fields) query[field.split('=')[0]] = field.slice(field.indexOf('=') + 1);
const list = method === 'GET' && /\\/issues$/.test(endpoint);
const key = method + ' ' + endpoint + (list ? '?page=' + (query.page ?? '1') : '');
const sent = method === 'GET' ? null : input ?? JSON.stringify(Object.fromEntries(fields.map((f) => f.split(/=(.*)/s))));
fs.appendFileSync(dir + '/hosts', (process.env.GH_HOST ?? '') + '\\n');
fs.appendFileSync(dir + '/log.jsonl', JSON.stringify({ method, endpoint, query, input: sent }) + '\\n');
const routes = JSON.parse(fs.readFileSync(dir + '/routes.json', 'utf8'));
// A list route under key + '&labels=<name>' answers that label only; without one the plain list answers every label.
const route = routes[key + '&labels=' + query.labels] ?? routes[key] ?? { status: 404 };
const { status = 200, body = { message: 'Not Found' }, raw, sleepMs } = route;
if (sleepMs !== undefined) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, sleepMs);
if (raw !== undefined) process.stdout.write(raw);
else if (status >= 400) {
  process.stdout.write(JSON.stringify(body));
  process.stderr.write('gh: ' + body.message + ' (HTTP ' + status + ')\\n');
  process.exitCode = 1;
} else {
  const json = JSON.stringify(body);
  process.stdout.write(filter === undefined ? json : execFileSync('jq', ['-r', '-c', filter], { input: json }));
}
`;

export const cardOf = (extra: Readonly<Record<string, unknown>> = {}): string =>
  JSON.stringify({
    starter: STARTER,
    kit: KIT,
    tag: null,
    commit: COMMIT,
    releaseHash: '',
    kitFiles: { 'scripts/kit/check-kit.mjs': 'x', '.claude/review/README.md': 'x' },
    seedFiles: { 'src/shared/app.ts': 'x', 'docs/golden-path.md': 'x' },
    ...extra,
  });

export const appName = (name: string): string => `export const APP_NAME = '${name}';\n`;

const FILES: Readonly<Record<string, string>> = {
  '.kit/owned.json': cardOf(),
  '.kit/classes.json': JSON.stringify({ classes: { 'src/api/server.ts': 'kit' }, appMayAdd: [] }),
  '.gitignore': '.pr-text/\nnode_modules/\n',
  'package.json': JSON.stringify({ name: 'dental-planner' }),
  'src/shared/app.ts': appName('Dental Agenda'),
  'src/web/routes/invoices.tsx': '// a page of the app\n',
};

export interface App {
  readonly root: string;
  readonly base: string;
}

function ignoredStub(base: string): void {
  write(base, 'bin/gh', STUB);
  chmodSync(path.join(base, 'bin/gh'), 0o755);
}

/** The app: repository `acme-studio/dental-planner`, its one commit is origin/main. */
export function prepareApp(): App {
  const base = tempDir();
  const root = path.join(base, 'app');
  for (const [file, text] of Object.entries(FILES)) write(root, file, text);
  git(root, ['init', '-q', '-b', 'main']);
  git(root, ['config', 'remote.origin.url', 'https://github.com/acme-studio/dental-planner.git']);
  git(root, ['update-ref', 'refs/remotes/origin/main', commit(root, ['.'])]);
  write(root, '.pr-text/.keep', '');
  ignoredStub(base);
  return { root, base };
}

export function copyApp(app: App): App {
  const base = tempDir();
  cpSync(app.root, path.join(base, 'app'), { recursive: true });
  ignoredStub(base);
  return { base, root: path.join(base, 'app') };
}

/** Puts these files on origin/main of a copy; null removes one. */
export function onMain(app: App, files: Readonly<Record<string, string | null>>): void {
  for (const [file, text] of Object.entries(files)) {
    if (text === null) git(app.root, ['rm', '-q', '--', file]);
    else write(app.root, file, text);
  }
  const kept = Object.keys(files).filter((file) => files[file] !== null);
  if (kept.length > 0) git(app.root, ['add', '-f', '--', ...kept]);
  git(app.root, ['commit', '-q', '--no-verify', '-m', 'test: main']);
  git(app.root, ['update-ref', 'refs/remotes/origin/main', 'HEAD']);
}

let files = 0;

/** A new file in .pr-text/, by its path in the app. */
export function text(app: App, content: string | Uint8Array): string {
  files += 1;
  const file = `.pr-text/f${String(files)}.md`;
  write(app.root, file, content);
  return file;
}

export type Routes = Record<string, Route>;

export const LIST = `GET repos/${KIT}/issues?page=1`;
export const PAGE = (page: number) => `GET repos/${KIT}/issues?page=${String(page)}`;
export const CREATE = `POST repos/${KIT}/issues`;
export const ISSUE = `GET repos/${KIT}/issues/7`;
export const COMMENT = `POST repos/${KIT}/issues/7/comments`;
export const PATCH = `PATCH repos/${KIT}/issues/7`;
export const NEW_URL = `https://github.com/${KIT}/issues/12`;
export const COMMENT_URL = `https://github.com/${KIT}/issues/7#issuecomment-9`;

export const issue = (extra: Readonly<Record<string, unknown>> = {}): Route => ({
  body: {
    state: 'open',
    repository_url: `https://api.github.com/repos/${KIT}`,
    labels: [{ name: 'leerpunt' }],
    body: '### Source\n\n- signal: check+kit; the check; SECRET-BODY\n',
    ...extra,
  },
});

export const routesFor = (title: string): Routes => ({
  [LIST]: { body: [] },
  [CREATE]: { body: { number: 12, html_url: NEW_URL, labels: [{ name: 'leerpunt' }], body: 'SECRET-BODY' } },
  [ISSUE]: issue(),
  [COMMENT]: { body: { html_url: COMMENT_URL, body: 'SECRET-BODY' } },
  [PATCH]: { body: { title, body: 'SECRET-BODY' } },
});

const logged = z.object({
  method: z.string(),
  endpoint: z.string(),
  query: z.record(z.string(), z.string()),
  input: z.string().nullable(),
});

export interface Ran {
  readonly status: number | null;
  readonly stdout: string;
  readonly stderr: string;
  readonly calls: z.infer<typeof logged>[];
  /** `GH_HOST` as `gh` got it, per call. */
  readonly hosts: string[];
}

/** The absolute entries of this PATH. */
export const systemPath = (): string[] => (process.env['PATH'] ?? '').split(':').filter((e) => path.isAbsolute(e));

export interface RunOptions {
  readonly routes?: Routes;
  readonly path?: string;
  readonly cwd?: string;
  readonly env?: Readonly<Record<string, string>>;
}

/** `node scripts/kit/app-lesson.mjs <args>` in the app, with the recording `gh` first on PATH. */
export function run(app: App, args: readonly string[], options: RunOptions = {}): Promise<Ran> {
  const stub = mkdtempSync(path.join(app.base, 'run-'));
  writeFileSync(path.join(stub, 'routes.json'), JSON.stringify(options.routes ?? {}));
  const inherited = Object.entries(process.env).filter(
    ([name]) => !name.startsWith('GIT_') && !['GH_REPO', 'GH_HOST', 'CLAUDE_CODE_REMOTE'].includes(name),
  );
  const env = {
    ...Object.fromEntries(inherited),
    PATH: options.path ?? [path.join(app.base, 'bin'), ...systemPath()].join(':'),
    GH_STUB_DIR: stub,
    CLAUDE_PROJECT_DIR: app.root,
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_CONFIG_SYSTEM: '/dev/null',
    ...options.env,
  };
  const log = path.join(stub, 'log.jsonl');
  const calls = () =>
    existsSync(log)
      ? readFileSync(log, 'utf8')
          .split('\n')
          .filter((line) => line !== '')
          .map((line) => logged.parse(JSON.parse(line)))
      : [];
  const hosts = () => {
    const file = path.join(stub, 'hosts');
    return existsSync(file) ? readFileSync(file, 'utf8').split('\n').slice(0, -1) : [];
  };
  return new Promise((resolve) => {
    const child = execFile(
      process.execPath,
      [SCRIPT, ...args],
      { cwd: options.cwd ?? app.root, env, encoding: 'utf8', timeout: 55_000 },
      (_error, stdout, stderr) => {
        resolve({ status: child.exitCode, stdout, stderr, calls: calls(), hosts: hosts() });
      },
    );
  });
}

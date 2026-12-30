// A stub `gh` first on an absolute PATH for the script tests of spec github-route: it logs every call, answers from a JSON
// fixture per "METHOD endpoint", applies `--jq` with the real jq and fails the way gh does. No network.
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { commit, git, repository, REPOSITORY, write } from './github-route-fixture.ts';

const STUB = `#!${process.execPath}
const fs = require('node:fs');
const { execFileSync } = require('node:child_process');
const dir = process.env.GH_STUB_DIR;
const argv = process.argv.slice(2);
const option = (...names) => {
  const at = argv.findIndex((word) => names.includes(word));
  return at === -1 ? undefined : argv[at + 1];
};
const input = option('--input') === '-' ? fs.readFileSync(0, 'utf8') : null;
const fields = argv.some((word) => ['-f', '-F', '--field', '--raw-field'].includes(word));
const method = option('-X', '--method') ?? (input !== null || fields ? 'POST' : 'GET');
const word = argv.find((entry) => /^\\/?(repos\\/|user$|search\\/issues$)/.test(entry)) ?? '';
const endpoint = decodeURIComponent(word.replace(/^\\//, '').split('?')[0]);
// The search has one path for every query, so its fixtures are keyed on the q field too.
const q = argv.find((entry, at) => argv[at - 1] === '-f' && entry.startsWith('q=')) ?? 'q=';
const key = method + ' ' + endpoint + (endpoint === 'search/issues' ? '?' + q : '');
fs.appendFileSync(dir + '/log.jsonl', JSON.stringify({ argv, input, method, endpoint }) + '\\n');
const routes = JSON.parse(fs.readFileSync(dir + '/routes.json', 'utf8'));
const route = argv[0] === 'api' ? routes[key] : undefined;
const { status = 200, body = { message: 'Not Found' }, raw, sleepMs } = route ?? { status: 404 };
if (sleepMs !== undefined) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, sleepMs);
if (raw !== undefined) process.stdout.write(raw);
else if (status >= 400) {
  process.stdout.write(JSON.stringify(body));
  process.stderr.write('gh: ' + body.message + ' (HTTP ' + status + ')\\n');
  process.exit(1);
} else {
  const filter = option('--jq', '-q');
  const json = JSON.stringify(body);
  process.stdout.write(filter === undefined ? json : execFileSync('jq', ['-r', '-c', filter], { input: json }));
}
`;

export interface Route {
  status?: number;
  body?: unknown;
  raw?: string;
  sleepMs?: number;
}

const logged = z.object({
  argv: z.array(z.string()),
  input: z.string().nullable(),
  method: z.string(),
  endpoint: z.string(),
});

/** The route key of one search: `search/issues` with exactly this query. */
export function searchRoute(q: string): string {
  return `GET search/issues?q=${q}`;
}

export const PR_URL = `https://github.com/${REPOSITORY}/pull/12`;
export const REF = `GET repos/${REPOSITORY}/git/ref/heads/`;
export const LIST = `GET repos/${REPOSITORY}/pulls`;
export const CREATE = `POST repos/${REPOSITORY}/pulls`;

export function refRoute(sha: string): Route {
  return { body: { ref: 'refs/heads/x', object: { sha, type: 'commit' } } };
}

/** The repository with a pushed branch `feat/x`, its title and body file, and a stub `gh` outside the worktree. */
export function scriptFixture() {
  const repo = repository();
  write(repo.root, 'feature.txt', 'feature\n');
  const head = commit(repo.root, ['feature.txt']);
  write(repo.root, 'title.txt', 'feat: the title\n');
  write(repo.root, 'body.txt', 'The body.\n\nSecond paragraph.\n');
  const stub = path.join(repo.base, 'stub');
  write(stub, 'bin/gh', STUB);
  chmodSync(path.join(stub, 'bin/gh'), 0o755);
  write(repo.base, 'outside/tmp/.keep', '');
  const routes: Record<string, Route> = {
    [`${REF}feat/x`]: refRoute(head),
    [LIST]: { body: [] },
    [CREATE]: { body: { number: 12, html_url: PR_URL, body: 'SECRET-BODY' } },
  };
  return { ...repo, head, stub, routes, outside: path.join(repo.base, 'outside') };
}

export type ScriptFixture = ReturnType<typeof scriptFixture>;

/** The environment of a script run: the stub first on PATH, only absolute entries. */
export function scriptEnv(fixture: ScriptFixture, extra: Readonly<Record<string, string>> = {}) {
  write(fixture.stub, 'routes.json', JSON.stringify(fixture.routes));
  const rest = (process.env['PATH'] ?? '').split(':').filter((entry) => path.isAbsolute(entry));
  const inherited = Object.entries(process.env).filter(
    ([name]) => !['RAILS_ANCHOR', 'CLAUDE_CODE_REMOTE', 'GH_REPO', 'GH_HOST'].includes(name),
  );
  return {
    ...Object.fromEntries(inherited),
    PATH: [path.join(fixture.stub, 'bin'), ...rest].join(':'),
    GH_STUB_DIR: fixture.stub,
    CLAUDE_PROJECT_DIR: fixture.root,
    TMPDIR: path.join(fixture.outside, 'tmp'),
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_CONFIG_SYSTEM: '/dev/null',
    ...extra,
  };
}

export function ghCalls(fixture: ScriptFixture) {
  const log = path.join(fixture.stub, 'log.jsonl');
  if (!existsSync(log)) return [];
  return readFileSync(log, 'utf8')
    .split('\n')
    .filter((line) => line !== '')
    .map((line) => logged.parse(JSON.parse(line)));
}

interface Options {
  cwd?: string;
  env?: Readonly<Record<string, string>>;
}

/** `node <repo>/scripts/kit/pr-create.mjs …` in the fixture (the tests run from the repository root). */
export function runCreate(fixture: ScriptFixture, args: readonly string[], { cwd, env }: Options = {}) {
  const result = spawnSync(process.execPath, [path.resolve('scripts/kit/pr-create.mjs'), ...args], {
    cwd: cwd ?? fixture.root,
    env: scriptEnv(fixture, env),
    encoding: 'utf8',
    timeout: 60_000,
  });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

export function branch(fixture: ScriptFixture, name: string): void {
  git(fixture.root, ['branch', name, fixture.head]);
}

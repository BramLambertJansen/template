// Fixtures for the tests of spec skill-upstream: local bare repositories (built with `git fast-import`, so no user config,
// signing or clock is involved), a recording `fetch`, a recording `spawn` around the real git, and a reader of the fences
// in an issue body. No network.
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { run } from '../../scripts/kit/upstream.mjs';
import { gitFixtureEnv } from './git-env.ts';

export type Context = Parameters<typeof run>[0];
export type Spawn = NonNullable<Context['spawn']>;

export const OWN = 'owner/factory';
export const TOKEN = 'ghs_fixturetoken0123456789';
export const ISSUES = `https://api.github.com/repos/${OWN}/issues`;
export const listUrl = (page: number) =>
  `${ISSUES}?state=all&creator=github-actions%5Bbot%5D&per_page=100&page=${String(page)}`;

// --- repositories -----------------------------------------------------------------------------------------------------------

export type Tree = Record<string, string | { content: string; executable: true }>;
export interface Repo {
  dir: string;
  pin: string;
  head: string;
}

function git(args: string[], input?: string): void {
  const env = { ...process.env, ...gitFixtureEnv('t', 't@example.com') };
  const done = spawnSync('git', args, { env, encoding: 'utf8', ...(input === undefined ? {} : { input }) });
  if (done.status !== 0) throw new Error(`fixture: git ${args.join(' ')}: ${done.stderr}`);
}

const data = (text: string) => `data ${String(Buffer.byteLength(text))}\n${text}\n`;

function commit(mark: number, tree: Tree): string {
  const files = Object.entries(tree).map(([file, value]) => {
    const content = typeof value === 'string' ? value : value.content;
    const mode = typeof value === 'string' ? '100644' : '100755';
    return `M ${mode} inline ${file}\n${data(content)}`;
  });
  const from = mark === 1 ? '' : `from :${String(mark - 1)}\n`;
  const committer = `committer t <t@example.com> ${String(1_700_000_000 + mark)} +0000\n`;
  const head = `commit refs/heads/main\nmark :${String(mark)}\n${committer}${data(`c${String(mark)}`)}`;
  return `${head}${from}deleteall\n${files.join('')}\n`;
}

/**
 * A bare repository at `<base>.git` with the pinned tree and, when given, one later commit with the tree at HEAD.
 */
export function makeRepo(base: string, pinned: Tree, atHead?: Tree): Repo {
  const dir = `${base}.git`;
  mkdirSync(dir);
  git(['init', '--quiet', '--bare', '--initial-branch=main', dir]);
  const marks = `${base}.marks`;
  const stream = commit(1, pinned) + (atHead === undefined ? '' : commit(2, atHead));
  git([`--git-dir=${dir}`, 'fast-import', '--quiet', `--export-marks=${marks}`], stream);
  const shas = new Map(
    readFileSync(marks, 'utf8')
      .trim()
      .split('\n')
      .map((line) => {
        const [mark = '', sha = ''] = line.split(' ');
        return [mark, sha];
      }),
  );
  const pin = shas.get(':1') ?? '';
  return { dir, pin, head: shas.get(':2') ?? pin };
}

// --- sources.json -----------------------------------------------------------------------------------------------------------

export interface Source {
  id: string;
  repo: Repo;
  skills: Record<string, string[]>;
  /** The pin in sources.json, when it is not the pin of the repository. */
  commit?: string;
  /** The answer on `GET /repos/<owner>/<name>`: a status (default 200) or an error that `fetch` throws. */
  answer?: number | Error;
}

export const repositoryOf = (id: string) => `https://github.com/owner-${id}/${id}`;

export function sourcesJson(sources: Source[]): string {
  return JSON.stringify({
    sources: sources.map(({ id, repo, skills, commit: pinned }) => ({
      id,
      repository: repositoryOf(id),
      version: '1.0.0',
      commit: pinned ?? repo.pin,
      licence: 'MIT',
      copyright: [],
      skills: Object.fromEntries(Object.entries(skills).map(([name, paths]) => [name, { use: 'pattern', paths }])),
    })),
  });
}

// --- fakes ------------------------------------------------------------------------------------------------------------------

export interface Call {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: unknown;
  redirect: string | undefined;
}

export interface Answer {
  status: number;
  body?: unknown;
}

export interface GitCall {
  command: string;
  args: string[];
  cwd: string;
  env: Record<string, string>;
  status: number | null;
  stdout: string;
  stderr: string;
}

export interface Setup {
  sources?: Source[];
  /** The text of plugins/sources.json, when it is not made from `sources`. */
  file?: string;
  args?: string[];
  env?: Record<string, string | undefined>;
  template?: boolean;
  /** One entry per page of the issue list; default one empty page. */
  pages?: (unknown[] | Answer | Error)[];
  post?: Answer | Error;
  patch?: Answer | Error;
  /** Answers a git call instead of the real git. */
  intercept?: (args: string[]) => ReturnType<Spawn> | undefined;
  /** Leaves `spawn` out, so the default of the script runs; nothing is recorded then. */
  defaultSpawn?: true;
  /** Leaves `remote` out, so the default of the script applies. Give `intercept` for every call: no network. */
  defaultRemote?: true;
}

function answer(value: Answer | Error): Promise<Response> {
  if (value instanceof Error) return Promise.reject(value);
  return Promise.resolve(new Response(JSON.stringify(value.body ?? {}), { status: value.status }));
}

function sourceAnswer(source: Source): Answer | Error {
  const given = source.answer ?? 200;
  return typeof given === 'number' ? { status: given } : given;
}

function listAnswer(setup: Setup, page: number): Answer | Error {
  const given = (setup.pages ?? [[]])[page - 1] ?? [];
  return Array.isArray(given) ? { status: 200, body: given } : given;
}

function route(setup: Setup, url: string, method: string): Answer | Error {
  const source = setup.sources?.find(({ id }) => url === `https://api.github.com/repos/owner-${id}/${id}`);
  if (source !== undefined && method === 'GET') return sourceAnswer(source);
  if (method === 'POST' && url === ISSUES) return setup.post ?? { status: 201, body: { number: 7 } };
  if (method === 'PATCH' && url.startsWith(`${ISSUES}/`)) return setup.patch ?? { status: 200 };
  const page = /&page=(\d+)$/.exec(url)?.[1];
  const listed = method === 'GET' && page !== undefined && url === listUrl(Number(page));
  return listed ? listAnswer(setup, Number(page)) : { status: 599 };
}

function recordingFetch(setup: Setup, calls: Call[]): typeof globalThis.fetch {
  return (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    const method = init?.method ?? 'GET';
    const body: unknown = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
    const headers = Object.fromEntries(new Headers(init?.headers).entries());
    calls.push({ url, method, headers, body, redirect: init?.redirect });
    return answer(route(setup, url, method));
  };
}

function recordingSpawn(setup: Setup, calls: GitCall[]): Spawn {
  return (command, args, options) => {
    const done =
      setup.intercept?.(args) ??
      spawnSync(command, args, {
        cwd: options.cwd,
        env: { NODE_ENV: 'test', ...options.env },
        encoding: 'utf8',
        maxBuffer: 256 * 1024 * 1024,
      });
    // `NODE_ENV` only satisfies the type of the process environment; git does not read it.
    const result = { status: done.status, stdout: done.stdout, stderr: done.stderr };
    calls.push({ command, args: [...args], cwd: options.cwd, env: { ...options.env }, ...result });
    return result;
  };
}

export interface Outcome {
  code: number;
  text: string;
  lines: string[];
  fetched: Call[];
  spawned: GitCall[];
  writes: Call[];
  scratch: string;
}

export const defaultEnv = () => ({
  PATH: process.env['PATH'],
  GITHUB_TOKEN: TOKEN,
  GITHUB_REPOSITORY: OWN,
});

/** One run of the script in a fresh scratch folder under `root`. */
export async function upstream(root: string, setup: Setup): Promise<Outcome> {
  const fetched: Call[] = [];
  const spawned: GitCall[] = [];
  const scratch = mkdtempSync(path.join(root, 'scratch-'));
  const file = setup.file ?? sourcesJson(setup.sources ?? []);
  if (setup.file === undefined) writeFileSync(path.join(root, 'last-sources.json'), file);
  const dirs = new Map((setup.sources ?? []).map(({ id, repo }) => [id, repo.dir]));
  const result = await run({
    args: setup.args ?? [],
    env: setup.env ?? defaultEnv(),
    fetch: recordingFetch(setup, fetched),
    read: (name) => {
      if (!name.endsWith('plugins/sources.json')) throw new Error(`ENOENT: ${name}`);
      return file;
    },
    template: setup.template ?? true,
    scratch,
    ...(setup.defaultSpawn ? {} : { spawn: recordingSpawn(setup, spawned) }),
    ...(setup.defaultRemote
      ? {}
      : { remote: { url: (source) => `file://${dirs.get(source.id) ?? '/nowhere'}`, protocol: 'file' } }),
  });
  const writes = fetched.filter(({ method }) => method !== 'GET');
  return { ...result, lines: result.text.split('\n'), fetched, spawned, writes, scratch };
}

// --- issue body -------------------------------------------------------------------------------------------------------------

export interface Block {
  fence: string;
  content: string;
  /** The text between this block and the next heading or fence. */
  after: string;
}

/** Splits a body in the fenced blocks and the text around them. A fence that is never closed throws. */
export function fences(body: string): { outside: string; blocks: Block[] } {
  const blocks: Block[] = [];
  const outside: string[] = [];
  let open: { fence: string; lines: string[] } | null = null;
  let follows: Block | null = null;
  for (const line of body.split('\n')) {
    if (open !== null) {
      if (line !== open.fence) {
        open.lines.push(line);
        continue;
      }
      follows = { fence: open.fence, content: open.lines.join('\n'), after: '' };
      blocks.push(follows);
      open = null;
      continue;
    }
    const start = /^(`{3,})(?:diff)?$/.exec(line)?.[1];
    if (start !== undefined) {
      open = { fence: start, lines: [] };
      follows = null;
      continue;
    }
    outside.push(line);
    if (line.startsWith('#')) follows = null;
    if (follows !== null) follows.after += `${line}\n`;
  }
  if (open !== null) throw new Error('a fence in the body is never closed');
  return { outside: outside.join('\n'), blocks };
}

export const longestBackticks = (text: string) => Math.max(0, ...(text.match(/`+/g) ?? []).map((run) => run.length));

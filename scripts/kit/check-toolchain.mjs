// Safeguards of the toolchain (spec toolchain-bewaking, R-PROV-04, ADR 0111): reports when Node, pnpm or TypeScript lags
// behind the policy "hoogste binnen de vertrouwde major", or when the next major is ready. Reads the Node releases and
// the npm registry (only `GET`); with `--issue` it keeps one issue up to date (workflow `.github/workflows/toolchain.yml`).
// Only `node:` and relative imports, without install. Exit codes: 0 when current (or only a next major, or with
// `--issue` a successful issue), 1 backlog, 2 error (never green without read data, AC-8).
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { canonical } from '../../rails/hooks/lib/bilingual.mjs';
import { fieldOf } from './field.mjs';

const DAY = 86_400_000;
/** A release is old enough from 7 days; backlog counts only 14 days after that. */
const WAIT = 7;
const LIMIT = 14;
export const NODE_URL = 'https://nodejs.org/dist/index.json';
export const NPM_URL = 'https://registry.npmjs.org/';
export const TITLE = 'Toolchain: achterstand of volgende major';
const BOT = 'github-actions[bot]';
const PER_PAGE = 100;
const MAX_PAGES = 10;
const STABLE = /^(\d+)\.(\d+)\.(\d+)$/;
const CODE_NAME = /^[A-Za-z]+$/;
const DAY_FORM = /^\d{4}-\d{2}-\d{2}$/;
const COMPARISON = /^(>=|<=|>|<|=|\^|~)?(\d+\.\d+\.\d+)$/;

/** @typedef {{ code: 0 | 1 | 2, text: string }} Result */
/** @typedef {(file: string) => string} Reader */
/** @typedef {{ node: string, pnpm: string, typescript: string, typescriptEslint: string }} Pins */
/** @typedef {{ version: string, day: string }} Release */
/** @typedef {Release & { lts: false | string }} NodeRelease */
/** @typedef {{ releases: Release[], latest: string }} NpmPackage */
/** @typedef {{ latest: string, peerPin: string, peerLatest: string }} Eslint */
/** @typedef {{ node: NodeRelease[], pnpm: NpmPackage, typescript: NpmPackage, eslint: Eslint }} Sources */
/** @typedef {{ tool: string, pinned: string, permitted: string, since: string, days: number }} Backlog */
/** @typedef {{ tool: string, major: number, reason: string }} NextMajor */
/** @typedef {{ backlog: Backlog[], nextMajor: NextMajor[] }} Verdict */
/** @typedef {{ op: string, version: number[] }} Comparison */

/** An error with a line from the spec ("Fouten"); every error becomes exit code 2. */
export class ToolchainError extends Error {}

/** @param {unknown} error */
function notice(error) {
  return error instanceof Error ? error.message : String(error);
}

// --- versions and ranges ------------------------------------------------------------------------------------------------------

/** The parts of a stable version `x.y.z`, or `null`. @param {string} text @returns {number[] | null} */
export function stable(text) {
  const parts = STABLE.exec(text);
  return parts === null ? null : [Number(parts[1]), Number(parts[2]), Number(parts[3])];
}

/** @param {number[]} a @param {number[]} b */
function compareParts(a, b) {
  for (let i = 0; i < 3; i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) - (b[i] ?? 0);
  return 0;
}

/** Compares two stable versions. @param {string} a @param {string} b */
export function compare(a, b) {
  return compareParts(stable(a) ?? [], stable(b) ?? []);
}

/** @param {string} version */
function major(version) {
  return stable(version)?.[0] ?? -1;
}

/** `^` and `~` with the semver meaning, as two comparisons. @param {string} op @param {number[]} v @returns {Comparison[]} */
function spelledOut(op, v) {
  const [x = 0, y = 0, z = 0] = v;
  if (op === '~')
    return [
      { op: '>=', version: v },
      { op: '<', version: [x, y + 1, 0] },
    ];
  if (op !== '^') return [{ op: op === '' ? '=' : op, version: v }];
  const until = x > 0 ? [x + 1, 0, 0] : y > 0 ? [0, y + 1, 0] : [0, 0, z + 1];
  return [
    { op: '>=', version: v },
    { op: '<', version: until },
  ];
}

/**
 * A range in the allowed form (spec, "Bereiken"): alternatives with `||`, within an alternative comparisons with one
 * space as "and". Every other form throws `onbekende waarde: <bereik>`.
 * @param {string} range @returns {Comparison[][]}
 */
export function readRange(range) {
  const unknown = new ToolchainError(`unknown value: ${range}`);
  return range.split('||').map((alternative) => {
    const parts = alternative.trim().split(' ');
    return parts.flatMap((part) => {
      const match = COMPARISON.exec(part);
      const version = stable(match?.[2] ?? '');
      if (match === null || version === null) throw unknown;
      return spelledOut(match[1] ?? '', version);
    });
  });
}

/** @param {number[]} v @param {Comparison} comparison */
function meets(v, { op, version }) {
  const difference = compareParts(v, version);
  if (op === '>=') return difference >= 0;
  if (op === '<=') return difference <= 0;
  if (op === '>') return difference > 0;
  if (op === '<') return difference < 0;
  return difference === 0;
}

/** Does the stable version fall within the range? @param {string} version @param {Comparison[][]} range */
export function inside(version, range) {
  const v = stable(version);
  return v !== null && range.some((alternative) => alternative.every((part) => meets(v, part)));
}

// --- days -------------------------------------------------------------------------------------------------------------------

/** @param {string} day `JJJJ-MM-DD` @returns {number} day number since 1970-01-01, UTC */
function dayNumber(day) {
  return Date.parse(`${day}T00:00:00Z`) / DAY;
}

/** @param {number} number */
function dayText(number) {
  return new Date(number * DAY).toISOString().slice(0, 10);
}

/** @param {number} now */
export function dayOf(now) {
  return dayText(Math.floor(now / DAY));
}

/** @param {string} day */
function validDay(day) {
  return DAY_FORM.test(day) && !Number.isNaN(dayNumber(day));
}

// --- pins -------------------------------------------------------------------------------------------------------------------

/** @param {Reader} read @param {string} file */
function readText(read, file) {
  try {
    return read(file);
  } catch (error) {
    throw new ToolchainError(`${file}: cannot be read (${notice(error)})`);
  }
}

/** @param {string} file @param {string} name @param {unknown} value */
function pin(file, name, value) {
  if (typeof value !== 'string' || value === '') throw new ToolchainError(`${file}: ${name} is missing`);
  if (stable(value) === null) throw new ToolchainError(`${file}: ${name} ${value} is no version x.y.z`);
  return value;
}

/** @param {string} line */
function withoutQuotes(line) {
  return line.replace(/^(['"])(.*)\1$/, '$2');
}

const LOCK_PATH = ['importers', '.', 'devDependencies', 'typescript'];

/**
 * The resolved TypeScript version in `pnpm-lock.yaml`: `version:` under `importers:` › `.:` › `devDependencies:` ›
 * `typescript:`. A fixed, small reader on indentation (two spaces per level), without a YAML dependency; `null` when it
 * is missing. A lockfile with several documents (`---`) counts the first document that has it.
 * @param {string} text @returns {string | null}
 */
export function lockTypescript(text) {
  let depth = 0;
  for (const line of text.split(/\r?\n/)) {
    const content = line.trim();
    if (content === '' || content.startsWith('#')) continue;
    const indent = line.length - line.trimStart().length;
    if (indent < depth * 2) depth = Math.floor(indent / 2);
    if (indent !== depth * 2) continue;
    if (depth === LOCK_PATH.length && content.startsWith('version:'))
      return withoutQuotes(content.slice('version:'.length).trim());
    if (depth < LOCK_PATH.length && content.endsWith(':') && withoutQuotes(content.slice(0, -1)) === LOCK_PATH[depth])
      depth++;
  }
  return null;
}

/** @param {Reader} read @returns {Pins} */
export function readPins(read) {
  const mise = /^node\s*=\s*(["'])(.*?)\1/m.exec(readText(read, 'mise.toml'))?.[2];
  /** @type {unknown} */
  let packageName;
  try {
    packageName = JSON.parse(readText(read, 'package.json'));
  } catch (error) {
    throw error instanceof ToolchainError
      ? error
      : new ToolchainError(`package.json: no valid JSON (${notice(error)})`);
  }
  const manager = fieldOf(packageName, 'packageManager');
  const pnpm = typeof manager === 'string' && manager.startsWith('pnpm@') ? manager.slice('pnpm@'.length) : undefined;
  return {
    node: pin('mise.toml', 'node', mise),
    pnpm: pin('package.json', 'packageManager pnpm@', pnpm),
    typescriptEslint: pin(
      'package.json',
      'devDependencies.typescript-eslint',
      fieldOf(fieldOf(packageName, 'devDependencies'), 'typescript-eslint'),
    ),
    typescript: pin(
      'pnpm-lock.yaml',
      'importers › . › devDependencies › typescript › version',
      lockTypescript(readText(read, 'pnpm-lock.yaml')),
    ),
  };
}

// --- sources ----------------------------------------------------------------------------------------------------------------

/** @param {string} url @param {typeof globalThis.fetch} fetch @returns {Promise<unknown>} */
async function fetchJson(url, fetch) {
  /** @type {Response} */
  let answer;
  try {
    answer = await fetch(url, { method: 'GET', headers: { accept: 'application/json' } });
  } catch (error) {
    throw new ToolchainError(`Source: ${url}: ${notice(error)}`);
  }
  if (!answer.ok) throw new ToolchainError(`Source: ${url}: HTTP ${String(answer.status)}`);
  try {
    return await answer.json();
  } catch (error) {
    throw new ToolchainError(`Source: ${url}: ${notice(error)}`);
  }
}

/** The Node releases from `index.json` (the `v` drops). @param {unknown} data @returns {NodeRelease[]} */
export function readNode(data) {
  if (!Array.isArray(data)) throw new ToolchainError(`Source: ${NODE_URL}: answer is no list`);
  if (data.length === 0) throw new ToolchainError(`Source: ${NODE_URL}: empty list`);
  return data.map((release) => {
    const version = fieldOf(release, 'version');
    const date = fieldOf(release, 'date');
    const lts = fieldOf(release, 'lts');
    if (typeof version !== 'string' || !version.startsWith('v'))
      throw new ToolchainError(`Source: ${NODE_URL}: missing version`);
    if (typeof date !== 'string' || !validDay(date)) throw new ToolchainError(`Source: ${NODE_URL}: missing date`);
    if (lts !== false && typeof lts !== 'string') throw new ToolchainError(`Source: ${NODE_URL}: missing lts`);
    return { version: version.slice(1), day: date, lts };
  });
}

/** An npm package: the stable versions with their release day from `time`, and `dist-tags.latest`. @param {unknown} data @param {string} url @returns {NpmPackage} */
export function readNpm(data, url) {
  const time = fieldOf(data, 'time');
  const latest = fieldOf(fieldOf(data, 'dist-tags'), 'latest');
  if (typeof time !== 'object' || time === null || Array.isArray(time))
    throw new ToolchainError(`Source: ${url}: missing time`);
  if (typeof latest !== 'string' || latest === '') throw new ToolchainError(`Source: ${url}: missing dist-tags.latest`);
  const releases = Object.entries(time)
    .filter(([version]) => stable(version) !== null)
    .map(([version, time]) => {
      const day = typeof time === 'string' ? time.slice(0, 10) : '';
      if (!validDay(day)) throw new ToolchainError(`Source: ${url}: missing time.${version}`);
      return { version, day };
    });
  if (releases.length === 0) throw new ToolchainError(`Source: ${url}: no stable version in time`);
  return { releases, latest };
}

/** `versions.<v>.peerDependencies.typescript` of typescript-eslint. @param {unknown} data @param {string} url @param {string} version */
function peer(data, url, version) {
  const range = fieldOf(fieldOf(fieldOf(fieldOf(data, 'versions'), version), 'peerDependencies'), 'typescript');
  if (typeof range !== 'string' || range === '')
    throw new ToolchainError(`Source: ${url}: missing versions.${version}.peerDependencies.typescript`);
  return range;
}

/** @param {typeof globalThis.fetch} fetch @param {Pins} pins @returns {Promise<Sources>} */
export async function fetchSources(fetch, pins) {
  const node = readNode(await fetchJson(NODE_URL, fetch));
  const pnpm = readNpm(await fetchJson(`${NPM_URL}pnpm`, fetch), `${NPM_URL}pnpm`);
  const typescript = readNpm(await fetchJson(`${NPM_URL}typescript`, fetch), `${NPM_URL}typescript`);
  const url = `${NPM_URL}typescript-eslint`;
  const data = await fetchJson(url, fetch);
  const { latest } = readNpm(data, url);
  const eslint = { latest, peerPin: peer(data, url, pins.typescriptEslint), peerLatest: peer(data, url, latest) };
  return { node, pnpm, typescript, eslint };
}

// --- assessment (pure) ------------------------------------------------------------------------------------------------------

/** A value in the output must be a stable version (spec, "Waarden in de uitvoer"). @param {string} version */
function outputVersion(version) {
  if (stable(version) === null) throw new ToolchainError(`unknown value: ${version}`);
  return version;
}

/**
 * Backlog of one tool: the successors are the stable versions in the major of the pin, newer than the pin and old enough.
 * @param {{ tool: string, pinned: string, releases: Release[] }} tool @param {number} today @returns {Backlog[]}
 */
function backlogOf({ tool, pinned, releases }, today) {
  const successors = releases
    .filter(({ version }) => major(version) === major(pinned) && compare(version, pinned) > 0)
    .filter(({ day }) => dayNumber(day) + WAIT <= today)
    .toSorted((a, b) => compare(a.version, b.version));
  const first = successors[0];
  const newest = successors.at(-1);
  if (first === undefined || newest === undefined) return [];
  const since = dayNumber(first.day) + WAIT;
  const days = today - since;
  if (days <= LIMIT) return [];
  return [{ tool, pinned, permitted: outputVersion(newest.version), since: dayText(since), days }];
}

/** Node: the highest major above the pin with an LTS release. @param {string} pinned @param {NodeRelease[]} releases @returns {NextMajor[]} */
function nodeMajor(pinned, releases) {
  const top = releases
    .filter(({ version, lts }) => lts !== false && stable(version) !== null && major(version) > major(pinned))
    .toSorted((a, b) => compare(b.version, a.version))[0];
  if (top === undefined || top.lts === false) return [];
  if (!CODE_NAME.test(top.lts)) throw new ToolchainError(`unknown value: ${top.lts}`);
  return [{ tool: 'Node', major: major(top.version), reason: `LTS ${top.lts}` }];
}

/** pnpm: the major of `latest` is higher than that of the pin. @param {string} pinned @param {NpmPackage} pnpm @returns {NextMajor[]} */
function pnpmMajor(pinned, pnpm) {
  const latest = outputVersion(pnpm.latest);
  if (major(latest) <= major(pinned)) return [];
  return [{ tool: 'pnpm', major: major(latest), reason: `latest is ${latest}` }];
}

/** TypeScript: the newest typescript-eslint allows `<major+1>.0.0` and that major has a stable version. @param {string} pinned @param {Sources} sources @returns {NextMajor[]} */
function typescriptMajor(pinned, { typescript, eslint }) {
  const next = major(pinned) + 1;
  const latest = outputVersion(eslint.latest);
  if (!inside(`${String(next)}.0.0`, readRange(eslint.peerLatest))) return [];
  if (!typescript.releases.some(({ version }) => major(version) === next)) return [];
  return [
    {
      tool: 'TypeScript',
      major: next,
      reason: `typescript-eslint ${latest} allows typescript ${eslint.peerLatest}`,
    },
  ];
}

/**
 * The assessment (pure) over the pins, the sources and `now`.
 * @param {{ pins: Pins, sources: Sources, now: number }} input @returns {Verdict}
 */
export function judge({ pins, sources, now }) {
  const today = Math.floor(now / DAY);
  const peer = readRange(sources.eslint.peerPin);
  readRange(sources.eslint.peerLatest);
  const tools = [
    { tool: 'Node', pinned: pins.node, releases: sources.node },
    { tool: 'pnpm', pinned: pins.pnpm, releases: sources.pnpm.releases },
    {
      tool: 'TypeScript',
      pinned: pins.typescript,
      releases: sources.typescript.releases.filter(({ version }) => inside(version, peer)),
    },
  ];
  return {
    backlog: tools.flatMap((tool) => backlogOf(tool, today)),
    nextMajor: [
      ...nodeMajor(pins.node, sources.node),
      ...pnpmMajor(pins.pnpm, sources.pnpm),
      ...typescriptMajor(pins.typescript, sources),
    ],
  };
}

/** What `--json` prints; the field names are fixed in the spec toolchain-bewaking. @param {Verdict} verdict */
function jsonForm({ backlog, nextMajor }) {
  return JSON.stringify({
    achterstand: backlog.map(({ tool, pinned, permitted, since, days }) => ({
      tool,
      gepind: pinned,
      toegestaan: permitted,
      sinds: since,
      dagen: days,
    })),
    volgendeMajor: nextMajor.map(({ tool, major, reason }) => ({ tool, major, reden: reason })),
  });
}

/** The messages, one line each: first backlog, then the next major. @param {Verdict} verdict @returns {string[]} */
export function messages({ backlog, nextMajor }) {
  return [
    ...backlog.map(
      (a) => `backlog: ${a.tool} ${a.pinned}, allowed ${a.permitted}, behind since ${a.since} (${String(a.days)} days)`,
    ),
    ...nextMajor.map((v) => `next major ready: ${v.tool} ${String(v.major)} (${v.reason})`),
  ];
}

/** The messages with the closing line and the exit code without `--issue`. @param {Verdict} verdict @param {Pins} pins @returns {Result} */
export function report(verdict, pins) {
  const lines = messages(verdict);
  const n = String(lines.length);
  if (verdict.backlog.length > 0)
    return {
      code: 1,
      text: [...lines, `Toolchain is behind: ${n} message(s). Update the pin or find out why Renovate is stuck.`].join(
        '\n',
      ),
    };
  if (lines.length > 0)
    return {
      code: 0,
      text: [
        ...lines,
        `Toolchain up to date, next major ready: ${n} message(s). Start the major with the major checklist (R-PROV-04).`,
      ].join('\n'),
    };
  return { code: 0, text: `Toolchain ok: Node ${pins.node}, pnpm ${pins.pnpm}, TypeScript ${pins.typescript}.` };
}

// --- issue ------------------------------------------------------------------------------------------------------------------

/** @param {string[]} lines @param {string} day */
export function issueBody(lines, day) {
  return [...lines.map((line) => `- ${line}`), '', `Updated by the toolchain workflow on ${day}.`].join('\n');
}

/** The messages in an issue body (the list lines). @param {string} body */
export function messagesIn(body) {
  return body
    .split(/\r?\n/)
    .filter((line) => line.startsWith('- '))
    .map((line) => line.slice(2));
}

/** @typedef {{ token: string, repo: string, fetch: typeof globalThis.fetch }} GitHub */

/**
 * One call to the GitHub API; every error throws `GitHub-API: <pad>: …`.
 * @param {string} path @param {GitHub} github @param {{ method?: string, body?: unknown }} [options] @returns {Promise<unknown>}
 */
async function api(path, { token, fetch }, options = {}) {
  try {
    const answer = await fetch(`https://api.github.com/${path}`, {
      method: options.method ?? 'GET',
      headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json' },
      ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
    });
    if (!answer.ok) throw new ToolchainError(`GitHub-API: ${path}: HTTP ${String(answer.status)}`);
    return answer.status === 204 ? null : await answer.json();
  } catch (error) {
    throw error instanceof ToolchainError ? error : new ToolchainError(`GitHub-API: ${path}: ${notice(error)}`);
  }
}

/**
 * The fixed title, Dutch or its English word from the word table (spec english-conversion-expand AC-22, D2); new issues
 * keep the Dutch `TITLE`. @param {unknown} title
 */
const isTitle = (title) => typeof title === 'string' && canonical('toolchainIssueTitle', title) === TITLE;

/** The oldest open issue of the workflow with the fixed title, at most 10 pages of 100. @param {GitHub} github */
async function openIssue(github) {
  const path = `repos/${github.repo}/issues?state=open&creator=${encodeURIComponent(BOT)}`;
  /** @type {unknown[]} */
  const all = [];
  for (let page = 1; page <= MAX_PAGES; page++) {
    const part = await api(`${path}&per_page=${String(PER_PAGE)}&page=${String(page)}`, github);
    if (!Array.isArray(part)) throw new ToolchainError(`GitHub-API: ${path}: answer is no list`);
    all.push(...part);
    if (part.length < PER_PAGE)
      return all
        .filter((issue) => fieldOf(issue, 'pull_request') === undefined && isTitle(fieldOf(issue, 'title')))
        .filter((issue) => fieldOf(fieldOf(issue, 'user'), 'login') === BOT)
        .map((issue) => ({ number: Number(fieldOf(issue, 'number')), body: String(fieldOf(issue, 'body') ?? '') }))
        .toSorted((a, b) => a.number - b.number)[0];
  }
  throw new ToolchainError(`GitHub-API: ${path}: more than ${String(MAX_PAGES)} pages`);
}

/**
 * Keeps the one issue up to date (AC-9) and returns the line about the issue.
 * @param {string[]} lines the messages @param {string} day @param {GitHub} github @returns {Promise<string>}
 */
export async function writeIssue(lines, day, github) {
  const issues = `repos/${github.repo}/issues`;
  const open = await openIssue(github);
  if (open === undefined && lines.length === 0) return 'No issue needed.';
  if (open === undefined) {
    const fresh = await api(issues, github, { method: 'POST', body: { title: TITLE, body: issueBody(lines, day) } });
    const number = fieldOf(fresh, 'number');
    if (typeof number !== 'number') throw new ToolchainError(`GitHub-API: ${issues}: number is missing`);
    return `Issue #${String(number)} created.`;
  }
  const issue = `${issues}/${String(open.number)}`;
  if (lines.length === 0) {
    const close = `No message any more on ${day}: the toolchain follows the policy.`;
    await api(`${issue}/comments`, github, { method: 'POST', body: { body: close } });
    await api(issue, github, { method: 'PATCH', body: { state: 'closed' } });
    return `Issue #${String(open.number)} closed.`;
  }
  if (messagesIn(open.body).join('\n') === lines.join('\n')) return `Issue #${String(open.number)} unchanged.`;
  await api(issue, github, { method: 'PATCH', body: { body: issueBody(lines, day) } });
  const comment = `The messages changed on ${day}; see the description.`;
  await api(`${issue}/comments`, github, { method: 'POST', body: { body: comment } });
  return `Issue #${String(open.number)} updated.`;
}

// --- the whole check --------------------------------------------------------------------------------------------------------

/** @param {string[]} args */
function readOptions(args) {
  const unknown = args.find((arg) => arg !== '--json' && arg !== '--issue');
  if (unknown !== undefined) throw new ToolchainError(`unknown value: ${unknown}`);
  return { json: args.includes('--json'), issue: args.includes('--issue') };
}

/** @param {Record<string, string | undefined>} env */
function githubEnv(env) {
  for (const name of ['GITHUB_TOKEN', 'GITHUB_REPOSITORY'])
    if ((env[name] ?? '') === '') throw new ToolchainError(`${name} is missing`);
  return { token: env['GITHUB_TOKEN'] ?? '', repo: env['GITHUB_REPOSITORY'] ?? '' };
}

/**
 * The whole check: read the pins, fetch the sources, assess and with `--issue` keep the issue up to date. Every error is
 * exit code 2, with `--json` as `{ "fout": … }`.
 * @param {{ args: string[], env: Record<string, string | undefined>, fetch: typeof globalThis.fetch, now: number, read: Reader }} env
 * @returns {Promise<Result>}
 */
export async function run({ args, env, fetch, now, read }) {
  let json = args.includes('--json');
  try {
    const options = readOptions(args);
    json = options.json;
    const github = options.issue ? { ...githubEnv(env), fetch } : null;
    const pins = readPins(read);
    const verdict = judge({ pins, sources: await fetchSources(fetch, pins), now });
    const result = report(verdict, pins);
    const text = json ? jsonForm(verdict) : result.text;
    if (github === null) return { code: result.code, text };
    const line = await writeIssue(messages(verdict), dayOf(now), github).catch((/** @type {unknown} */ error) => {
      throw new ToolchainError(json ? notice(error) : `${result.text}\n${notice(error)}`);
    });
    return { code: 0, text: json ? text : `${text}\n${line}` };
  } catch (error) {
    // Every error is exit code 2, also an unexpected one: never green and never confused with backlog (AC-8).
    return { code: 2, text: json ? JSON.stringify({ fout: notice(error) }) : notice(error) };
  }
}

async function main() {
  const root = path.join(import.meta.dirname, '..', '..');
  const args = process.argv.slice(2);
  const result = await run({
    args,
    env: process.env,
    fetch: globalThis.fetch,
    now: Date.now(),
    read: (file) => readFileSync(path.join(root, file), 'utf8'),
  });
  if (result.code === 0 || args.includes('--json')) console.log(result.text);
  else console.error(result.text);
  process.exitCode = result.code;
}

if (import.meta.main) await main();

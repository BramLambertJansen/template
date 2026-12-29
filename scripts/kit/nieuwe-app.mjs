// The deterministic setup steps of docs/nieuwe-app.md as a script (spec docs/template/specs/nieuwe-app-script.md):
// `node scripts/kit/nieuwe-app.mjs <preflight|poorten|db-bewijs> [opties] [--dry-run]`. Per step ✓, · or ✗ with a repair,
// and a result file `.template/nieuwe-app-<deelcommando>.json` at the git root (outside a repo: ~/setup/.template/).
// Exit 0 when every step is ok or skipped, 1 on an error, 2 on wrong usage (then no result file).
// Only `node:` modules, so that the file also works on its own in ~/setup, before the clone. It never starts a container, a
// package manager or a root command and does not push; other programs only with an argument list, without a shell.
// scripts/poorten.mjs holds the same definition of a free port for scripts/dev.mjs; test/scripts/poorten-module.test.ts
// keeps the two copies equal.
// Tested in test/scripts/nieuwe-app*.test.ts and test/scripts/poorten-module.test.ts.
import { execFileSync } from 'node:child_process';
import {
  accessSync,
  constants,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:net';
import { homedir, networkInterfaces, release, type } from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';

const USAGE = 'Usage: node scripts/kit/nieuwe-app.mjs <preflight|poorten|db-bewijs> [opties] [--dry-run]';
const SLUG = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const MAX_SLUG = 50;
const MIN_INOTIFY = 524288;

export const DEFAULT_PORTS = Object.freeze({ pg: 54322, mailUi: 54324, smtp: 54325, api: 8787, web: 5173 });

/** The keys that `poorten --env` changes in the copy of `.env.example` (spec, behaviour 6). */
export const ENV_KEYS = Object.freeze([
  'PG_PORT',
  'MAIL_UI_PORT',
  'SMTP_PORT',
  'API_PORT',
  'WEB_PORT',
  'DATABASE_URL',
  'AUTH_DATABASE_URL',
  'JOBS_DATABASE_URL',
  'MIGRATOR_DATABASE_URL',
  'SMTP_URL',
  'APP_ORIGIN',
  'AUTH_BASE_URL',
]);

/** Which port the port in a URL key belongs to. @type {ReadonlyMap<string, 'pg' | 'smtp' | 'web'>} */
const URL_AT = new Map([
  ['DATABASE_URL', 'pg'],
  ['AUTH_DATABASE_URL', 'pg'],
  ['JOBS_DATABASE_URL', 'pg'],
  ['MIGRATOR_DATABASE_URL', 'pg'],
  ['SMTP_URL', 'smtp'],
  ['APP_ORIGIN', 'web'],
  ['AUTH_BASE_URL', 'web'],
]);
// Everything up to and including the colon before the port (protocol, user, password, host), then the port.
const URL_PORT = /^([a-z][a-z0-9+.-]*:\/\/(?:[^@/]*@)?[^:/?#]*:)(\d+)/i;

/**
 * @typedef {{ pg: number, mailUi: number, smtp: number, api: number, web: number, origin: string }} PortSet
 * @typedef {(port: number, host: string) => Promise<boolean>} Bind true: listen succeeded (and was released again)
 * @typedef {{ bind?: Bind, ipv6?: boolean }} FreeOptions
 * @typedef {{ id: string, status: 'ok' | 'fout' | 'overgeslagen', melding: string, herstel: string | null }} Step
 * @typedef {{ ok: boolean, stdout: string, stderr: string }} Output
 * @typedef {(...args: string[]) => Output} Program
 * @typedef {{ cwd: string, gitRoot: string | null, root: string, map: string, values: Record<string, unknown> }} Context
 */

// --- helpers ---------------------------------------------------------------------------------------------------------

// Own copy of the shared `veld` (./veld.mjs): this script runs alone in ~/setup before the clone, so it imports only
// `node:` modules (nieuwe-app-script/AC-1).
/** @param {unknown} value @param {string} name @returns {unknown} */
function fieldOf(value, name) {
  if (typeof value !== 'object' || value === null) return undefined;
  return Object.entries(value).find(([key]) => key === name)?.[1];
}

/** @param {unknown} error @param {string} name */
function textField(error, name) {
  const value = fieldOf(error, name);
  return typeof value === 'string' ? value : '';
}

/**
 * Starts a program with an argument list, without a shell and without input.
 * @param {string} commando @param {readonly string[]} args @param {string} cwd
 * @returns {Output}
 */
function run(commando, args, cwd) {
  try {
    const stdout = execFileSync(commando, args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    return { ok: true, stdout, stderr: '' };
  } catch (error) {
    const stderr = textField(error, 'stderr') || (error instanceof Error ? error.message : String(error));
    return { ok: false, stdout: textField(error, 'stdout'), stderr };
  }
}

/** @param {string} text */
function firstLine(text) {
  return text.trim().split('\n')[0] ?? '';
}

/** @param {string} file @returns {string | null} null: not readable */
function readText(file) {
  try {
    return readFileSync(file, 'utf8');
  } catch {
    return null;
  }
}

/** @param {string} file @returns {unknown} */
function readJson(file) {
  const text = readText(file);
  if (text === null) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** `template.repository` from the repo's `.claude/gates.json`, or undefined. @param {string | null} gitRoot */
function templateRepo(gitRoot) {
  if (gitRoot === null) return undefined;
  const repo = fieldOf(fieldOf(readJson(path.join(gitRoot, '.claude/gates.json')), 'template'), 'repository');
  return typeof repo === 'string' && /^[\w.-]+\/[\w.-]+$/.test(repo) ? repo : undefined;
}

/** The sha of HEAD, or null outside a repo or without a commit. @param {string | null} gitRoot @returns {string | null} */
function currentHead(gitRoot) {
  if (gitRoot === null) return null;
  const head = run('git', ['rev-parse', 'HEAD'], gitRoot);
  return head.ok ? head.stdout.trim() : null;
}

/** @param {Record<string, unknown>} values @param {string} name */
function textOption(values, name) {
  const value = values[name];
  return typeof value === 'string' ? value : undefined;
}

// --- output per step and the result file -----------------------------------------------------------------------------

class Trend {
  /** @param {string} commando @param {boolean} dryRun */
  constructor(commando, dryRun) {
    this.commando = commando;
    this.dryRun = dryRun;
    /** @type {Step[]} */
    this.stappen = [];
    /** @type {Record<string, unknown>} */
    this.gegevens = {};
  }

  /** @param {Step} step @param {boolean} writing */
  report(step, writing) {
    const before = this.dryRun && writing ? '(dry-run) ' : '';
    const char = step.status === 'ok' ? '✓' : step.status === 'fout' ? '✗' : '·';
    const tail = step.status === 'overgeslagen' ? ' (skipped)' : '';
    process.stdout.write(`${before}${char} ${step.melding}${tail}\n`);
    if (step.herstel !== null) process.stdout.write(`${before}  → ${step.herstel}\n`);
    this.stappen.push(step);
  }

  /** @param {string} id @param {string} melding @param {boolean} [writing] a step that writes (without --dry-run) */
  ok(id, melding, writing = false) {
    this.report({ id, status: 'ok', melding, herstel: null }, writing);
    return true;
  }

  /** @param {string} id @param {string} melding */
  store(id, melding) {
    this.report({ id, status: 'overgeslagen', melding, herstel: null }, false);
    return true;
  }

  /** @param {string} id @param {string} melding @param {string} herstel */
  error(id, melding, herstel) {
    this.report({ id, status: 'fout', melding, herstel }, false);
    return false;
  }

  /** Writes the result file and the closing line; returns the exit code. @param {string} file @param {string | null} gitRoot */
  close(file, gitRoot) {
    const errors = this.stappen.filter((step) => step.status === 'fout').length;
    const result = {
      schema: 1,
      commando: this.commando,
      tijd: new Date().toISOString(),
      head: currentHead(gitRoot),
      dryRun: this.dryRun,
      uitslag: errors === 0 ? 'ok' : 'fout',
      stappen: this.stappen,
      gegevens: this.gegevens,
    };
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, `${JSON.stringify(result, null, 2)}\n`);
    const name = `nieuwe-app-${this.commando}.json`;
    const where = gitRoot === null ? `~/setup/.template/${name}` : `.template/${name}`;
    const slot =
      errors === 0
        ? `nieuwe-app ${this.commando}: ok (${String(this.stappen.length)} steps)`
        : `✗ nieuwe-app ${this.commando}: ${String(errors)} error(s)`;
    process.stdout.write(`${slot} → ${where}\n`);
    return errors === 0 ? 0 : 1;
  }
}

// --- poorten: the definition of a free port, the choice and .env.local -----------------------------------------------

/** @type {Bind} */
function realBind(port, host) {
  return new Promise((done) => {
    const server = createServer();
    server.once('error', () => {
      done(false);
    });
    server.listen({ port: port, host, exclusive: true }, () => {
      server.close(() => {
        done(true);
      });
    });
  });
}

function hasIpv6() {
  return Object.values(networkInterfaces()).some((list) => (list ?? []).some((address) => address.address === '::1'));
}

/**
 * Free is: listen succeeds on 127.0.0.1 and 0.0.0.0, and when the machine has IPv6 also on ::1 and :: (Vite binds to localhost,
 * often ::1).
 * @param {number} port @param {FreeOptions} [options]
 */
export async function isFree(port, options = {}) {
  const bind = options.bind ?? realBind;
  const hosts = ['127.0.0.1', '0.0.0.0', ...((options.ipv6 ?? hasIpv6()) ? ['::1', '::'] : [])];
  for (const host of hosts) if (!(await bind(port, host))) return false;
  return true;
}

/** @param {number} plus @returns {PortSet} */
function portSet(plus) {
  const p = DEFAULT_PORTS;
  const web = p.web + plus;
  return {
    pg: p.pg + plus,
    mailUi: p.mailUi + plus,
    smtp: p.smtp + plus,
    api: p.api + plus,
    web,
    origin: `http://localhost:${String(web)}`,
  };
}

/** @param {PortSet} set */
function five(set) {
  return [set.pg, set.mailUi, set.smtp, set.api, set.web];
}

/** The occupied ports of a set. @param {PortSet} set @param {FreeOptions} options */
async function occupied(set, options) {
  const busyPorts = [];
  for (const port of five(set)) if (!(await isFree(port, options))) busyPorts.push(port);
  return busyPorts;
}

/**
 * The first k in 0..9 for which all five ports base + 10·k are free; otherwise null.
 * @param {FreeOptions} [options] @returns {Promise<PortSet | null>}
 */
export async function choosePortSet(options = {}) {
  for (let k = 0; k < 10; k++) {
    const set = portSet(10 * k);
    if ((await occupied(set, options)).length === 0) return set;
  }
  return null;
}

/**
 * Only for tests: NIEUWE_APP_BEZETTE_POORTEN (commas, empty = nothing occupied) replaces the real bind, so that the port choice
 * does not depend on what runs on the host, such as its own local stack (#856). Not set: the real bind.
 * scripts/dev.mjs uses it too, so that its port check in tests does not race with other tests that occupy ports.
 * @returns {FreeOptions}
 */
export function testBind() {
  const list = process.env['NIEUWE_APP_BEZETTE_POORTEN'];
  if (list === undefined) return {};
  const occupied = new Set(
    list
      .split(',')
      .filter((part) => part.trim() !== '')
      .map(Number),
  );
  return { bind: (port) => Promise.resolve(!occupied.has(port)), ipv6: false };
}

/**
 * The copy of `.env.example` for a port set: only the lines of ENV_SLEUTELS change; URLs keep protocol,
 * host, user, password and path.
 * @param {string} example @param {PortSet} ports
 */
export function makeEnvLocal(example, ports) {
  const fixed = new Map([
    ['PG_PORT', String(ports.pg)],
    ['MAIL_UI_PORT', String(ports.mailUi)],
    ['SMTP_PORT', String(ports.smtp)],
    ['API_PORT', String(ports.api)],
    ['WEB_PORT', String(ports.web)],
    ['APP_ORIGIN', ports.origin],
    ['AUTH_BASE_URL', ports.origin],
  ]);
  return example
    .split('\n')
    .map((line) => {
      const is = line.indexOf('=');
      const key = is < 1 ? '' : line.slice(0, is);
      const value = fixed.get(key);
      if (value !== undefined) return `${key}=${value}`;
      const kind = URL_AT.get(key);
      if (kind === undefined) return line;
      return `${key}=${withPort(line.slice(is + 1), ports[kind])}`;
    })
    .join('\n');
}

/** @param {string} url @param {number} port */
function withPort(url, port) {
  return url.replace(URL_PORT, (_everything, /** @type {string} */ before) => `${before}${String(port)}`);
}

/** The last value of a key, as an env file counts it. @param {string} text @param {string} key */
function envValue(text, key) {
  let value;
  for (const line of text.split('\n')) if (line.startsWith(`${key}=`)) value = line.slice(key.length + 1).trim();
  return value;
}

/** A port key, like `port()` in scripts/doctor.sh: only a line with digits counts. @param {string} text @param {string} key */
function envPort(text, key) {
  let port;
  for (const line of text.split('\n')) {
    const m = line.startsWith(`${key}=`) ? /^[0-9]+$/.exec(line.slice(key.length + 1).trim()) : null;
    if (m !== null) port = Number(m[0]);
  }
  return port;
}

/** @param {string | undefined} url */
function urlPort(url) {
  const m = url === undefined ? null : URL_PORT.exec(url);
  return m === null ? undefined : Number(m[2]);
}

/**
 * The ports from an existing `.env.local`. A missing API_PORT or WEB_PORT gets the default value; a missing
 * or unreadable PG_PORT, MAIL_UI_PORT or SMTP_PORT goes into `ontbreekt` (no fallback: the sandbox can mask the file).
 * @param {string | null} text
 * @returns {{ missing: string[] } | { missing: [], set: PortSet, incorrect: string[] }}
 */
function readEnvLocal(text) {
  const mandatory = ['PG_PORT', 'MAIL_UI_PORT', 'SMTP_PORT'];
  const content = text ?? '';
  const [pg, mailUi, smtp] = mandatory.map((key) => envPort(content, key));
  if (pg === undefined || mailUi === undefined || smtp === undefined)
    return { missing: mandatory.filter((key) => envPort(content, key) === undefined) };
  const api = envPort(content, 'API_PORT') ?? DEFAULT_PORTS.api;
  const web = envPort(content, 'WEB_PORT') ?? DEFAULT_PORTS.web;
  const set = { pg, mailUi, smtp, api, web, origin: `http://localhost:${String(web)}` };
  // A URL key that is not there cannot deviate; a URL without a port or with another port can.
  const incorrect = [...URL_AT].flatMap(([key, kind]) => {
    const value = envValue(content, key);
    return value === undefined || urlPort(value) === set[kind] ? [] : [key];
  });
  return { missing: [], set, incorrect };
}

/** An existing `.env.local`: choose nothing, write nothing, only take over the ports. @param {Trend} v @param {string} file */
function takeOver(v, file) {
  const parsed = readEnvLocal(readText(file));
  if (!('set' in parsed)) {
    v.error(
      'env-bestaand',
      `.env.local not readable or without ${parsed.missing.join(', ')}`,
      'run poorten outside the sandbox, or pass db-bewijs --pg <port> from the handover of the owner',
    );
    return;
  }
  if (parsed.incorrect.length > 0) {
    v.error(
      'env-bestaand',
      `.env.local exists with ports that do not match: ${parsed.incorrect.join(', ')}`,
      'not overwritten; ask the owner for the port change',
    );
    return;
  }
  const { set } = parsed;
  v.gegevens = { ...set };
  v.ok('env-bestaand', `.env.local exists; ports taken over (pg ${String(set.pg)}, web ${String(set.web)})`);
}

/**
 * `true` only when the path does not exist (ENOENT); an unreadable or masked file counts as present. A read attempt instead
 * of a separate existence check: then there is no window between checking and writing (the write uses `wx`).
 * @param {string} file
 */
function missing(file) {
  try {
    readFileSync(file);
    return false;
  } catch (error) {
    return error instanceof Error && 'code' in error && error.code === 'ENOENT';
  }
}

/** @param {Trend} v @param {Context} ctx */
async function ports(v, ctx) {
  const file = path.join(ctx.root, '.env.local');
  if (!missing(file)) {
    takeOver(v, file);
    return;
  }
  const set = await choosePortSet(testBind());
  if (set === null) {
    v.error(
      'keuze',
      'no free port set between +0 and +90',
      'stop an old stack of this slug or ask the owner (docs/nieuwe-app.md, Fout → oorzaak)',
    );
    return;
  }
  v.gegevens = { ...set };
  const plus = set.pg - DEFAULT_PORTS.pg;
  const [pg, mailUi, smtp, api, web] = five(set).map(String);
  v.ok('keuze', `ports free (+${String(plus)}): pg ${pg}, mail-UI ${mailUi}, smtp ${smtp}, api ${api}, web ${web}`);
  if (ctx.values['env'] !== true) return;
  const example = readText(path.join(ctx.root, '.env.example'));
  if (example === null) {
    v.error('env', '.env.example not found', 'run from the app directory (~/code/<slug>)');
    return;
  }
  // `wx`: never overwrite an existing file, not even when it appeared between the check and here.
  if (!v.dryRun) writeFileSync(file, makeEnvLocal(example, set), { flag: 'wx' });
  v.ok('env', '.env.local from .env.example with the chosen ports', true);
}

// --- db-bewijs (playbook 8) ------------------------------------------------------------------------------------------

const REPAIR_FINDING =
  'a deviation is a finding about the template: do not repair, note it for the handover (docs/nieuwe-app.md, Fase 8)';
const ROLE = 'set local role app_authenticated';
const COMMAND_TAGS = new Set(['BEGIN', 'SET', 'COMMIT', 'ROLLBACK']);

/**
 * @typedef {{ id: string, who: 'migrator' | 'api', sql: string[], melding: string, matches: (value: string, r: Output) => boolean }} Claim
 */

/** The six assertions from playbook 8. @param {number} migrations @param {string} apiUser @returns {Claim[]} */
function claims(migrations, apiUser) {
  const n = String(migrations);
  /** @param {string} expected @returns {Claim['matches']} */
  const equal = (expected) => (value, r) => r.ok && value === expected;
  return [
    {
      id: 'migraties',
      who: 'migrator',
      sql: ['select count(*) from schema_migrations'],
      melding: `all ${n} migrations from db/migrations applied`,
      matches: equal(n),
    },
    {
      id: 'schemas',
      who: 'migrator',
      sql: [
        "select string_agg(nspname, ',' order by nspname) from pg_namespace where nspname in ('app','better_auth','tap')",
      ],
      melding: 'the schemas app, better_auth and tap exist',
      matches: equal('app,better_auth,tap'),
    },
    {
      id: 'geen-superuser',
      who: 'migrator',
      sql: ['select rolsuper from pg_roles where rolname = current_user'],
      melding: 'the migrator is no superuser (RLS applies to it too)',
      matches: equal('f'),
    },
    {
      id: 'api-zonder-rol',
      who: 'api',
      sql: ['select app.current_user_id()'],
      melding: `${apiUser} sees nothing without a role switch (permission denied for schema app)`,
      matches: (_value, r) => !r.ok && r.stderr.includes('permission denied for schema app'),
    },
    {
      id: 'rol-zonder-gebruiker',
      who: 'api',
      sql: ['begin', ROLE, "select coalesce(app.current_user_id(), '<null>')", 'rollback'],
      melding: 'with SET LOCAL ROLE the schema works, without a user (<null>)',
      matches: equal('<null>'),
    },
    {
      id: 'rolwissel-lokaal',
      who: 'api',
      sql: ['begin', ROLE, 'commit', 'select current_user'],
      melding: `the role switch does not persist (current_user is ${apiUser})`,
      matches: equal(apiUser),
    },
  ];
}

/**
 * The PG port: --pg, else the result of `poorten`; never `.env.local`. The result counts only when it is fresh:
 * outcome ok, no dry run and the same head as now (both null outside a repo).
 * @param {Context} ctx
 */
function pgPort(ctx) {
  const option = textOption(ctx.values, 'pg');
  if (option !== undefined) return Number(option);
  const result = readJson(path.join(ctx.map, '.template', 'nieuwe-app-poorten.json'));
  if (fieldOf(result, 'uitslag') !== 'ok' || fieldOf(result, 'dryRun') !== false) return undefined;
  if (fieldOf(result, 'head') !== currentHead(ctx.gitRoot)) return undefined;
  const pg = fieldOf(fieldOf(result, 'gegevens'), 'pg');
  return typeof pg === 'number' && Number.isInteger(pg) ? pg : undefined;
}

/** Users and passwords from `.env.example` (local demo values), with the PG port in them. @param {string} root @param {number} pg */
function databaseUrls(root, pg) {
  const example = readText(path.join(root, '.env.example')) ?? '';
  const [migrator, api] = ['MIGRATOR_DATABASE_URL', 'DATABASE_URL'].map((key) => envValue(example, key));
  if (urlPort(migrator) === undefined || urlPort(api) === undefined) return null;
  if (migrator === undefined || api === undefined) return null;
  const user = /^[a-z]+:\/\/([^:@/]*)/i.exec(api)?.[1] ?? '';
  return { migrator: withPort(migrator, pg), api: withPort(api, pg), gebruiker: user };
}

/** @param {Trend} v @param {Context} ctx */
function dbEvidence(v, ctx) {
  const pg = pgPort(ctx);
  if (pg === undefined) return v.error('pg-poort', 'PG port unknown', 'first poorten, or pass --pg <port>');
  const urls = databaseUrls(ctx.root, pg);
  if (urls === null)
    return v.error(
      'env-example',
      '.env.example without MIGRATOR_DATABASE_URL or DATABASE_URL',
      'run from the app directory (~/code/<slug>)',
    );
  let migrations = 0;
  try {
    migrations = readdirSync(path.join(ctx.root, 'db/migrations')).filter((name) => name.endsWith('.sql')).length;
  } catch {
    // no directory: zero migrations expected, the comparison reports the difference
  }
  for (const claim of claims(migrations, urls.gebruiker)) {
    const url = claim.who === 'migrator' ? urls.migrator : urls.api;
    const sql = claim.sql.flatMap((line) => ['-c', line]);
    const r = run('psql', [url, '-X', '-q', '-At', '-v', 'ON_ERROR_STOP=1', ...sql], ctx.root);
    const lines = r.stdout.split('\n').map((line) => line.trim());
    const value = lines.filter((line) => line !== '' && !COMMAND_TAGS.has(line)).at(-1) ?? '';
    if (claim.matches(value, r)) v.ok(claim.id, claim.melding);
    else {
      const got = r.ok ? `output "${value}"` : firstLine(r.stderr);
      v.error(claim.id, `not proven on port ${String(pg)}: ${claim.melding}; ${got}`, REPAIR_FINDING);
    }
  }
  return true;
}

// --- preflight (read-only) -------------------------------------------------------------------------------------------

/** @param {string} file */
function executable(file) {
  try {
    accessSync(file, constants.X_OK);
    return statSync(file).isFile();
  } catch {
    return false;
  }
}

/** @param {string} name */
function onPath(name) {
  const dirs = (process.env['PATH'] ?? '').split(path.delimiter);
  return dirs.some((map) => map !== '' && executable(path.join(map, name)));
}

/** A field from os-release, without quotes. @param {string} text @param {string} name */
function osField(text, name) {
  return new RegExp(`^${name}=["']?([^"'\\n]*)["']?$`, 'm').exec(text)?.[1];
}

/** @param {Trend} v */
function stepOs(v) {
  const text = readText(process.env['NIEUWE_APP_OS_RELEASE'] ?? '/etc/os-release');
  const version = text === null ? undefined : osField(text, 'VERSION_ID');
  if (text !== null && osField(text, 'ID') === 'ubuntu' && (version === '24.04' || version === '26.04'))
    return v.ok('os', `Ubuntu ${version}`);
  const name =
    text === null
      ? `${type()} ${release()}`
      : `${osField(text, 'NAME') ?? osField(text, 'ID') ?? 'unknown'} ${version ?? 'unknown'}`;
  return v.error(
    'os',
    `operating system not supported: ${name}`,
    'this setup supports Ubuntu 24.04 and 26.04 (START-NIEUWE-APP.md)',
  );
}

/** @param {Trend} v @param {Context} ctx */
function stepMachine(v, ctx) {
  const worktree = process.env['NIEUWE_APP_WERKMAP'] ?? ctx.cwd;
  if (/^\/mnt\/[a-zA-Z](?:\/|$)/.test(worktree))
    v.error(
      'pad',
      `the working directory is on a Windows drive (${worktree})`,
      'work on ext4: ~/setup or ~/code/<slug> (docs/nieuwe-app.md, Harde regels)',
    );
  else v.ok('pad', 'the working directory is not on a Windows drive');

  const pid1 = (readText(process.env['NIEUWE_APP_PID1_COMM'] ?? '/proc/1/comm') ?? '').trim();
  if (process.env['WSL_DISTRO_NAME'] === undefined) v.store('systemd', 'no WSL: PID 1 not checked');
  else if (pid1 === 'systemd') v.ok('systemd', 'systemd is PID 1');
  else
    v.error(
      'systemd',
      `systemd is not PID 1 (${pid1 || 'unknown'})`,
      'turn systemd on in /etc/wsl.conf and restart WSL (docs/nieuwe-app.md, Fase 3)',
    );

  const mist = ['git', 'gh', 'jq', 'bwrap', 'socat', 'psql'].filter((name) => !onPath(name));
  if (!executable(path.join(homedir(), '.local/bin/mise'))) mist.push('mise (~/.local/bin/mise)');
  if (mist.length > 0)
    v.error('tools', `tools missing: ${mist.join(', ')}`, 'the owner installs them (docs/nieuwe-app.md, Fase 3)');
  else v.ok('tools', 'git, gh, jq, bwrap, socat, psql and mise present');

  const file = process.env['NIEUWE_APP_INOTIFY_WATCHES'] ?? '/proc/sys/fs/inotify/max_user_watches';
  const watches = Number((readText(file) ?? '').trim() || '0');
  if (watches >= MIN_INOTIFY) v.ok('inotify', `inotify max_user_watches ${String(watches)}`);
  else
    v.error(
      'inotify',
      `inotify max_user_watches ${String(watches)}, expected at least ${String(MIN_INOTIFY)}`,
      'fs.inotify.max_user_watches=524288 (docs/nieuwe-app.md, Fase 3)',
    );
}

/**
 * Outside a repo there is no `.claude/gates.json`: then preflight checks the starter that START-NIEUWE-APP.md names in "You start a
 * new application from [<owner>/<repo>]", next to this script or in ~/setup (step 6 puts both there). Not the repo of the
 * download links: those fetch the guide from the template. No literal repo here: a fork only adjusts that page.
 */
function starterOutputStart() {
  for (const map of [import.meta.dirname, path.join(homedir(), 'setup')]) {
    const text = readText(path.join(map, 'START-NIEUWE-APP.md')) ?? '';
    const repo = /^You start a new application from \[([\w.-]+\/[\w.-]+)\]/m.exec(text)?.[1];
    if (repo !== undefined) return repo;
  }
  return undefined;
}

/** @param {Trend} v @param {Program} gh @param {string | undefined} repo */
function stepTemplate(v, gh, repo) {
  if (repo === undefined)
    return v.error(
      'template',
      'starter unknown: no .claude/gates.json, and no START-NIEUWE-APP.md next to the script that names the starter',
      'run preflight from ~/setup (START-NIEUWE-APP.md, step 6) or from the app repo',
    );
  const template = gh('api', `repos/${repo}`, '--jq', '.is_template');
  if (template.ok && template.stdout.trim() === 'true') return v.ok('template', `${repo} is a template repo`);
  if (template.ok)
    return v.error(
      'template',
      `${repo} is not a template repo`,
      'handover: turn on Settings → Template repository (docs/nieuwe-app.md, 4.2)',
    );
  return v.error(
    'template',
    `${repo} cannot be read: ${firstLine(template.stderr)}`,
    'check gh auth status and the network; run preflight again',
  );
}

/** @param {Trend} v @param {Program} gh @param {Context} ctx */
function stepGithub(v, gh, ctx) {
  const status = gh('auth', 'status');
  const login =
    'handover: gh auth login --hostname github.com --git-protocol https --web --scopes workflow (docs/nieuwe-app.md, 4.1)';
  if (!status.ok) v.error('gh-login', 'gh is not logged in', login);
  else if (!/Token scopes:.*\bworkflow\b/.test(`${status.stdout}\n${status.stderr}`))
    v.error('gh-login', 'the gh login lacks the scope workflow', login);
  else v.ok('gh-login', 'gh logged in with scope workflow');

  stepTemplate(v, gh, templateRepo(ctx.gitRoot) ?? starterOutputStart());

  if (textOption(ctx.values, 'zichtbaarheid') !== 'private') {
    v.store('plan', 'visibility public: the plan does not count');
    return;
  }
  const plan = gh('api', 'user', '--jq', '.plan.name');
  const name = plan.ok ? plan.stdout.trim() : '';
  if (name === '' || name === 'null')
    v.error(
      'plan',
      'plan unknown',
      'the owner reads the plan at https://github.com/settings/billing (docs/nieuwe-app.md, 4.1)',
    );
  else {
    v.gegevens['plan'] = name;
    v.ok('plan', `plan ${name} (free: no ruleset on a private repo; docs/nieuwe-app.md, 4.1)`);
  }
}

/** `owner/repo` from a GitHub URL, in lower case. @param {string} url */
function githubRepo(url) {
  return /github\.com[:/]([^/]+\/[^/]+?)(?:\.git)?\/?$/.exec(url.trim())?.[1]?.toLowerCase();
}

/** @param {Trend} v @param {Program} gh @param {string | undefined} slug */
function stepSlug(v, gh, slug) {
  const overwrite =
    'stop and ask the owner; never overwrite a directory or repo (docs/nieuwe-app.md, Standaardwaarden)';
  if (slug === undefined) return v.store('slug', 'no --slug given');
  if (!SLUG.test(slug) || slug.length > MAX_SLUG)
    return v.error(
      'slug',
      `slug "${slug}" invalid: lower case letters, digits and hyphens, starts with a letter, at most ${String(MAX_SLUG)} characters`,
      'choose a valid slug (docs/nieuwe-app.md, Standaardwaarden)',
    );
  const user = gh('api', 'user', '--jq', '.login');
  const login = user.ok ? user.stdout.trim() : '';
  if (login === '') return v.error('slug', 'the gh login cannot be read', 'check gh auth status; run preflight again');
  v.gegevens['login'] = login;
  const map = path.join(homedir(), 'code', slug);
  if (existsSync(map)) {
    const origin = githubRepo(run('git', ['config', '--get', 'remote.origin.url'], map).stdout);
    if (origin === `${login}/${slug}`.toLowerCase()) return v.store('slug', 'resuming: check SETUP-PROGRESS.md');
    return v.error('slug', `~/code/${slug} exists with another origin`, overwrite);
  }
  const repo = gh('api', `repos/${login}/${slug}`, '--jq', '.full_name');
  if (repo.ok) return v.error('slug', `${login}/${slug} already exists on GitHub`, overwrite);
  if (!repo.stderr.includes('404'))
    return v.error(
      'slug',
      `${login}/${slug} cannot be checked: ${firstLine(repo.stderr)}`,
      'check gh auth status and the network; run preflight again',
    );
  return v.ok('slug', `slug ${slug} is free: ~/code/${slug} and ${login}/${slug} do not exist`);
}

/** @param {Trend} v @param {Context} ctx */
async function preflight(v, ctx) {
  /** @type {Program} */
  const gh = (...args) => run('gh', args, ctx.cwd);
  stepOs(v);
  stepMachine(v, ctx);
  stepGithub(v, gh, ctx);
  stepSlug(v, gh, textOption(ctx.values, 'slug'));
  const busyPorts = await occupied(portSet(0), {});
  if (busyPorts.length === 0) v.ok('poorten', 'the five default ports are free');
  else v.store('poorten', `default port taken (${busyPorts.join(', ')}): poorten moves to a free set`);
}

// --- entry point -----------------------------------------------------------------------------------------------------

/**
 * @typedef {{ options: Record<string, { type: 'string' | 'boolean' }>, run: (v: Trend, ctx: Context) => unknown }} Subcommand
 */
/** @type {ReadonlyMap<string, Subcommand>} */
const SUBCOMMANDS = new Map([
  ['preflight', { options: { slug: { type: 'string' }, zichtbaarheid: { type: 'string' } }, run: preflight }],
  ['poorten', { options: { env: { type: 'boolean' } }, run: ports }],
  ['db-bewijs', { options: { pg: { type: 'string' } }, run: dbEvidence }],
]);

// English names (spec english-conversion-expand, AC-19, AC-35): the Dutch word stays canonical (D2), so the
// result file, `commando` and notices stay Dutch. This file works on its own in ~/setup and does not import the table;
// the pairs are a part of `newAppSubcommands` and `newAppFlags` in rails/hooks/lib/bilingual.mjs (D22).
/** @type {ReadonlyMap<string, string>} English subcommand → Dutch */
const ENGLISH_SUBCOMMANDS = new Map([
  ['ports', 'poorten'],
  ['db-proof', 'db-bewijs'],
]);
/** @type {ReadonlyArray<readonly [string, string]>} [Dutch, English]; every flag here takes a value */
const ENGLISH_FLAGS = [
  // One pair per line: test/scripts/expand-cli.test.ts reads this literal.
  ['--zichtbaarheid', '--visibility'],
];

/**
 * The arguments with every English flag (also `--vlag=waarde`) as a Dutch one, up to a bare `--`. A flag under both
 * names is a usage error (D23). @param {string[]} args @returns {string[] | string} a text on wrong usage
 */
function dutchFlags(args) {
  const end = args.indexOf('--');
  const heading = end === -1 ? args : args.slice(0, end);
  const flags = heading.map((arg) => arg.split('=')[0] ?? arg);
  for (const [nl, en] of ENGLISH_FLAGS)
    if (flags.includes(nl) && flags.includes(en)) return `nieuwe-app.mjs: flag "${nl}" and "${en}" both given`;
  const translated = heading.map((arg, i) => {
    const nl = ENGLISH_FLAGS.find(([, en]) => en === flags[i])?.[0];
    return nl === undefined ? arg : `${nl}${arg.slice(flags[i]?.length ?? 0)}`;
  });
  return end === -1 ? translated : [...translated, ...args.slice(end)];
}

/** @param {string | null} reason @returns {2} */
function usage(reason) {
  if (reason !== null) process.stderr.write(`✗ nieuwe-app: ${reason}\n`);
  process.stderr.write(`${USAGE}\n`);
  return 2;
}

/**
 * The options of a subcommand; a text on wrong usage.
 * @param {Subcommand} subcommand @param {string[]} rawArgs
 * @returns {Record<string, unknown> | string}
 */
function readOptions(subcommand, rawArgs) {
  const args = dutchFlags(rawArgs);
  if (typeof args === 'string') return args;
  /** @type {Record<string, unknown>} */
  let values;
  try {
    const options = { ...subcommand.options, 'dry-run': { type: /** @type {const} */ ('boolean') } };
    values = parseArgs({ args, options, strict: true, allowPositionals: false }).values;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  const pg = textOption(values, 'pg');
  if (pg !== undefined && !(/^[0-9]{1,5}$/.test(pg) && Number(pg) >= 1 && Number(pg) <= 65535))
    return `--pg ${pg}: no port (1 to 65535 inclusive)`;
  const visibility = textOption(values, 'zichtbaarheid');
  if (visibility !== undefined && visibility !== 'public' && visibility !== 'private')
    return `--zichtbaarheid ${visibility}: choose public or private`;
  return values;
}

/** @param {string[]} argv @returns {Promise<number>} the exit code */
async function main(argv) {
  const [given = '', ...rest] = argv;
  const name = ENGLISH_SUBCOMMANDS.get(given) ?? given;
  const subcommand = SUBCOMMANDS.get(name);
  if (subcommand === undefined) return usage(null);
  const cwd = process.cwd();
  const top = run('git', ['rev-parse', '--show-toplevel'], cwd);
  const gitRoot = top.ok && top.stdout.trim() !== '' ? top.stdout.trim() : null;
  const map = gitRoot ?? path.join(homedir(), 'setup');
  const file = path.join(map, '.template', `nieuwe-app-${name}.json`);
  // First remove our own old result: an aborted run or wrong usage leaves no old file behind.
  rmSync(file, { force: true });
  const values = readOptions(subcommand, rest);
  if (typeof values === 'string') return usage(values);
  const v = new Trend(name, values['dry-run'] === true);
  try {
    await subcommand.run(v, { cwd, gitRoot, root: gitRoot ?? cwd, map, values });
  } catch (error) {
    const melding = error instanceof Error ? error.message : String(error);
    v.error('onverwacht', `unexpected error: ${melding}`, 'read the notice; if it persists, stop and ask the owner');
  }
  return v.close(file, gitRoot);
}

if (import.meta.main) process.exitCode = await main(process.argv.slice(2));

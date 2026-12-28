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

const GEBRUIK = 'Usage: node scripts/kit/nieuwe-app.mjs <preflight|poorten|db-bewijs> [opties] [--dry-run]';
// Equal to scripts/kit/app-init.mjs (copied, not imported: this file works on its own; a test keeps them equal).
const SLUG = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const MAX_SLUG = 50;
const MIN_INOTIFY = 524288;

export const STANDAARD_POORTEN = Object.freeze({ pg: 54322, mailUi: 54324, smtp: 54325, api: 8787, web: 5173 });

/** The keys that `poorten --env` changes in the copy of `.env.example` (spec, behaviour 6). */
export const ENV_SLEUTELS = Object.freeze([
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
const URL_BIJ = new Map([
  ['DATABASE_URL', 'pg'],
  ['AUTH_DATABASE_URL', 'pg'],
  ['JOBS_DATABASE_URL', 'pg'],
  ['MIGRATOR_DATABASE_URL', 'pg'],
  ['SMTP_URL', 'smtp'],
  ['APP_ORIGIN', 'web'],
  ['AUTH_BASE_URL', 'web'],
]);
// Everything up to and including the colon before the port (protocol, user, password, host), then the port.
const URL_POORT = /^([a-z][a-z0-9+.-]*:\/\/(?:[^@/]*@)?[^:/?#]*:)(\d+)/i;

/**
 * @typedef {{ pg: number, mailUi: number, smtp: number, api: number, web: number, origin: string }} Poortenset
 * @typedef {(poort: number, host: string) => Promise<boolean>} Bind true: listen succeeded (and was released again)
 * @typedef {{ bind?: Bind, ipv6?: boolean }} VrijOpties
 * @typedef {{ id: string, status: 'ok' | 'fout' | 'overgeslagen', melding: string, herstel: string | null }} Stap
 * @typedef {{ ok: boolean, stdout: string, stderr: string }} Uitvoer
 * @typedef {(...args: string[]) => Uitvoer} Programma
 * @typedef {{ cwd: string, gitRoot: string | null, root: string, map: string, waarden: Record<string, unknown> }} Context
 */

// --- helpers ---------------------------------------------------------------------------------------------------------

// Own copy of the shared `veld` (./veld.mjs): this script runs alone in ~/setup before the clone, so it imports only
// `node:` modules (nieuwe-app-script/AC-1).
/** @param {unknown} waarde @param {string} naam @returns {unknown} */
function veld(waarde, naam) {
  if (typeof waarde !== 'object' || waarde === null) return undefined;
  return Object.entries(waarde).find(([sleutel]) => sleutel === naam)?.[1];
}

/** @param {unknown} fout @param {string} naam */
function tekstVeld(fout, naam) {
  const waarde = veld(fout, naam);
  return typeof waarde === 'string' ? waarde : '';
}

/**
 * Starts a program with an argument list, without a shell and without input.
 * @param {string} commando @param {readonly string[]} args @param {string} cwd
 * @returns {Uitvoer}
 */
function voer(commando, args, cwd) {
  try {
    const stdout = execFileSync(commando, args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    return { ok: true, stdout, stderr: '' };
  } catch (fout) {
    const stderr = tekstVeld(fout, 'stderr') || (fout instanceof Error ? fout.message : String(fout));
    return { ok: false, stdout: tekstVeld(fout, 'stdout'), stderr };
  }
}

/** @param {string} tekst */
function eersteRegel(tekst) {
  return tekst.trim().split('\n')[0] ?? '';
}

/** @param {string} bestand @returns {string | null} null: not readable */
function leesTekst(bestand) {
  try {
    return readFileSync(bestand, 'utf8');
  } catch {
    return null;
  }
}

/** @param {string} bestand @returns {unknown} */
function leesJson(bestand) {
  const tekst = leesTekst(bestand);
  if (tekst === null) return undefined;
  try {
    return JSON.parse(tekst);
  } catch {
    return undefined;
  }
}

/** `template.repository` from the repo's `.claude/gates.json`, or undefined. @param {string | null} gitRoot */
function templateRepo(gitRoot) {
  if (gitRoot === null) return undefined;
  const repo = veld(veld(leesJson(path.join(gitRoot, '.claude/gates.json')), 'template'), 'repository');
  return typeof repo === 'string' && /^[\w.-]+\/[\w.-]+$/.test(repo) ? repo : undefined;
}

/** The sha of HEAD, or null outside a repo or without a commit. @param {string | null} gitRoot @returns {string | null} */
function huidigeHead(gitRoot) {
  if (gitRoot === null) return null;
  const head = voer('git', ['rev-parse', 'HEAD'], gitRoot);
  return head.ok ? head.stdout.trim() : null;
}

/** @param {Record<string, unknown>} waarden @param {string} naam */
function tekstOptie(waarden, naam) {
  const waarde = waarden[naam];
  return typeof waarde === 'string' ? waarde : undefined;
}

// --- output per step and the result file -----------------------------------------------------------------------------

class Verloop {
  /** @param {string} commando @param {boolean} dryRun */
  constructor(commando, dryRun) {
    this.commando = commando;
    this.dryRun = dryRun;
    /** @type {Stap[]} */
    this.stappen = [];
    /** @type {Record<string, unknown>} */
    this.gegevens = {};
  }

  /** @param {Stap} stap @param {boolean} schrijvend */
  meld(stap, schrijvend) {
    const voor = this.dryRun && schrijvend ? '(dry-run) ' : '';
    const teken = stap.status === 'ok' ? '✓' : stap.status === 'fout' ? '✗' : '·';
    const staart = stap.status === 'overgeslagen' ? ' (skipped)' : '';
    process.stdout.write(`${voor}${teken} ${stap.melding}${staart}\n`);
    if (stap.herstel !== null) process.stdout.write(`${voor}  → ${stap.herstel}\n`);
    this.stappen.push(stap);
  }

  /** @param {string} id @param {string} melding @param {boolean} [schrijvend] a step that writes (without --dry-run) */
  ok(id, melding, schrijvend = false) {
    this.meld({ id, status: 'ok', melding, herstel: null }, schrijvend);
    return true;
  }

  /** @param {string} id @param {string} melding */
  sla(id, melding) {
    this.meld({ id, status: 'overgeslagen', melding, herstel: null }, false);
    return true;
  }

  /** @param {string} id @param {string} melding @param {string} herstel */
  fout(id, melding, herstel) {
    this.meld({ id, status: 'fout', melding, herstel }, false);
    return false;
  }

  /** Writes the result file and the closing line; returns the exit code. @param {string} bestand @param {string | null} gitRoot */
  sluit(bestand, gitRoot) {
    const fouten = this.stappen.filter((stap) => stap.status === 'fout').length;
    const resultaat = {
      schema: 1,
      commando: this.commando,
      tijd: new Date().toISOString(),
      head: huidigeHead(gitRoot),
      dryRun: this.dryRun,
      uitslag: fouten === 0 ? 'ok' : 'fout',
      stappen: this.stappen,
      gegevens: this.gegevens,
    };
    mkdirSync(path.dirname(bestand), { recursive: true });
    writeFileSync(bestand, `${JSON.stringify(resultaat, null, 2)}\n`);
    const naam = `nieuwe-app-${this.commando}.json`;
    const waar = gitRoot === null ? `~/setup/.template/${naam}` : `.template/${naam}`;
    const slot =
      fouten === 0
        ? `nieuwe-app ${this.commando}: ok (${String(this.stappen.length)} steps)`
        : `✗ nieuwe-app ${this.commando}: ${String(fouten)} error(s)`;
    process.stdout.write(`${slot} → ${waar}\n`);
    return fouten === 0 ? 0 : 1;
  }
}

// --- poorten: the definition of a free port, the choice and .env.local -----------------------------------------------

/** @type {Bind} */
function echteBind(poort, host) {
  return new Promise((klaar) => {
    const server = createServer();
    server.once('error', () => {
      klaar(false);
    });
    server.listen({ port: poort, host, exclusive: true }, () => {
      server.close(() => {
        klaar(true);
      });
    });
  });
}

function heeftIpv6() {
  return Object.values(networkInterfaces()).some((lijst) => (lijst ?? []).some((adres) => adres.address === '::1'));
}

/**
 * Free is: listen succeeds on 127.0.0.1 and 0.0.0.0, and when the machine has IPv6 also on ::1 and :: (Vite binds to localhost,
 * often ::1).
 * @param {number} poort @param {VrijOpties} [opties]
 */
export async function isVrij(poort, opties = {}) {
  const bind = opties.bind ?? echteBind;
  const hosts = ['127.0.0.1', '0.0.0.0', ...((opties.ipv6 ?? heeftIpv6()) ? ['::1', '::'] : [])];
  for (const host of hosts) if (!(await bind(poort, host))) return false;
  return true;
}

/** @param {number} plus @returns {Poortenset} */
function poortenset(plus) {
  const p = STANDAARD_POORTEN;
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

/** @param {Poortenset} set */
function vijf(set) {
  return [set.pg, set.mailUi, set.smtp, set.api, set.web];
}

/** The occupied ports of a set. @param {Poortenset} set @param {VrijOpties} opties */
async function bezette(set, opties) {
  const bezet = [];
  for (const poort of vijf(set)) if (!(await isVrij(poort, opties))) bezet.push(poort);
  return bezet;
}

/**
 * The first k in 0..9 for which all five ports base + 10·k are free; otherwise null.
 * @param {VrijOpties} [opties] @returns {Promise<Poortenset | null>}
 */
export async function kiesPoortenset(opties = {}) {
  for (let k = 0; k < 10; k++) {
    const set = poortenset(10 * k);
    if ((await bezette(set, opties)).length === 0) return set;
  }
  return null;
}

/**
 * Only for tests: NIEUWE_APP_BEZETTE_POORTEN (commas, empty = nothing occupied) replaces the real bind, so that the port choice
 * does not depend on what runs on the host, such as its own local stack (#856). Not set: the real bind.
 * scripts/dev.mjs uses it too, so that its port check in tests does not race with other tests that occupy ports.
 * @returns {VrijOpties}
 */
export function testBind() {
  const lijst = process.env['NIEUWE_APP_BEZETTE_POORTEN'];
  if (lijst === undefined) return {};
  const bezet = new Set(
    lijst
      .split(',')
      .filter((deel) => deel.trim() !== '')
      .map(Number),
  );
  return { bind: (poort) => Promise.resolve(!bezet.has(poort)), ipv6: false };
}

/**
 * The copy of `.env.example` for a port set: only the lines of ENV_SLEUTELS change; URLs keep protocol,
 * host, user, password and path.
 * @param {string} voorbeeld @param {Poortenset} poorten
 */
export function maakEnvLocal(voorbeeld, poorten) {
  const vast = new Map([
    ['PG_PORT', String(poorten.pg)],
    ['MAIL_UI_PORT', String(poorten.mailUi)],
    ['SMTP_PORT', String(poorten.smtp)],
    ['API_PORT', String(poorten.api)],
    ['WEB_PORT', String(poorten.web)],
    ['APP_ORIGIN', poorten.origin],
    ['AUTH_BASE_URL', poorten.origin],
  ]);
  return voorbeeld
    .split('\n')
    .map((regel) => {
      const is = regel.indexOf('=');
      const sleutel = is < 1 ? '' : regel.slice(0, is);
      const waarde = vast.get(sleutel);
      if (waarde !== undefined) return `${sleutel}=${waarde}`;
      const soort = URL_BIJ.get(sleutel);
      if (soort === undefined) return regel;
      return `${sleutel}=${metPoort(regel.slice(is + 1), poorten[soort])}`;
    })
    .join('\n');
}

/** @param {string} url @param {number} poort */
function metPoort(url, poort) {
  return url.replace(URL_POORT, (_alles, /** @type {string} */ voor) => `${voor}${String(poort)}`);
}

/** The last value of a key, as an env file counts it. @param {string} tekst @param {string} sleutel */
function envWaarde(tekst, sleutel) {
  let waarde;
  for (const regel of tekst.split('\n'))
    if (regel.startsWith(`${sleutel}=`)) waarde = regel.slice(sleutel.length + 1).trim();
  return waarde;
}

/** A port key, like `port()` in scripts/doctor.sh: only a line with digits counts. @param {string} tekst @param {string} sleutel */
function envPoort(tekst, sleutel) {
  let poort;
  for (const regel of tekst.split('\n')) {
    const m = regel.startsWith(`${sleutel}=`) ? /^[0-9]+$/.exec(regel.slice(sleutel.length + 1).trim()) : null;
    if (m !== null) poort = Number(m[0]);
  }
  return poort;
}

/** @param {string | undefined} url */
function urlPoort(url) {
  const m = url === undefined ? null : URL_POORT.exec(url);
  return m === null ? undefined : Number(m[2]);
}

/**
 * The ports from an existing `.env.local`. A missing API_PORT or WEB_PORT gets the default value; a missing
 * or unreadable PG_PORT, MAIL_UI_PORT or SMTP_PORT goes into `ontbreekt` (no fallback: the sandbox can mask the file).
 * @param {string | null} tekst
 * @returns {{ ontbreekt: string[] } | { ontbreekt: [], set: Poortenset, kloptNiet: string[] }}
 */
function leesEnvLocal(tekst) {
  const verplicht = ['PG_PORT', 'MAIL_UI_PORT', 'SMTP_PORT'];
  const inhoud = tekst ?? '';
  const [pg, mailUi, smtp] = verplicht.map((sleutel) => envPoort(inhoud, sleutel));
  if (pg === undefined || mailUi === undefined || smtp === undefined)
    return { ontbreekt: verplicht.filter((sleutel) => envPoort(inhoud, sleutel) === undefined) };
  const api = envPoort(inhoud, 'API_PORT') ?? STANDAARD_POORTEN.api;
  const web = envPoort(inhoud, 'WEB_PORT') ?? STANDAARD_POORTEN.web;
  const set = { pg, mailUi, smtp, api, web, origin: `http://localhost:${String(web)}` };
  // A URL key that is not there cannot deviate; a URL without a port or with another port can.
  const kloptNiet = [...URL_BIJ].flatMap(([sleutel, soort]) => {
    const waarde = envWaarde(inhoud, sleutel);
    return waarde === undefined || urlPoort(waarde) === set[soort] ? [] : [sleutel];
  });
  return { ontbreekt: [], set, kloptNiet };
}

/** An existing `.env.local`: choose nothing, write nothing, only take over the ports. @param {Verloop} v @param {string} bestand */
function neemOver(v, bestand) {
  const gelezen = leesEnvLocal(leesTekst(bestand));
  if (!('set' in gelezen)) {
    v.fout(
      'env-bestaand',
      `.env.local not readable or without ${gelezen.ontbreekt.join(', ')}`,
      'run poorten outside the sandbox, or pass db-bewijs --pg <port> from the handover of the owner',
    );
    return;
  }
  if (gelezen.kloptNiet.length > 0) {
    v.fout(
      'env-bestaand',
      `.env.local exists with ports that do not match: ${gelezen.kloptNiet.join(', ')}`,
      'not overwritten; ask the owner for the port change',
    );
    return;
  }
  const { set } = gelezen;
  v.gegevens = { ...set };
  v.ok('env-bestaand', `.env.local exists; ports taken over (pg ${String(set.pg)}, web ${String(set.web)})`);
}

/**
 * `true` only when the path does not exist (ENOENT); an unreadable or masked file counts as present. A read attempt instead
 * of a separate existence check: then there is no window between checking and writing (the write uses `wx`).
 * @param {string} bestand
 */
function ontbreekt(bestand) {
  try {
    readFileSync(bestand);
    return false;
  } catch (error) {
    return error instanceof Error && 'code' in error && error.code === 'ENOENT';
  }
}

/** @param {Verloop} v @param {Context} ctx */
async function poorten(v, ctx) {
  const bestand = path.join(ctx.root, '.env.local');
  if (!ontbreekt(bestand)) {
    neemOver(v, bestand);
    return;
  }
  const set = await kiesPoortenset(testBind());
  if (set === null) {
    v.fout(
      'keuze',
      'no free port set between +0 and +90',
      'stop an old stack of this slug or ask the owner (docs/nieuwe-app.md, Fout → oorzaak)',
    );
    return;
  }
  v.gegevens = { ...set };
  const plus = set.pg - STANDAARD_POORTEN.pg;
  const [pg, mailUi, smtp, api, web] = vijf(set).map(String);
  v.ok('keuze', `ports free (+${String(plus)}): pg ${pg}, mail-UI ${mailUi}, smtp ${smtp}, api ${api}, web ${web}`);
  if (ctx.waarden['env'] !== true) return;
  const voorbeeld = leesTekst(path.join(ctx.root, '.env.example'));
  if (voorbeeld === null) {
    v.fout('env', '.env.example not found', 'run from the app directory (~/code/<slug>)');
    return;
  }
  // `wx`: never overwrite an existing file, not even when it appeared between the check and here.
  if (!v.dryRun) writeFileSync(bestand, maakEnvLocal(voorbeeld, set), { flag: 'wx' });
  v.ok('env', '.env.local from .env.example with the chosen ports', true);
}

// --- db-bewijs (playbook 8) ------------------------------------------------------------------------------------------

const HERSTEL_BEVINDING =
  'a deviation is a finding about the template: do not repair, note it for the handover (docs/nieuwe-app.md, Fase 8)';
const ROL = 'set local role app_authenticated';
const COMMANDOTAGS = new Set(['BEGIN', 'SET', 'COMMIT', 'ROLLBACK']);

/**
 * @typedef {{ id: string, wie: 'migrator' | 'api', sql: string[], melding: string, klopt: (waarde: string, r: Uitvoer) => boolean }} Bewering
 */

/** The six assertions from playbook 8. @param {number} migraties @param {string} apiGebruiker @returns {Bewering[]} */
function beweringen(migraties, apiGebruiker) {
  const n = String(migraties);
  /** @param {string} verwacht @returns {Bewering['klopt']} */
  const gelijk = (verwacht) => (waarde, r) => r.ok && waarde === verwacht;
  return [
    {
      id: 'migraties',
      wie: 'migrator',
      sql: ['select count(*) from schema_migrations'],
      melding: `all ${n} migrations from db/migrations applied`,
      klopt: gelijk(n),
    },
    {
      id: 'schemas',
      wie: 'migrator',
      sql: [
        "select string_agg(nspname, ',' order by nspname) from pg_namespace where nspname in ('app','better_auth','tap')",
      ],
      melding: 'the schemas app, better_auth and tap exist',
      klopt: gelijk('app,better_auth,tap'),
    },
    {
      id: 'geen-superuser',
      wie: 'migrator',
      sql: ['select rolsuper from pg_roles where rolname = current_user'],
      melding: 'the migrator is no superuser (RLS applies to it too)',
      klopt: gelijk('f'),
    },
    {
      id: 'api-zonder-rol',
      wie: 'api',
      sql: ['select app.current_user_id()'],
      melding: `${apiGebruiker} sees nothing without a role switch (permission denied for schema app)`,
      klopt: (_waarde, r) => !r.ok && r.stderr.includes('permission denied for schema app'),
    },
    {
      id: 'rol-zonder-gebruiker',
      wie: 'api',
      sql: ['begin', ROL, "select coalesce(app.current_user_id(), '<null>')", 'rollback'],
      melding: 'with SET LOCAL ROLE the schema works, without a user (<null>)',
      klopt: gelijk('<null>'),
    },
    {
      id: 'rolwissel-lokaal',
      wie: 'api',
      sql: ['begin', ROL, 'commit', 'select current_user'],
      melding: `the role switch does not persist (current_user is ${apiGebruiker})`,
      klopt: gelijk(apiGebruiker),
    },
  ];
}

/**
 * The PG port: --pg, else the result of `poorten`; never `.env.local`. The result counts only when it is fresh:
 * outcome ok, no dry run and the same head as now (both null outside a repo).
 * @param {Context} ctx
 */
function pgPoort(ctx) {
  const optie = tekstOptie(ctx.waarden, 'pg');
  if (optie !== undefined) return Number(optie);
  const resultaat = leesJson(path.join(ctx.map, '.template', 'nieuwe-app-poorten.json'));
  if (veld(resultaat, 'uitslag') !== 'ok' || veld(resultaat, 'dryRun') !== false) return undefined;
  if (veld(resultaat, 'head') !== huidigeHead(ctx.gitRoot)) return undefined;
  const pg = veld(veld(resultaat, 'gegevens'), 'pg');
  return typeof pg === 'number' && Number.isInteger(pg) ? pg : undefined;
}

/** Users and passwords from `.env.example` (local demo values), with the PG port in them. @param {string} root @param {number} pg */
function databaseUrls(root, pg) {
  const voorbeeld = leesTekst(path.join(root, '.env.example')) ?? '';
  const [migrator, api] = ['MIGRATOR_DATABASE_URL', 'DATABASE_URL'].map((sleutel) => envWaarde(voorbeeld, sleutel));
  if (urlPoort(migrator) === undefined || urlPoort(api) === undefined) return null;
  if (migrator === undefined || api === undefined) return null;
  const gebruiker = /^[a-z]+:\/\/([^:@/]*)/i.exec(api)?.[1] ?? '';
  return { migrator: metPoort(migrator, pg), api: metPoort(api, pg), gebruiker };
}

/** @param {Verloop} v @param {Context} ctx */
function dbBewijs(v, ctx) {
  const pg = pgPoort(ctx);
  if (pg === undefined) return v.fout('pg-poort', 'PG port unknown', 'first poorten, or pass --pg <port>');
  const urls = databaseUrls(ctx.root, pg);
  if (urls === null)
    return v.fout(
      'env-example',
      '.env.example without MIGRATOR_DATABASE_URL or DATABASE_URL',
      'run from the app directory (~/code/<slug>)',
    );
  let migraties = 0;
  try {
    migraties = readdirSync(path.join(ctx.root, 'db/migrations')).filter((naam) => naam.endsWith('.sql')).length;
  } catch {
    // no directory: zero migrations expected, the comparison reports the difference
  }
  for (const bewering of beweringen(migraties, urls.gebruiker)) {
    const url = bewering.wie === 'migrator' ? urls.migrator : urls.api;
    const sql = bewering.sql.flatMap((regel) => ['-c', regel]);
    const r = voer('psql', [url, '-X', '-q', '-At', '-v', 'ON_ERROR_STOP=1', ...sql], ctx.root);
    const regels = r.stdout.split('\n').map((regel) => regel.trim());
    const waarde = regels.filter((regel) => regel !== '' && !COMMANDOTAGS.has(regel)).at(-1) ?? '';
    if (bewering.klopt(waarde, r)) v.ok(bewering.id, bewering.melding);
    else {
      const kreeg = r.ok ? `output "${waarde}"` : eersteRegel(r.stderr);
      v.fout(bewering.id, `not proven on port ${String(pg)}: ${bewering.melding}; ${kreeg}`, HERSTEL_BEVINDING);
    }
  }
  return true;
}

// --- preflight (read-only) -------------------------------------------------------------------------------------------

/** @param {string} bestand */
function uitvoerbaar(bestand) {
  try {
    accessSync(bestand, constants.X_OK);
    return statSync(bestand).isFile();
  } catch {
    return false;
  }
}

/** @param {string} naam */
function opPad(naam) {
  const mappen = (process.env['PATH'] ?? '').split(path.delimiter);
  return mappen.some((map) => map !== '' && uitvoerbaar(path.join(map, naam)));
}

/** A field from os-release, without quotes. @param {string} tekst @param {string} naam */
function osVeld(tekst, naam) {
  return new RegExp(`^${naam}=["']?([^"'\\n]*)["']?$`, 'm').exec(tekst)?.[1];
}

/** @param {Verloop} v */
function stapOs(v) {
  const tekst = leesTekst(process.env['NIEUWE_APP_OS_RELEASE'] ?? '/etc/os-release');
  const versie = tekst === null ? undefined : osVeld(tekst, 'VERSION_ID');
  if (tekst !== null && osVeld(tekst, 'ID') === 'ubuntu' && (versie === '24.04' || versie === '26.04'))
    return v.ok('os', `Ubuntu ${versie}`);
  const naam =
    tekst === null
      ? `${type()} ${release()}`
      : `${osVeld(tekst, 'NAME') ?? osVeld(tekst, 'ID') ?? 'unknown'} ${versie ?? 'unknown'}`;
  return v.fout(
    'os',
    `operating system not supported: ${naam}`,
    'this setup supports Ubuntu 24.04 and 26.04 (START-NIEUWE-APP.md)',
  );
}

/** @param {Verloop} v @param {Context} ctx */
function stapMachine(v, ctx) {
  const werkmap = process.env['NIEUWE_APP_WERKMAP'] ?? ctx.cwd;
  if (/^\/mnt\/[a-zA-Z](?:\/|$)/.test(werkmap))
    v.fout(
      'pad',
      `the working directory is on a Windows drive (${werkmap})`,
      'work on ext4: ~/setup or ~/code/<slug> (docs/nieuwe-app.md, Harde regels)',
    );
  else v.ok('pad', 'the working directory is not on a Windows drive');

  const pid1 = (leesTekst(process.env['NIEUWE_APP_PID1_COMM'] ?? '/proc/1/comm') ?? '').trim();
  if (process.env['WSL_DISTRO_NAME'] === undefined) v.sla('systemd', 'no WSL: PID 1 not checked');
  else if (pid1 === 'systemd') v.ok('systemd', 'systemd is PID 1');
  else
    v.fout(
      'systemd',
      `systemd is not PID 1 (${pid1 || 'unknown'})`,
      'turn systemd on in /etc/wsl.conf and restart WSL (docs/nieuwe-app.md, Fase 3)',
    );

  const mist = ['git', 'gh', 'jq', 'bwrap', 'socat', 'psql'].filter((naam) => !opPad(naam));
  if (!uitvoerbaar(path.join(homedir(), '.local/bin/mise'))) mist.push('mise (~/.local/bin/mise)');
  if (mist.length > 0)
    v.fout('tools', `tools missing: ${mist.join(', ')}`, 'the owner installs them (docs/nieuwe-app.md, Fase 3)');
  else v.ok('tools', 'git, gh, jq, bwrap, socat, psql and mise present');

  const bestand = process.env['NIEUWE_APP_INOTIFY_WATCHES'] ?? '/proc/sys/fs/inotify/max_user_watches';
  const watches = Number((leesTekst(bestand) ?? '').trim() || '0');
  if (watches >= MIN_INOTIFY) v.ok('inotify', `inotify max_user_watches ${String(watches)}`);
  else
    v.fout(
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
function starterUitStart() {
  for (const map of [import.meta.dirname, path.join(homedir(), 'setup')]) {
    const tekst = leesTekst(path.join(map, 'START-NIEUWE-APP.md')) ?? '';
    const repo = /^You start a new application from \[([\w.-]+\/[\w.-]+)\]/m.exec(tekst)?.[1];
    if (repo !== undefined) return repo;
  }
  return undefined;
}

/** @param {Verloop} v @param {Programma} gh @param {string | undefined} repo */
function stapTemplate(v, gh, repo) {
  if (repo === undefined)
    return v.fout(
      'template',
      'starter unknown: no .claude/gates.json, and no START-NIEUWE-APP.md next to the script that names the starter',
      'run preflight from ~/setup (START-NIEUWE-APP.md, step 6) or from the app repo',
    );
  const template = gh('api', `repos/${repo}`, '--jq', '.is_template');
  if (template.ok && template.stdout.trim() === 'true') return v.ok('template', `${repo} is a template repo`);
  if (template.ok)
    return v.fout(
      'template',
      `${repo} is not a template repo`,
      'handover: turn on Settings → Template repository (docs/nieuwe-app.md, 4.2)',
    );
  return v.fout(
    'template',
    `${repo} cannot be read: ${eersteRegel(template.stderr)}`,
    'check gh auth status and the network; run preflight again',
  );
}

/** @param {Verloop} v @param {Programma} gh @param {Context} ctx */
function stapGithub(v, gh, ctx) {
  const status = gh('auth', 'status');
  const inlog =
    'handover: gh auth login --hostname github.com --git-protocol https --web --scopes workflow (docs/nieuwe-app.md, 4.1)';
  if (!status.ok) v.fout('gh-login', 'gh is not logged in', inlog);
  else if (!/Token scopes:.*\bworkflow\b/.test(`${status.stdout}\n${status.stderr}`))
    v.fout('gh-login', 'the gh login lacks the scope workflow', inlog);
  else v.ok('gh-login', 'gh logged in with scope workflow');

  stapTemplate(v, gh, templateRepo(ctx.gitRoot) ?? starterUitStart());

  if (tekstOptie(ctx.waarden, 'zichtbaarheid') !== 'private') {
    v.sla('plan', 'visibility public: the plan does not count');
    return;
  }
  const plan = gh('api', 'user', '--jq', '.plan.name');
  const naam = plan.ok ? plan.stdout.trim() : '';
  if (naam === '' || naam === 'null')
    v.fout(
      'plan',
      'plan unknown',
      'the owner reads the plan at https://github.com/settings/billing (docs/nieuwe-app.md, 4.1)',
    );
  else {
    v.gegevens['plan'] = naam;
    v.ok('plan', `plan ${naam} (free: no ruleset on a private repo; docs/nieuwe-app.md, 4.1)`);
  }
}

/** `owner/repo` from a GitHub URL, in lower case. @param {string} url */
function githubRepo(url) {
  return /github\.com[:/]([^/]+\/[^/]+?)(?:\.git)?\/?$/.exec(url.trim())?.[1]?.toLowerCase();
}

/** @param {Verloop} v @param {Programma} gh @param {string | undefined} slug */
function stapSlug(v, gh, slug) {
  const overschrijf =
    'stop and ask the owner; never overwrite a directory or repo (docs/nieuwe-app.md, Standaardwaarden)';
  if (slug === undefined) return v.sla('slug', 'no --slug given');
  if (!SLUG.test(slug) || slug.length > MAX_SLUG)
    return v.fout(
      'slug',
      `slug "${slug}" invalid: lower case letters, digits and hyphens, starts with a letter, at most ${String(MAX_SLUG)} characters`,
      'choose a valid slug (docs/nieuwe-app.md, Standaardwaarden)',
    );
  const gebruiker = gh('api', 'user', '--jq', '.login');
  const login = gebruiker.ok ? gebruiker.stdout.trim() : '';
  if (login === '') return v.fout('slug', 'the gh login cannot be read', 'check gh auth status; run preflight again');
  v.gegevens['login'] = login;
  const map = path.join(homedir(), 'code', slug);
  if (existsSync(map)) {
    const origin = githubRepo(voer('git', ['config', '--get', 'remote.origin.url'], map).stdout);
    if (origin === `${login}/${slug}`.toLowerCase()) return v.sla('slug', 'resuming: check SETUP-PROGRESS.md');
    return v.fout('slug', `~/code/${slug} exists with another origin`, overschrijf);
  }
  const repo = gh('api', `repos/${login}/${slug}`, '--jq', '.full_name');
  if (repo.ok) return v.fout('slug', `${login}/${slug} already exists on GitHub`, overschrijf);
  if (!repo.stderr.includes('404'))
    return v.fout(
      'slug',
      `${login}/${slug} cannot be checked: ${eersteRegel(repo.stderr)}`,
      'check gh auth status and the network; run preflight again',
    );
  return v.ok('slug', `slug ${slug} is free: ~/code/${slug} and ${login}/${slug} do not exist`);
}

/** @param {Verloop} v @param {Context} ctx */
async function preflight(v, ctx) {
  /** @type {Programma} */
  const gh = (...args) => voer('gh', args, ctx.cwd);
  stapOs(v);
  stapMachine(v, ctx);
  stapGithub(v, gh, ctx);
  stapSlug(v, gh, tekstOptie(ctx.waarden, 'slug'));
  const bezet = await bezette(poortenset(0), {});
  if (bezet.length === 0) v.ok('poorten', 'the five default ports are free');
  else v.sla('poorten', `default port taken (${bezet.join(', ')}): poorten moves to a free set`);
}

// --- entry point -----------------------------------------------------------------------------------------------------

/**
 * @typedef {{ opties: Record<string, { type: 'string' | 'boolean' }>, voer: (v: Verloop, ctx: Context) => unknown }} Deelcommando
 */
/** @type {ReadonlyMap<string, Deelcommando>} */
const DEELCOMMANDOS = new Map([
  ['preflight', { opties: { slug: { type: 'string' }, zichtbaarheid: { type: 'string' } }, voer: preflight }],
  ['poorten', { opties: { env: { type: 'boolean' } }, voer: poorten }],
  ['db-bewijs', { opties: { pg: { type: 'string' } }, voer: dbBewijs }],
]);

// English names (spec english-conversion-expand, AC-19, AC-35): the Dutch word stays canonical (D2), so the
// result file, `commando` and notices stay Dutch. This file works on its own in ~/setup and does not import the table;
// the pairs are a copy of `newAppSubcommands` and `newAppFlags` in rails/hooks/lib/bilingual.mjs (D22).
/** @type {ReadonlyMap<string, string>} English subcommand → Dutch */
const ENGELSE_DEELCOMMANDOS = new Map([
  ['ports', 'poorten'],
  ['db-proof', 'db-bewijs'],
]);
/** @type {ReadonlyArray<readonly [string, string]>} [Dutch, English]; every flag here takes a value */
const ENGELSE_VLAGGEN = [
  // One pair per line: test/scripts/expand-cli.test.ts reads this literal.
  ['--zichtbaarheid', '--visibility'],
];

/**
 * The arguments with every English flag (also `--vlag=waarde`) as a Dutch one, up to a bare `--`. A flag under both
 * names is a usage error (D23). @param {string[]} args @returns {string[] | string} a text on wrong usage
 */
function nederlandseVlaggen(args) {
  const einde = args.indexOf('--');
  const kop = einde === -1 ? args : args.slice(0, einde);
  const vlaggen = kop.map((arg) => arg.split('=')[0] ?? arg);
  for (const [nl, en] of ENGELSE_VLAGGEN)
    if (vlaggen.includes(nl) && vlaggen.includes(en)) return `nieuwe-app.mjs: flag "${nl}" and "${en}" both given`;
  const vertaald = kop.map((arg, i) => {
    const nl = ENGELSE_VLAGGEN.find(([, en]) => en === vlaggen[i])?.[0];
    return nl === undefined ? arg : `${nl}${arg.slice(vlaggen[i]?.length ?? 0)}`;
  });
  return einde === -1 ? vertaald : [...vertaald, ...args.slice(einde)];
}

/** @param {string | null} reden @returns {2} */
function gebruik(reden) {
  if (reden !== null) process.stderr.write(`✗ nieuwe-app: ${reden}\n`);
  process.stderr.write(`${GEBRUIK}\n`);
  return 2;
}

/**
 * The options of a subcommand; a text on wrong usage.
 * @param {Deelcommando} deelcommando @param {string[]} ruweArgs
 * @returns {Record<string, unknown> | string}
 */
function leesOpties(deelcommando, ruweArgs) {
  const args = nederlandseVlaggen(ruweArgs);
  if (typeof args === 'string') return args;
  /** @type {Record<string, unknown>} */
  let waarden;
  try {
    const options = { ...deelcommando.opties, 'dry-run': { type: /** @type {const} */ ('boolean') } };
    waarden = parseArgs({ args, options, strict: true, allowPositionals: false }).values;
  } catch (fout) {
    return fout instanceof Error ? fout.message : String(fout);
  }
  const pg = tekstOptie(waarden, 'pg');
  if (pg !== undefined && !(/^[0-9]{1,5}$/.test(pg) && Number(pg) >= 1 && Number(pg) <= 65535))
    return `--pg ${pg}: no port (1 to 65535 inclusive)`;
  const zichtbaarheid = tekstOptie(waarden, 'zichtbaarheid');
  if (zichtbaarheid !== undefined && zichtbaarheid !== 'public' && zichtbaarheid !== 'private')
    return `--zichtbaarheid ${zichtbaarheid}: choose public or private`;
  return waarden;
}

/** @param {string[]} argv @returns {Promise<number>} the exit code */
async function main(argv) {
  const [gegeven = '', ...rest] = argv;
  const naam = ENGELSE_DEELCOMMANDOS.get(gegeven) ?? gegeven;
  const deelcommando = DEELCOMMANDOS.get(naam);
  if (deelcommando === undefined) return gebruik(null);
  const cwd = process.cwd();
  const top = voer('git', ['rev-parse', '--show-toplevel'], cwd);
  const gitRoot = top.ok && top.stdout.trim() !== '' ? top.stdout.trim() : null;
  const map = gitRoot ?? path.join(homedir(), 'setup');
  const bestand = path.join(map, '.template', `nieuwe-app-${naam}.json`);
  // First remove our own old result: an aborted run or wrong usage leaves no old file behind.
  rmSync(bestand, { force: true });
  const waarden = leesOpties(deelcommando, rest);
  if (typeof waarden === 'string') return gebruik(waarden);
  const v = new Verloop(naam, waarden['dry-run'] === true);
  try {
    await deelcommando.voer(v, { cwd, gitRoot, root: gitRoot ?? cwd, map, waarden });
  } catch (fout) {
    const melding = fout instanceof Error ? fout.message : String(fout);
    v.fout('onverwacht', `unexpected error: ${melding}`, 'read the notice; if it persists, stop and ask the owner');
  }
  return v.sluit(bestand, gitRoot);
}

if (import.meta.main) process.exitCode = await main(process.argv.slice(2));

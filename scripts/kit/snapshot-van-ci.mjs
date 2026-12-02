// `pnpm db:generate --van-pr <nr>` (leerpunten #1079 en #1047): de cloudroute voor de gegenereerde schemabestanden. Een
// cloudsessie heeft geen docker en kan db/schema.snapshot.sql en src/api/db/schema.ts dus niet zelf genereren; de rode
// `gate:slow (check:snapshot)` van de PR drukt ze wel af, tussen markers met sha256 (scripts/check-snapshot.sh). Dit script leest
// die joblog via `gh api` (REST), knipt de blokken eruit, toetst de sha256 en schrijft precies die twee bestanden.
// `pnpm db:generate *` draait buiten de sandbox (`sandbox.excludedCommands`), dus `gh` bereikt de token-proxy, zoals bij
// `pnpm pr:verify` (docs/ENVIRONMENT.md, "Cloud: commit, push, PR en bewijs"). `gh api … > bestand` weigert het rolhek: daarom
// leest dit script de log zelf en schrijft het alleen de twee gegenereerde paden.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { gitText, repositoryName } from '../../rails/hooks/lib/authority-context.mjs';
import { parsePullRequest } from './github-evidence.mjs';
import { maakApi } from './pr-log.mjs';
import { ZONDER_BIN } from './pr-merge.mjs';

/** De enige paden die dit script schrijft, in de volgorde van check-snapshot.sh. */
export const GEGENEREERD = /** @type {const} */ (['db/schema.snapshot.sql', 'src/api/db/schema.ts']);
/** De naam van de job in .github/workflows/ci.yml (matrixdeel check:snapshot van gate-slow-part). */
export const JOB = 'gate:slow (check:snapshot)';
const WORKFLOW = '.github/workflows/ci.yml';
const BEGIN = /^>>> snapshot-van-ci begin (\S+) sha256=([0-9a-f]{64})$/;
const EIND = '<<< snapshot-van-ci eind ';
// GitHub zet voor elke regel van een joblog een tijdstempel (`2026-11-30T09:12:00.1234567Z `), ook voor een lege regel.
const STEMPEL = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z ?/;
const LOG_ZIEN = 'lees de oorzaak in de joblog (hoofdsessie: pnpm pr:log <nr>)';

/** @typedef {import('./pr-log.mjs').Api} Api */
/** @typedef {Record<string, string>} Bestanden */

/** @param {unknown} waarde @param {string} sleutel @returns {unknown} */
function veld(waarde, sleutel) {
  return typeof waarde === 'object' && waarde !== null
    ? Object.entries(waarde).find(([k]) => k === sleutel)?.[1]
    : undefined;
}

/** Het PR-nummer, of een fout met de gebruiksregel. @param {readonly string[]} args */
export function argumenten(args) {
  const [nummer] = args;
  if (args.length !== 1 || !/^[1-9]\d*$/.test(nummer ?? ''))
    throw new Error('Gebruik: pnpm db:generate --van-pr <nummer>');
  return Number(nummer);
}

/** De regels van een joblog zonder BOM, `\r` en tijdstempel. @param {string} log */
function logRegels(log) {
  return log
    .replace(/^\uFEFF/u, '')
    .split('\n')
    .map((regel) => regel.replace(/\r$/, '').replace(STEMPEL, ''));
}

/** @param {string} tekst */
const sha256 = (tekst) => createHash('sha256').update(tekst).digest('hex');

/**
 * Eén blok vanaf de beginregel: de inhoud met de sha256 getoetst (met slotnewline zoals cat hem afdrukt, of zonder als het
 * bestand er geen had). @param {readonly string[]} regels @param {number} begin @param {{ pad: string, hash: string }} kop
 * @returns {{ inhoud: string, eind: number }}
 */
function blokVanaf(regels, begin, kop) {
  const eind = regels.indexOf(`${EIND}${kop.pad}`, begin + 1);
  if (eind === -1) throw new Error(`Geen eindmarker voor ${kop.pad} in de joblog; ${LOG_ZIEN}`);
  const kaal = regels.slice(begin + 1, eind).join('\n');
  const inhoud = [`${kaal}\n`, kaal].find((kandidaat) => sha256(kandidaat) === kop.hash);
  if (inhoud === undefined)
    throw new Error(`De sha256 van ${kop.pad} klopt niet met de joblog: niets geschreven; ${LOG_ZIEN}`);
  return { inhoud, eind };
}

/**
 * De bestanden tussen de markers van check-snapshot.sh in een joblog. Een onbekend pad, een ontbrekende eindmarker of een
 * sha256 die niet klopt, gooit; zonder markers is het resultaat leeg. @param {string} log @returns {Bestanden}
 */
export function snapshotBlokken(log) {
  const regels = logRegels(log);
  /** @type {Bestanden} */
  const bestanden = {};
  for (let index = 0; index < regels.length; index += 1) {
    const match = BEGIN.exec(regels[index] ?? '');
    if (match === null) continue;
    const [, pad = '', hash = ''] = match;
    if (!GEGENEREERD.some((toegestaan) => toegestaan === pad))
      throw new Error(`De joblog noemt ${pad}; alleen ${GEGENEREERD.join(' en ')} worden geschreven`);
    const blok = blokVanaf(regels, index, { pad, hash });
    bestanden[pad] = blok.inhoud;
    index = blok.eind;
  }
  return bestanden;
}

/**
 * De check:snapshot-job in de nieuwste ci.yml-run op de SHA, of een fout met de reden.
 * @param {Api} api @param {string} basis @param {string} sha @returns {{ id: number, status: unknown, conclusion: unknown }}
 */
function snapshotJob(api, basis, sha) {
  const runs = veld(api.json(`${basis}/actions/runs?head_sha=${sha}&per_page=100`), 'workflow_runs');
  const ci = (Array.isArray(runs) ? runs : [])
    .filter((run) => veld(run, 'path') === WORKFLOW && typeof veld(run, 'id') === 'number')
    .map((run) => Number(veld(run, 'id')))
    .sort((a, b) => b - a);
  for (const id of ci) {
    const jobs = veld(api.json(`${basis}/actions/runs/${String(id)}/jobs?per_page=100`), 'jobs');
    const job = (Array.isArray(jobs) ? jobs : []).find((kandidaat) => veld(kandidaat, 'name') === JOB);
    const jobId = veld(job, 'id');
    if (typeof jobId === 'number')
      return { id: jobId, status: veld(job, 'status'), conclusion: veld(job, 'conclusion') };
  }
  throw new Error(`Geen job ${JOB} in ${WORKFLOW} op ${sha}: push eerst de migratie en wacht op CI`);
}

/** @param {{ status: unknown, conclusion: unknown }} job @param {string} sha */
function eisRood(job, sha) {
  if (job.status !== 'completed') throw new Error(`${JOB} is nog bezig op ${sha}: wacht tot hij klaar is`);
  if (job.conclusion === 'success')
    throw new Error(`${JOB} is groen op ${sha}: de gegenereerde bestanden kloppen al, er is niets te halen`);
  if (job.conclusion !== 'failure')
    throw new Error(`${JOB} eindigde als ${String(job.conclusion)} op ${sha}; ${LOG_ZIEN}`);
}

/**
 * Leest PR → runs → de rode check:snapshot-job → zijn log, en geeft beide gegenereerde bestanden. De PR-head moet de lokale
 * HEAD zijn: anders horen de bestanden bij andere migraties.
 * @param {Api} api @param {{ repository: string, nummer: number, head: string }} doel @returns {Bestanden}
 */
export function haalSnapshot(api, { repository, nummer, head }) {
  const basis = `repos/${repository}`;
  const sha = parsePullRequest(api.json(`${basis}/pulls/${String(nummer)}`)).headSha;
  if (sha !== head)
    throw new Error(
      `De head van PR #${String(nummer)} (${sha}) is niet je HEAD (${head}): push eerst, of haal de branch op`,
    );
  const job = snapshotJob(api, basis, sha);
  eisRood(job, sha);
  const bestanden = snapshotBlokken(api.tekst(`${basis}/actions/jobs/${String(job.id)}/logs`));
  if (Object.keys(bestanden).length === 0)
    throw new Error(
      `${JOB} is rood maar de log bevat geen snapshotblokken: de oorzaak is geen verouderd snapshot; ${LOG_ZIEN}`,
    );
  const mist = GEGENEREERD.filter((pad) => !(pad in bestanden));
  if (mist.length > 0) throw new Error(`De joblog mist ${mist.join(' en ')}: niets geschreven; ${LOG_ZIEN}`);
  return bestanden;
}

/** Schrijft de gegenereerde bestanden, alleen op de twee vaste paden. @param {string} root @param {Bestanden} bestanden */
export function schrijfSnapshot(root, bestanden) {
  for (const pad of GEGENEREERD) {
    const inhoud = bestanden[pad];
    if (inhoud === undefined) continue;
    mkdirSync(path.dirname(path.join(root, pad)), { recursive: true });
    writeFileSync(path.join(root, pad), inhoud);
  }
}

/** @param {string} endpoint @returns {string} */
function ghExec(endpoint) {
  return execFileSync('gh', ['api', endpoint], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
    env: ZONDER_BIN,
    maxBuffer: 64 * 1024 * 1024,
  });
}

function main() {
  const root = process.cwd();
  const nummer = argumenten(process.argv.slice(2));
  const repository = repositoryName(gitText(root, ['config', '--get', 'remote.origin.url'])?.trim() ?? '');
  const head = gitText(root, ['rev-parse', 'HEAD'])?.trim();
  if (repository === null || head === undefined)
    throw new Error('Geen GitHub-remote origin of geen HEAD in deze werkmap');
  if ((gitText(root, ['status', '--porcelain', '--', 'db/migrations'])?.trim() ?? '') !== '')
    throw new Error('db/migrations heeft niet-gecommitte wijzigingen: commit en push ze eerst, dan wacht je op CI');
  schrijfSnapshot(root, haalSnapshot(maakApi(ghExec), { repository, nummer, head }));
  console.log(
    `✓ db/schema.snapshot.sql en src/api/db/schema.ts bijgewerkt uit CI (PR #${String(nummer)}); commit en push ze: ` +
      'check:snapshot in de volgende CI-ronde is het bewijs.',
  );
}

if (import.meta.main)
  try {
    main();
  } catch (error) {
    console.error(`✗ db:generate --van-pr: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }

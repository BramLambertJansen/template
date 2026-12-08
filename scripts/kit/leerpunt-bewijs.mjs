// Evidence job for a PR that closes a lesson (ADR 0078 point 1, spec leerlus-bewijs AC-1 to AC-4). Three steps, each
// its own workflow step so only the first has a token:
//   voorbereiden <uit.json>                 with GH_TOKEN: closed issues (closingIssuesReferences) with labels, and the
//                                           description from the event payload, to a file
//   plan <in.json> <head-map> <basis-sha> <plan.json>   without a token: check section ## Leerpunt against diff, steps
//   draai <plan.json> <head-map> <basis-map>            without a token: every evidence file on base (red on an
//                                                       assertion, for a type test: does not compile) and head (green)
//   basis <plan.json> <head-map> <basis-map>            worktree of the merge-base as base directory (before install)
// Outside CI the runs go via inKooi (R-TOOL-03); in CI the throwaway runner is the boundary. Only `node:` and relative
// imports.
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { canonical } from '../../rails/hooks/lib/bilingual.mjs';
import { inKooi } from './kooi.mjs';
import { bewijsPlan, graphqlData, leesVitest, lijst, metExit, runOordeel, typeUitslag, veld } from './leerpunt.mjs';

const GRAPHQL = `query($owner: String!, $name: String!, $nummer: Int!) {
  repository(owner: $owner, name: $name) {
    pullRequest(number: $nummer) {
      closingIssuesReferences(first: 50) { nodes { number body labels(first: 30) { nodes { name } } } }
    }
  }
}`;

/** @param {string} naam */
function env(naam) {
  const waarde = process.env[naam];
  if (waarde === undefined || waarde === '') throw new Error(`${naam} ontbreekt`);
  return waarde;
}

/**
 * The closed issues with labels, and the body when GitHub gives it (for the place, spec leerlus-herzien AC-3).
 * @param {unknown} data @returns {{ nummer: number, labels: string[], body?: string }[]}
 */
export function leesGesloten(data) {
  const pr = veld(veld(veld(data, 'data'), 'repository'), 'pullRequest');
  return lijst(veld(veld(pr, 'closingIssuesReferences'), 'nodes')).map((node) => {
    const body = veld(node, 'body');
    return {
      nummer: Number(veld(node, 'number')),
      labels: lijst(veld(veld(node, 'labels'), 'nodes')).map((label) => String(veld(label, 'name'))),
      ...(typeof body === 'string' ? { body } : {}),
    };
  });
}

/** @param {string} uit */
async function voorbereiden(uit) {
  const [owner = '', name = ''] = env('REPO').split('/');
  const antwoord = await globalThis.fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: { authorization: `Bearer ${env('GH_TOKEN')}`, 'content-type': 'application/json' },
    body: JSON.stringify({ query: GRAPHQL, variables: { owner, name, nummer: Number(env('PR_NUMBER')) } }),
  });
  if (!antwoord.ok) throw new Error(`geen toegang tot issuelabels: HTTP ${String(antwoord.status)}`);
  const event = JSON.parse(readFileSync(env('GITHUB_EVENT_PATH'), 'utf8'));
  const body = String(veld(veld(event, 'pull_request'), 'body') ?? '');
  const data = graphqlData(await antwoord.json(), ['repository', 'pullRequest']);
  writeFileSync(uit, JSON.stringify({ gesloten: leesGesloten({ data }), body }));
}

/** @param {string} map @param {string[]} args */
function git(map, args) {
  const r = spawnSync('git', ['-C', map, ...args], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`);
  return r.stdout;
}

/**
 * Added or changed paths between the merge-base and HEAD (`git diff --name-status -z`).
 * @param {string} uitvoer @returns {string[]}
 */
export function diffPaden(uitvoer) {
  const delen = uitvoer.split('\0').filter((deel) => deel !== '');
  /** @type {string[]} */
  const paden = [];
  for (let i = 0; i < delen.length; i++) {
    const status = delen[i] ?? '';
    if (status.startsWith('R') || status.startsWith('C')) {
      paden.push(delen[i + 2] ?? '');
      i += 2;
    } else {
      if (status === 'A' || status === 'M') paden.push(delen[i + 1] ?? '');
      i += 1;
    }
  }
  return paden;
}

/** @param {string[]} args input, head directory, base SHA, output file */
function plan([invoer = '', head = '', basisSha = '', uit = '']) {
  const { gesloten, body } = JSON.parse(readFileSync(invoer, 'utf8'));
  const splitsing = git(head, ['merge-base', basisSha, 'HEAD']).trim();
  const diff = diffPaden(git(head, ['diff', '--name-status', '-z', '--find-renames', splitsing, 'HEAD']));
  const uitslag = bewijsPlan({ gesloten, body, diff });
  writeFileSync(uit, JSON.stringify({ ...uitslag, splitsing }));
  if (uitslag.leerpunten.length === 0) console.log('Deze PR sluit geen leerpunt: niets te bewijzen.');
  for (const fout of uitslag.fouten) console.log(`::error title=leerpunt-bewijs::${fout}`);
  if (uitslag.fouten.length > 0) process.exitCode = 1;
}

/**
 * The command for one evidence file. Unit: vitest with a JSON report to a file. Type: `tsc -p` on a temporary tsconfig
 * with only that file, because the vitest projects run no typecheck; the result is then the exit status.
 * @param {{ pad: string, soort: string }} run @param {string} verslag
 */
export function opdracht(run, verslag) {
  if (run.soort === 'type') return ['exec', 'tsc', '-p', TYPE_CONFIG];
  return ['exec', 'vitest', 'run', run.pad, '--reporter=json', `--outputFile=${verslag}`];
}

export const TYPE_CONFIG = '.leerpunt-tsconfig.json';
export const VERSLAG = '.leerpunt-vitest.json';

/**
 * The temporary tsconfig for a type test: the one of the layer (web or node) with only the evidence file.
 * @param {string} pad @returns {string}
 */
export function typeConfig(pad) {
  const laag = /^src\/(core\/)?web\//.test(pad) ? './tsconfig.web.json' : './tsconfig.node.json';
  return JSON.stringify({ extends: laag, compilerOptions: { incremental: false }, files: [pad], include: [] });
}

/** @param {string[]} args @param {string} map @returns {{ status: number | null, uitvoer: string }} */
function start(args, map) {
  const r =
    process.env['CI'] === 'true'
      ? spawnSync('pnpm', args, { cwd: map, encoding: 'utf8', env: zonderToken(), maxBuffer: 64 * 1024 * 1024 })
      : inKooi(['pnpm', ...args].join(' '), { werkmap: map, timeout: 600_000 });
  process.stdout.write(r.stdout);
  process.stderr.write(r.stderr);
  return { status: r.status, uitvoer: `${r.stdout}\n${r.stderr}` };
}

/** @param {{ pad: string, soort: string }} run @param {string} map */
function draaiEen(run, map) {
  // In the worktree, not in the tmp of the host: the cage sees only the worktree (R-TOOL-03).
  const verslag = path.join(map, VERSLAG);
  rmSync(verslag, { force: true });
  if (run.soort === 'type') writeFileSync(path.join(map, TYPE_CONFIG), typeConfig(run.pad));
  const { status, uitvoer } = start(opdracht(run, VERSLAG), map);
  if (run.soort === 'type') return typeUitslag(status, uitvoer);
  const json = existsSync(verslag) ? JSON.parse(readFileSync(verslag, 'utf8')) : null;
  return metExit(leesVitest(json, run.pad), status);
}

/** The environment without a token or secret for the PR code (AC-3). */
export function zonderToken() {
  return Object.fromEntries(Object.entries(process.env).filter(([k]) => !/TOKEN|SECRET|PASSWORD|^ACTIONS_/i.test(k)));
}

/** @param {string} planBestand @param {string} head @param {string} basis */
function draai(planBestand, head, basis) {
  const { runs } = JSON.parse(readFileSync(planBestand, 'utf8'));
  /** @type {string[]} */
  const fouten = [];
  for (const run of lijst(runs)) {
    const r = { pad: String(veld(run, 'pad')), soort: String(veld(run, 'soort')) };
    mkdirSync(path.dirname(path.join(basis, r.pad)), { recursive: true });
    copyFileSync(path.join(head, r.pad), path.join(basis, r.pad));
    const fout = runOordeel(r, { basis: draaiEen(r, basis), head: draaiEen(r, head) });
    console.log(
      fout === null ? `✓ ${r.pad}: rood op de basis, groen op de head` : `::error title=leerpunt-bewijs::${fout}`,
    );
    if (fout !== null) fouten.push(fout);
  }
  if (fouten.length > 0) process.exitCode = 1;
}

/** A worktree of the merge-base as base directory; only when there is something to run. @param {string} planBestand @param {string} head @param {string} basis */
function maakBasis(planBestand, head, basis) {
  const { runs, splitsing } = JSON.parse(readFileSync(planBestand, 'utf8'));
  const nodig = lijst(runs).length > 0;
  if (nodig && !existsSync(basis)) git(head, ['worktree', 'add', '--detach', basis, String(splitsing)]);
  const uit = process.env['GITHUB_OUTPUT'];
  if (uit !== undefined) writeFileSync(uit, `runs=${String(nodig)}\n`, { flag: 'a' });
}

async function main() {
  const [woord = '', ...args] = process.argv.slice(2);
  // `prepare`, `base` and `run` read as `voorbereiden`, `basis` and `draai` (spec english-conversion-expand, AC-19).
  const stap = canonical('lessonEvidenceSubcommands', woord) ?? woord;
  if (stap === 'voorbereiden') await voorbereiden(args[0] ?? '');
  else if (stap === 'plan') plan(args);
  else if (stap === 'basis') maakBasis(args[0] ?? '', args[1] ?? '', args[2] ?? '');
  else if (stap === 'draai') draai(args[0] ?? '', args[1] ?? '', args[2] ?? '');
  else throw new Error('gebruik: leerpunt-bewijs.mjs voorbereiden|plan|basis|draai …');
}

if (import.meta.main) await main();

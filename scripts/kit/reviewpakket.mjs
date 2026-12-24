// Review packet (spec agents-leveren, point 1d): `node scripts/kit/reviewpakket.mjs [--basis <ref>] [--sinds <sha>] [--spec <pad>] [--route "<route>: <reason>"]`.
// Writes one Markdown file with the headings `# Reviewpakket <branch> @ <sha7>`, `Basis:` (or first `Fixdiff sinds:`),
// `## Spec`, `## Route` (spec minimum-route/AC-11: the chosen route and the minimum of the whole branch; a later package
// of the branch never goes down), `## Signals`, `## Log`, `## Stat` and `## Diff` to `.reviewpakket/` in the repo root (OV-4) and puts the relative path as
// the only line on stdout. The base is `git merge-base <--basis|origin/main> HEAD`; with `--sinds`, Log, Stat and Diff run
// from that commit (re-review); `## Signals` (scripts/kit/signals.mjs) holds counts of possible circumvention over the same range;
// its `guard files touched` line always runs from the merge base with origin/main (spec guard-shrink/AC-13).
// Generated files are only in Stat, with a line `Weggelaten …` (OV-5).
// Refs are validated before use (no leading `-`, no shell characters, `git rev-parse --verify`); git always runs via
// execFileSync without a shell. Tested in test/scripts/reviewpakket.test.ts.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { dutchFlags } from '../../rails/hooks/lib/bilingual.mjs';
import { nederlandseGates } from '../../rails/hooks/lib/padtabel.mjs';
import { branchFrom, headPackages, PACKAGE_DIR, packageSlug } from '../../rails/hooks/lib/signal-answers.mjs';
import { branchMinimum, HIDDEN, isLower, packagedRoute, parseRoute } from './route.mjs';
import { signals, signalsText } from './signals.mjs';

// Always generated (OV-5); added to it is the list `gegenereerd` from the repo's `.claude/gates.json`, when it exists.
const VAST_GEGENEREERD = ['db/schema.snapshot.sql', 'pnpm-lock.yaml', '.github/CODEOWNERS'];
const SPEC_PAD = /^docs\/(template\/)?specs\/(?!_)[^/\r\n]+\.md$/;
const GELDIGE_REF = /^[A-Za-z0-9_][A-Za-z0-9._/~^@{}-]*$/;
const OPTIES = ['--basis', '--sinds', '--spec', '--route'];
const WERKMAP_MELDING = 'the working tree has uncommitted changes; they are not in the package';

class Stop extends Error {}

/** @param {string} cwd @param {readonly string[]} args */
function git(cwd, args) {
  /** @type {import('node:child_process').ExecFileSyncOptionsWithStringEncoding} */
  const opties = { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 256 * 1024 * 1024 };
  return execFileSync('git', args, opties);
}

/** @param {string} cwd @param {readonly string[]} args */
function gitLukt(cwd, args) {
  try {
    git(cwd, args);
    return true;
  } catch {
    return false;
  }
}

/** @param {readonly string[]} ruw @returns {Record<string, string>} */
function leesOpties(ruw) {
  // English flags (--base, --since) read as their Dutch names (spec english-conversion-expand, AC-19 and AC-35).
  const argv = dutchFlags('reviewpakket.mjs', ruw, ['reviewPacketFlags']);
  /** @type {Record<string, string>} */
  const opties = {};
  for (let i = 0; i < argv.length; i += 2) {
    const naam = argv[i] ?? '';
    if (!OPTIES.includes(naam)) throw new Stop(`onbekende optie ${naam}`);
    opties[naam.slice(2)] = argv[i + 1] ?? '';
  }
  return opties;
}

/** Full sha of a valid ref, otherwise a Stop. @param {string} cwd @param {string} ref */
function commitVan(cwd, ref) {
  if (!GELDIGE_REF.test(ref)) throw new Stop(`invalid ref ${ref}`);
  try {
    return git(cwd, ['rev-parse', '--verify', '--quiet', '--end-of-options', `${ref}^{commit}`]).trim();
  } catch {
    throw new Stop(`invalid ref ${ref}`);
  }
}

/** The short branch name, `detached` when there is none; `pnpm pr:merge` uses it too (agent-samenvoegen/AC-16). @param {string} cwd */
export function branchVan(cwd) {
  return branchFrom((_command, args) => {
    try {
      return { code: 0, output: git(cwd, args) };
    } catch {
      return { code: 1, output: '' };
    }
  });
}

/** The fixed generated files plus those of the repo; throws on a path table that is no JSON. @param {string} root */
function gegenereerdeLijst(root) {
  const gates = path.join(root, '.claude/gates.json');
  if (!existsSync(gates)) return VAST_GEGENEREERD;
  /** @type {unknown} */
  const json = nederlandseGates(JSON.parse(readFileSync(gates, 'utf8')));
  const lijst = typeof json === 'object' && json !== null && 'gegenereerd' in json ? json.gegenereerd : [];
  const extra = Array.isArray(lijst) ? lijst.filter((x) => typeof x === 'string') : [];
  return [...new Set([...VAST_GEGENEREERD, ...extra])];
}

/** @param {string} root @param {Record<string, string>} opties */
function bereik(root, opties) {
  const head = commitVan(root, 'HEAD');
  const basisRef = opties['basis'] ?? 'refs/remotes/origin/main';
  const basisCommit = commitVan(root, basisRef);
  const basis = git(root, ['merge-base', basisCommit, head]).trim();
  const sindsRef = opties['sinds'];
  if (sindsRef === undefined) return { head, basis, van: basis, sinds: null };
  const sinds = commitVan(root, sindsRef);
  if (!gitLukt(root, ['merge-base', '--is-ancestor', sinds, head])) {
    throw new Stop(`${sindsRef} is no ancestor of HEAD; give the last reviewed commit`);
  }
  return { head, basis, van: sinds, sinds };
}

/** The merge base with origin/main, whatever `--basis` says; null when git gives none. @param {string} root @param {string} head */
function mainBasis(root, head) {
  try {
    return git(root, ['merge-base', 'refs/remotes/origin/main', head]).trim();
  } catch {
    return null;
  }
}

/** The lines under `## Signals`. @param {string} root @param {{ head: string, van: string }} b */
function signalRegels(root, b) {
  const range = { from: b.van, head: b.head, branch: branchVan(root), base: mainBasis(root, b.head) };
  return signalsText(signals(root, range, process.env));
}

/** Longest run of backticks in the text plus one, at least three. @param {string} tekst */
function hek(tekst) {
  const langste = Math.max(0, ...[...tekst.matchAll(/`+/g)].map((m) => m[0].length));
  return '`'.repeat(Math.max(3, langste + 1));
}

/** @param {string} tekst @param {string} taal */
function blok(tekst, taal) {
  const inhoud = tekst.replace(/\n+$/, '');
  const h = hek(inhoud);
  return [`${h}${taal}`, inhoud, h];
}

/** @param {readonly string[]} gewijzigd @param {string | undefined} spec */
function specRegels(gewijzigd, spec) {
  if (spec !== undefined) return [spec];
  const specs = gewijzigd.filter((pad) => SPEC_PAD.test(pad));
  return specs.length > 0 ? specs : ['no spec in the diff'];
}

/** @param {string} root @param {string} range @param {readonly string[]} gewijzigd */
function diffRegels(root, range, gewijzigd) {
  let lijst = VAST_GEGENEREERD;
  /** @type {string[]} */
  let melding = [];
  try {
    lijst = gegenereerdeLijst(root);
  } catch {
    // The shorter list leaves less out, so no changed file gets hidden.
    melding = [
      '',
      'The list of generated files in .claude/gates.json cannot be read: only the fixed list is left out.',
    ];
  }
  const weg = gewijzigd.filter((pad) => lijst.includes(pad)).sort();
  const uitsluiting = weg.map((pad) => `:(exclude,literal)${pad}`);
  const diff = git(root, ['diff', range, '--', '.', ...uitsluiting]);
  const regels = diff.trim() === '' ? [] : blok(diff, 'diff');
  const weggelaten = weg.length > 0 ? ['', `Left out (generated, listed in Stat): ${weg.join(', ')}`] : [];
  return [...regels, ...weggelaten, ...melding];
}

/** The chosen route of `--route`, null without the option; an invalid value stops. @param {string | undefined} value */
function gekozenRoute(value) {
  if (value === undefined) return null;
  const route = parseRoute(value);
  if (route === null) throw new Stop(`invalid route ${value}; use "<lite|full|ultra>: <reason>"`);
  return route;
}

/** `--spec` is printed as it is, so it may not hide a line or be a heading. @param {string | undefined} value */
function bewaakSpec(value) {
  if (value !== undefined && (HIDDEN.test(value) || value.trimStart().startsWith('#')))
    throw new Stop('invalid spec: it is a heading or holds a control or invisible character');
}

/** Whether the path table or the floor list differs from HEAD; a git failure stops the script. @param {string} root */
function lijstenGewijzigd(root) {
  const lijsten = ['.claude/gates.json', '.claude/gates.app.json', '.kit/floor.json'];
  return git(root, ['status', '--porcelain', '--untracked-files=all', '--', ...lijsten]) !== '';
}

/**
 * `## Route` of the package (minimum-route/AC-11).
 * @param {string} root @param {string} head @param {import('./route.mjs').ChosenRoute | null} gekozen
 */
function routeRegels(root, head, gekozen) {
  const minimum = branchMinimum(root, head);
  const chosen = gekozen === null ? 'none (no --route given): blocking' : `${gekozen.route}: ${gekozen.reason}`;
  const below = gekozen !== null && isLower(gekozen.route, minimum.route);
  return [
    `Chosen: ${chosen}`,
    ...minimum.lines,
    ...(lijstenGewijzigd(root)
      ? ['The path table or the floor list has uncommitted changes: the minimum is not that of the head']
      : []),
    ...(below ? ['The chosen route is below the minimum: blocking, unless the reviewer agrees with the way down'] : []),
  ];
}

/** The package names; `[]` without the folder, any other read error throws. @param {string} dir */
function eerdereNamen(dir) {
  try {
    return readdirSync(dir);
  } catch (fout) {
    if (fout instanceof Error && 'code' in fout && fout.code === 'ENOENT') return [];
    throw fout;
  }
}

/**
 * The route goes up, never down (minimum-route/AC-11): stops when an earlier package of this branch names a higher route
 * than `--route`, or when there is no `--route`.
 * @param {string} root @param {import('./route.mjs').ChosenRoute | null} gekozen
 */
function bewaakRoute(root, gekozen) {
  const branch = branchVan(root);
  const dir = path.join(root, PACKAGE_DIR);
  for (const naam of eerdereNamen(dir)) {
    const sha = /-([0-9a-f]{7})(?:-fix-[0-9a-f]{7})?\.md$/.exec(naam)?.[1];
    if (sha === undefined || headPackages([naam], branch, sha.padEnd(40, '0')).length === 0) continue;
    const tekst = readFileSync(path.join(dir, naam), 'utf8');
    // Another branch can have the same slug: the heading names the branch.
    if (!tekst.startsWith(`# Review package ${branch} @ `)) continue;
    const eerder = packagedRoute(tekst).chosen;
    if (eerder !== null && (gekozen === null || isLower(gekozen.route, eerder)))
      throw new Stop(`${PACKAGE_DIR}/${naam} has route ${eerder}: the route goes up, never down`);
  }
}

/**
 * @param {string} root
 * @param {{ head: string, basis: string, van: string, sinds: string | null }} b
 * @param {Record<string, string>} opties
 */
function pakket(root, b, opties) {
  const range = `${b.van}..${b.head}`;
  const log = git(root, ['log', '--oneline', range]);
  if (log.trim() === '') throw new Stop(`no commits in ${b.van.slice(0, 7)}..HEAD`);
  const gewijzigd = git(root, ['diff', '--name-only', range]).split('\n').filter(Boolean);
  const kop = [`# Review package ${branchVan(root)} @ ${b.head.slice(0, 7)}`];
  if (b.sinds !== null) kop.push(`Fixdiff since: ${b.sinds.slice(0, 7)}`);
  kop.push(`Base: ${b.basis.slice(0, 7)}`);
  return [
    ...kop,
    '',
    '## Spec',
    '',
    ...specRegels(gewijzigd, opties['spec']),
    '',
    '## Route',
    '',
    ...routeRegels(root, b.head, gekozenRoute(opties['route'])),
    '',
    '## Signals',
    '',
    ...signalRegels(root, b),
    '',
    '## Log',
    '',
    ...blok(log, 'text'),
    '',
    '## Stat',
    '',
    ...blok(git(root, ['diff', '--stat', range]), 'text'),
    '',
    '## Diff',
    '',
    ...diffRegels(root, range, gewijzigd),
    '',
  ].join('\n');
}

/** The names in the package folder of `root`; `[]` on any read error (agent-samenvoegen/AC-16). @param {string} root @returns {string[]} */
export function pakketNamen(root) {
  try {
    return readdirSync(path.join(root, PACKAGE_DIR));
  } catch {
    return [];
  }
}

/** The branch part of a package name (`packageSlug` of rails/hooks/lib/signal-answers.mjs, agent-samenvoegen/AC-15). */
export const pakketSlug = packageSlug;

/** @param {string} root @param {{ head: string, sinds: string | null }} b */
function bestandsnaam(root, b) {
  const branch = pakketSlug(branchVan(root));
  const fix = b.sinds === null ? '' : `-fix-${b.sinds.slice(0, 7)}`;
  return `${PACKAGE_DIR}/${branch}-${b.head.slice(0, 7)}${fix}.md`;
}

/** @param {string} root */
function werkmapVuil(root) {
  const status = git(root, ['status', '--porcelain', '--untracked-files=all']).split('\n').filter(Boolean);
  return status.some((regel) => !regel.slice(3).startsWith(`${PACKAGE_DIR}/`));
}

/** Two branches can share a slug: never overwrite the package of another one. @param {string} root @param {string} rel */
function bewaakDoel(root, rel) {
  const doel = path.join(root, rel);
  if (existsSync(doel) && !readFileSync(doel, 'utf8').startsWith(`# Review package ${branchVan(root)} @ `))
    throw new Stop(`${rel} is of another branch: move it first`);
}

/** @param {readonly string[]} argv @param {string} cwd */
export function maakPakket(argv, cwd) {
  const opties = leesOpties(argv);
  const gekozen = gekozenRoute(opties['route']);
  bewaakSpec(opties['spec']);
  const root = git(cwd, ['rev-parse', '--show-toplevel']).trim();
  bewaakRoute(root, gekozen);
  const b = bereik(root, opties);
  const tekst = pakket(root, b, opties);
  const vuil = werkmapVuil(root);
  const rel = bestandsnaam(root, b);
  bewaakDoel(root, rel);
  mkdirSync(path.join(root, PACKAGE_DIR), { recursive: true });
  // Also without a line in the repo's .gitignore the directory stays out of git status.
  writeFileSync(path.join(root, PACKAGE_DIR, '.gitignore'), '*\n');
  writeFileSync(path.join(root, rel), tekst);
  return { rel, vuil };
}

/** @param {readonly string[]} argv */
function main(argv) {
  try {
    const { rel, vuil } = maakPakket(argv, process.cwd());
    if (vuil) process.stderr.write(`reviewpakket: ${WERKMAP_MELDING}\n`);
    process.stdout.write(`${rel}\n`);
  } catch (fout) {
    process.stderr.write(`reviewpakket: ${fout instanceof Error ? fout.message : String(fout)}\n`);
    process.exitCode = 1;
  }
}

if (process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  main(process.argv.slice(2));

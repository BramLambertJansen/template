// Review packet (spec agents-leveren, point 1d): `node scripts/kit/reviewpakket.mjs [--basis <ref>] [--sinds <sha>] [--spec <pad>]`.
// Writes one Markdown file with the headings `# Reviewpakket <branch> @ <sha7>`, `Basis:` (or first `Fixdiff sinds:`),
// `## Spec`, `## Signals`, `## Log`, `## Stat` and `## Diff` to `.reviewpakket/` in the repo root (OV-4) and puts the relative path as
// the only line on stdout. The base is `git merge-base <--basis|origin/main> HEAD`; with `--sinds`, Log, Stat and Diff run
// from that commit (re-review); `## Signals` (scripts/kit/signals.mjs) holds counts of possible circumvention over the same range.
// Generated files are only in Stat, with a line `Weggelaten …` (OV-5).
// Refs are validated before use (no leading `-`, no shell characters, `git rev-parse --verify`); git always runs via
// execFileSync without a shell. Tested in test/scripts/reviewpakket.test.ts.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { dutchFlags } from '../../rails/hooks/lib/bilingual.mjs';
import { nederlandseGates } from '../../rails/hooks/lib/padtabel.mjs';
import { branchFrom, PACKAGE_DIR, packageSlug } from '../../rails/hooks/lib/signal-answers.mjs';
import { signals, signalsText } from './signals.mjs';

// Always generated (OV-5); added to it is the list `gegenereerd` from the repo's `.claude/gates.json`, when it exists.
const VAST_GEGENEREERD = ['db/schema.snapshot.sql', 'pnpm-lock.yaml', '.github/CODEOWNERS'];
const SPEC_PAD = /^docs\/(template\/)?specs\/(?!_)[^/]+\.md$/;
const GELDIGE_REF = /^[A-Za-z0-9_][A-Za-z0-9._/~^@{}-]*$/;
const OPTIES = ['--basis', '--sinds', '--spec'];
const WERKPACKAGE_DIR_MELDING = 'the working tree has uncommitted changes; they are not in the package';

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

/** @param {string} root */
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
  const lijst = gegenereerdeLijst(root);
  const weg = gewijzigd.filter((pad) => lijst.includes(pad)).sort();
  const uitsluiting = weg.map((pad) => `:(exclude,literal)${pad}`);
  const diff = git(root, ['diff', range, '--', '.', ...uitsluiting]);
  const regels = diff.trim() === '' ? [] : blok(diff, 'diff');
  return weg.length > 0 ? [...regels, '', `Left out (generated, listed in Stat): ${weg.join(', ')}`] : regels;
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
    '## Signals',
    '',
    ...signalsText(signals(root, { from: b.van, head: b.head, branch: branchVan(root) }, process.env)),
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

/** @param {readonly string[]} argv @param {string} cwd */
export function maakPakket(argv, cwd) {
  const opties = leesOpties(argv);
  const root = git(cwd, ['rev-parse', '--show-toplevel']).trim();
  const b = bereik(root, opties);
  const tekst = pakket(root, b, opties);
  const vuil = werkmapVuil(root);
  const rel = bestandsnaam(root, b);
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
    if (vuil) process.stderr.write(`reviewpakket: ${WERKPACKAGE_DIR_MELDING}\n`);
    process.stdout.write(`${rel}\n`);
  } catch (fout) {
    process.stderr.write(`reviewpakket: ${fout instanceof Error ? fout.message : String(fout)}\n`);
    process.exitCode = 1;
  }
}

if (process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  main(process.argv.slice(2));

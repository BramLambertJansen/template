// The git layer of the AC coverage (ADR 0104, spec gebouwd-zonder-nummer): the tree of the worktree, the tree at a
// commit and the coverage against the merge-base with origin/main. The derivation itself is pure and lives in
// rails/hooks/lib/ac-dekking.mjs.
import { Buffer } from 'node:buffer';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { acDekking, SPEC_BESTAND, TESTBESTAND } from '../../rails/hooks/lib/ac-dekking.mjs';
import { leesGit } from './basis.mjs';
import { basisVan } from './leesbudget.mjs';

/** @typedef {import('../../rails/hooks/lib/ac-dekking.mjs').Boom} Boom */
/** @typedef {import('../../rails/hooks/lib/ac-dekking.mjs').Dekking} Dekking */
/** A tree at a commit; `onleesbaar` when git could not read the tree or a requested object (AC-29). @typedef {Boom & { onleesbaar: boolean }} BasisBoom */

// The ADR directories next to the spec directories, for the withdrawn form (AC-5).
const ADR_BESTAND = /^docs\/(?:template\/)?adr\/[^/]+\.md$/;
const MAX = 256 * 1024 * 1024;

/** @param {string} root @param {readonly string[]} args @param {string} [input] @returns {Buffer | null} */
function git(root, args, input) {
  const r = spawnSync('git', args, { cwd: root, input, maxBuffer: MAX });
  return r.status === 0 ? r.stdout : null;
}

/** @param {string} root @param {readonly string[]} args */
const paden = (root, args) => (git(root, args)?.toString('utf8') ?? '').split('\0').filter(Boolean);

/**
 * The worktree: `git ls-files` with the content from disk (like `trackedFiles` in check-docs); a tracked file that is
 * no longer on disk reads as null.
 * @param {string} root @returns {Boom}
 */
export function boomWerkmap(root) {
  return {
    bestanden: paden(root, ['ls-files', '-z']),
    lees: (pad) => {
      try {
        return readFileSync(path.join(root, pad), 'utf8');
      } catch {
        return null;
      }
    },
  };
}

/** Whether the path counts for the coverage: test file, spec or ADR. @param {string} pad */
const telt = (pad) => TESTBESTAND.test(pad) || SPEC_BESTAND.test(pad) || ADR_BESTAND.test(pad);

const MAX_GENOEMD = 10;

/**
 * Untracked, not ignored files that would count for the coverage (lesson #966). `boomWerkmap` reads only
 * `git ls-files`; without this notice the ratchet or `feiten specs` reports a false green or `deels` until after
 * `git add`.
 * One line or null; the outcome of the checks does not change.
 * @param {string} root @returns {string | null}
 */
export function ongetracktMelding(root) {
  const nieuw = paden(root, ['ls-files', '-z', '--others', '--exclude-standard']).filter(telt).sort();
  if (nieuw.length === 0) return null;
  const rest = nieuw.length > MAX_GENOEMD ? ` … and ${nieuw.length - MAX_GENOEMD} more` : '';
  return `${nieuw.length} file(s) untracked; they do not count for the AC coverage until git add: ${nieuw.slice(0, MAX_GENOEMD).join(', ')}${rest}`;
}

const BATCH_KOP = /^[0-9a-f]+ [a-z]+ \d+$/;

/**
 * Reads the output of `git cat-file --batch`: per object `<oid> <type> <grootte>\n<inhoud>\n`. A `<naam> missing`,
 * another header or a truncated output makes the tree unreadable: null, never a silently missing file (AC-29).
 * @param {Buffer} uit @param {readonly string[]} namen @returns {Map<string, string> | null}
 */
function leesBatch(uit, namen) {
  /** @type {Map<string, string>} */
  const inhoud = new Map();
  let positie = 0;
  for (const naam of namen) {
    const eind = uit.indexOf(10, positie);
    if (eind === -1) return null;
    const kop = uit.subarray(positie, eind).toString('utf8');
    if (!BATCH_KOP.test(kop)) return null;
    const grootte = Number(kop.split(' ')[2]);
    positie = eind + 1;
    if (positie + grootte > uit.length) return null;
    inhoud.set(naam, uit.subarray(positie, positie + grootte).toString('utf8'));
    positie += grootte + 1;
  }
  return inhoud;
}

/**
 * The tree at `sha`: `git ls-tree -r`, and the test files, specs and ADRs with their content in one
 * `git cat-file --batch`.
 * Does not throw: when `ls-tree` or `cat-file` fails, or a requested object is missing, `onleesbaar` is true (AC-29).
 * @param {string} root @param {string} sha @returns {BasisBoom}
 */
export function boomOpBasis(root, sha) {
  const lijst = git(root, ['ls-tree', '-r', '--name-only', '-z', sha]);
  const bestanden = (lijst?.toString('utf8') ?? '').split('\0').filter(Boolean);
  // A path with a line break does not fit the batch input; such a path reads as null.
  const nodig = bestanden.filter((pad) => telt(pad) && !pad.includes('\n'));
  const uit =
    nodig.length === 0
      ? Buffer.alloc(0)
      : git(root, ['cat-file', '--batch'], nodig.map((pad) => `${sha}:${pad}\n`).join(''));
  const inhoud = uit === null ? null : leesBatch(uit, nodig);
  return {
    bestanden,
    lees: (pad) => inhoud?.get(pad) ?? null,
    onleesbaar: lijst === null || inhoud === null,
  };
}

/**
 * `git diff -M --name-status -z <basis>` against the worktree: records `R<score>`, old path, new path; the rest has one
 * path.
 * @param {string} root @param {string} basis @returns {Record<string, string>} new path to old path
 */
export function hernoemingen(root, basis) {
  return leesHernoemd(root, basis).hernoemd;
}

/** `hernoemingen` plus the reason when git could not tell (lesson #1171). @param {string} root @param {string} basis */
function leesHernoemd(root, basis) {
  const diff = leesGit(root, ['diff', '-M', '--name-status', '-z', basis]);
  const velden = (diff.uit ?? '').split('\0');
  /** @type {Record<string, string>} */
  const hernoemd = {};
  for (let i = 0; i < velden.length;) {
    const status = velden[i] ?? '';
    if (status.startsWith('R') || status.startsWith('C')) {
      if (status.startsWith('R')) hernoemd[velden[i + 2] ?? ''] = velden[i + 1] ?? '';
      i += 3;
    } else i += 2;
  }
  return { hernoemd, fout: diff.fout };
}

/**
 * The coverage at the merge-base `sha` with origin/main and in the worktree, with the trees and the renames (spec: new
 * path to old path). Without a merge-base `sha` and `basis` are null and `hernoemd` is empty (AC-26); with an unreadable
 * tree at the merge-base `bomen.basis.onleesbaar` is true (AC-29); `hernoemFout` says why the renames are unknown.
 * @param {string} root
 * @returns {{ sha: string | null, basis: Map<string, Dekking> | null, nu: Map<string, Dekking>, hernoemd: Record<string, string>, hernoemFout: string | null, bomen: { basis: BasisBoom | null, nu: Boom } }}
 */
export function dekkingTegenBasis(root) {
  const nuBoom = boomWerkmap(root);
  const nu = acDekking(nuBoom);
  const sha = basisVan(root);
  if (sha === null)
    return { sha, basis: null, nu, hernoemd: {}, hernoemFout: null, bomen: { basis: null, nu: nuBoom } };
  const basisBoom = boomOpBasis(root, sha);
  const { hernoemd, fout: hernoemFout } = leesHernoemd(root, sha);
  return {
    sha,
    basis: acDekking(basisBoom),
    nu,
    hernoemd,
    hernoemFout,
    bomen: { basis: basisBoom, nu: nuBoom },
  };
}

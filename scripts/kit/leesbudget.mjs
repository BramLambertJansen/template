// Reading budget (ADR 0065, spec leesbudget): hard limits only on what every session loads in full, a notice from 85 %
// of them, and the shrink check on binding documents. Used by check-docs (ratchet) and leespad.
//  - Limit: `AGENTS.md` <= 9 KB and 100 lines, `CLAUDE.md` <= 50 lines. Keys `docs:AGENTS.md:budget:<bytes>` and
//    `docs:<bestand>:regels:<n>` (with value, so the ratchet sees growth and shrinkage). Equal to the limit is no
//    violation.
//  - Notice from ceil(0,85 × limit): "let op: … op <n> % van de grens; verplaats naar een lagere laag"; never red.
//  - Shrink: the check on norms and bytes of spec krimp-op-normen (`normen.mjs`, ADR 0067); here only the git side.
import { Buffer } from 'node:buffer';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { vergelijkingsbasis } from './basis.mjs';
import { LIJST, REGELBOEK, bindend, normMeldingen, normViolations } from './normen.mjs';

/** @typedef {{ key: string, message: string }} Violation */
/** @typedef {(file: string) => string | null} Lezer null: the file does not exist */

export const KB = 1024;

/** @type {readonly { file: string, eenheid: 'bytes' | 'regels', grens: number }[]} */
export const GRENZEN = [
  { file: 'AGENTS.md', eenheid: 'bytes', grens: 9 * KB },
  { file: 'AGENTS.md', eenheid: 'regels', grens: 100 },
  { file: 'CLAUDE.md', eenheid: 'regels', grens: 50 },
];

/** Number of lines; a closing line break opens no new line. @param {string} tekst */
export function aantalRegels(tekst) {
  return tekst.split('\n').length - (tekst.endsWith('\n') ? 1 : 0);
}

/** The measured values per limit, only for files that exist. @param {Lezer} lees */
function gemeten(lees) {
  return GRENZEN.flatMap((g) => {
    const tekst = lees(g.file);
    if (tekst === null) return [];
    return [{ ...g, waarde: g.eenheid === 'bytes' ? Buffer.byteLength(tekst) : aantalRegels(tekst) }];
  });
}

/**
 * Violations of the hard limits (ADR 0065 point 1).
 * @param {Lezer} lees
 * @returns {Violation[]}
 */
export function grensViolations(lees) {
  return gemeten(lees)
    .filter(({ waarde, grens }) => waarde > grens)
    .map(({ file, eenheid, grens, waarde }) => ({
      key: `docs:${file}:${eenheid === 'bytes' ? 'budget' : 'regels'}:${String(waarde)}`,
      message: `${file}: ${String(waarde)} ${eenheid}, grens ${String(grens)} (ADR 0065)`,
    }));
}

/**
 * Notices from ceil(0,85 × limit) (leesbudget/AC-2); no violation.
 * @param {Lezer} lees
 * @returns {string[]}
 */
export function grensMeldingen(lees) {
  return gemeten(lees)
    .filter(({ waarde, grens }) => waarde >= Math.ceil(0.85 * grens))
    .map(
      ({ file, eenheid, grens, waarde }) =>
        `let op: ${file}: ${String(waarde)} van ${String(grens)} ${eenheid}, op ${String(Math.floor((100 * waarde) / grens))} % van de grens; verplaats naar een lagere laag (ADR 0065)`,
    );
}

/** @param {string} root @param {readonly string[]} args */
function git(root, args) {
  const r = spawnSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  return r.status === 0 ? r.stdout : null;
}

/** Bytes per binding document in `ref`. @param {string} root @param {string} ref */
function grootteIn(root, ref) {
  const uit = git(root, ['ls-tree', '-r', '-l', '-z', ref]) ?? '';
  /** @type {Record<string, number>} */
  const grootte = {};
  for (const regel of uit.split('\0')) {
    const [kop = '', file = ''] = regel.split('\t');
    const bytes = Number(kop.trim().split(/\s+/)[3]);
    if (bindend(file) && Number.isFinite(bytes)) grootte[file] = bytes;
  }
  return grootte;
}

/**
 * The comparison base (spec gate-basis): the merge-base with `origin/main`, on main the first parent of HEAD, or null
 * (also for the AC coverage, scripts/kit/ac-dekking.mjs, and check-docs).
 * @param {string} root
 */
export function basisVan(root) {
  return vergelijkingsbasis(root).basis;
}

/** @param {string} root @param {string} file */
function nu(root, file) {
  return existsSync(path.join(root, file)) ? readFileSync(path.join(root, file), 'utf8') : null;
}

/** @param {string} root @param {string} basis @param {string} file */
const toen = (root, basis, file) => git(root, ['show', `${basis}:${file}`]);

/**
 * Without a base (no `origin/main`, no merge-base or a shallow clone) the shrink check, the fragment and changelog
 * retention, the AC coverage and the AC text check nothing against main: red locally and in CI (spec gate-basis/AC-5,
 * krimp-op-normen/AC-5, gebouwd-zonder-nummer/AC-26).
 * @param {string} root @returns {Violation[]}
 */
export function zonderBasis(root) {
  const { fout } = vergelijkingsbasis(root);
  if (fout === null) return [];
  const wat = 'de krimpcontrole, het fragment- en changelogbehoud, de AC-dekking en de AC-tekst tegenover main';
  return [{ key: 'docs:normen:geen-basis', message: `${wat}: ${fout} (ADR 0067)` }];
}

/**
 * The shrink check against `git merge-base origin/main HEAD`, with the worktree as the new state (krimp-op-normen/AC-1 to
 * AC-4); never in the baseline.
 * @param {string} root @returns {Violation[]}
 */
export function normenUitGit(root) {
  const basis = basisVan(root);
  // Without a base only what needs no comparison: the shape of definitions and list (AC-1, AC-4).
  if (basis === null) {
    const boek = nu(root, REGELBOEK);
    const bytes = { oud: {}, nieuw: {} };
    return normViolations({ boek: { oud: boek, nieuw: boek }, lijst: { oud: null, nieuw: nu(root, LIJST) }, bytes });
  }
  const getrackt = (git(root, ['ls-files', '-z']) ?? '').split('\0').filter((f) => bindend(f) && nu(root, f) !== null);
  const nieuw = Object.fromEntries(getrackt.map((f) => [f, statSync(path.join(root, f)).size]));
  return normViolations({
    boek: { oud: toen(root, basis, REGELBOEK), nieuw: nu(root, REGELBOEK) },
    lijst: { oud: toen(root, basis, LIJST), nieuw: nu(root, LIJST) },
    bytes: { oud: grootteIn(root, basis), nieuw },
  });
}

/** The notices of krimp-op-normen/AC-6. @param {string} root @returns {string[]} */
export function normenMeldingenUitGit(root) {
  const basis = basisVan(root);
  return basis === null ? [] : normMeldingen({ oud: toen(root, basis, REGELBOEK), nieuw: nu(root, REGELBOEK) });
}

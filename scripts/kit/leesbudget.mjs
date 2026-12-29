// Reading budget (ADR 0065, spec leesbudget): hard limits only on what every session loads in full, a notice from 85 %
// of them, and the shrink check on binding documents. Used by check-docs (ratchet) and leespad.
//  - Limit: `AGENTS.md` <= 9 KB and 100 lines, `CLAUDE.md` <= 50 lines. Keys `docs:AGENTS.md:budget:<bytes>` and
//    `docs:<bestand>:regels:<n>` (with value, so the ratchet sees growth and shrinkage). Equal to the limit is no
//    violation.
//  - Notice from ceil(0,85 × limit): "let op: … op <n> % van de grens; verplaats naar een lagere laag"; never red.
//  - Growth: in the template `AGENTS.md` may not be larger in bytes than on the base (R-DOC-06), strict, never in the
//    baseline. Key `docs:AGENTS.md:growth:<bytes>`.
//  - Shrink: the check on norms and bytes of spec krimp-op-normen (`normen.mjs`, ADR 0067); here only the git side.
import { Buffer } from 'node:buffer';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileAtBase, readGit, comparisonBase } from './basis.mjs';
import { LIST, RULEBOOK, binding, normMessages, normViolations } from './normen.mjs';

/** @typedef {{ key: string, message: string }} Violation */
/** @typedef {(file: string) => string | null} Reader null: the file does not exist */

// Passed on to check-docs and ac-dekking.
export { fileAtBase, readGit };

export const KB = 1024;

/** @type {readonly { file: string, unit: 'bytes' | 'regels', limit: number }[]} */
export const LIMITS = [
  { file: 'AGENTS.md', unit: 'bytes', limit: 9 * KB },
  { file: 'AGENTS.md', unit: 'regels', limit: 100 },
  { file: 'CLAUDE.md', unit: 'regels', limit: 50 },
];

/** Number of lines; a closing line break opens no new line. @param {string} text */
export function countLines(text) {
  return text.split('\n').length - (text.endsWith('\n') ? 1 : 0);
}

/** The measured values per limit, only for files that exist. @param {Reader} read */
function measured(read) {
  return LIMITS.flatMap((g) => {
    const text = read(g.file);
    if (text === null) return [];
    return [{ ...g, value: g.unit === 'bytes' ? Buffer.byteLength(text) : countLines(text) }];
  });
}

/**
 * Violations of the hard limits (ADR 0065 point 1).
 * @param {Reader} read
 * @returns {Violation[]}
 */
export function limitViolations(read) {
  return measured(read)
    .filter(({ value, limit }) => value > limit)
    .map(({ file, unit, limit, value }) => ({
      key: `docs:${file}:${unit === 'bytes' ? 'budget' : 'regels'}:${String(value)}`,
      message: `${file}: ${String(value)} ${unit}, grens ${String(limit)} (ADR 0065)`,
    }));
}

/**
 * Notices from ceil(0,85 × limit) (leesbudget/AC-2); no violation.
 * @param {Reader} read
 * @returns {string[]}
 */
export function limitMessages(read) {
  return measured(read)
    .filter(({ value, limit }) => value >= Math.ceil(0.85 * limit))
    .map(
      ({ file, unit, limit, value }) =>
        `let op: ${file}: ${String(value)} of ${String(limit)} ${unit}, at ${String(Math.floor((100 * value) / limit))} % of the limit; move to a lower layer (ADR 0065)`,
    );
}

/**
 * `AGENTS.md` may not be larger in bytes than on the base: what is added goes out of it net (R-DOC-06). Without a base
 * `zonderBasis` reports. @param {string} root @returns {Violation[]}
 */
export function growthViolations(root) {
  const base = baseOf(root);
  if (base === null) return [];
  const file = 'AGENTS.md';
  const old = fileAtBase(root, base, file);
  if (old.error !== null) {
    const message = `${file}: the growth check cannot read the merge-base; ${old.error}`;
    return [{ key: `docs:${file}:growth:unreadable-base`, message }];
  }
  const text = now(root, file);
  if (old.text === null || text === null) return [];
  const was = Buffer.byteLength(old.text);
  const is = Buffer.byteLength(text);
  if (is <= was) return [];
  const wayOut = 'take out at least as much, or put it in a lower layer (type, check, golden path, path rules)';
  const message = `${file}: ${String(is)} bytes, ${String(was)} on the merge-base; it may not grow (R-DOC-06): ${wayOut}`;
  return [{ key: `docs:${file}:growth:${String(is)}`, message }];
}

/** @param {string} root @param {readonly string[]} args */
function git(root, args) {
  const r = spawnSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  return r.status === 0 ? r.stdout : null;
}

/**
 * Bytes per binding document in `ref`. `ls-tree -l` exits 0 with the size `BAD` for a blob it cannot read.
 * @param {string} root @param {string} ref
 * @returns {{ size: Record<string, number>, error: string | null }}
 */
function sizeIn(root, ref) {
  const args = ['ls-tree', '-r', '-l', '-z', ref];
  const { out, error } = readGit(root, args);
  /** @type {Record<string, number>} */
  const size = {};
  for (const line of (out ?? '').split('\0')) {
    const [heading = '', file = ''] = line.split('\t');
    if (!binding(file)) continue;
    const bytes = Number(heading.trim().split(/\s+/)[3]);
    if (!Number.isFinite(bytes)) return { size, error: `git ${args.join(' ')} failed: no size for ${file}` };
    size[file] = bytes;
  }
  return { size, error };
}

/**
 * The comparison base (spec gate-basis): the merge-base with `origin/main`, on main the first parent of HEAD, or null
 * (also for the AC coverage, scripts/kit/ac-dekking.mjs, and check-docs).
 * @param {string} root
 */
export function baseOf(root) {
  return comparisonBase(root).baseRef;
}

/** @param {string} root @param {string} file */
function now(root, file) {
  return existsSync(path.join(root, file)) ? readFileSync(path.join(root, file), 'utf8') : null;
}

/**
 * Without a base (no `origin/main`, no merge-base or a shallow clone) the shrink check, the fragment and changelog
 * retention, the AC coverage and the AC text check nothing against main: red locally and in CI (spec gate-basis/AC-5,
 * krimp-op-normen/AC-5, gebouwd-zonder-nummer/AC-26).
 * @param {string} root @returns {Violation[]}
 */
export function withoutBase(root) {
  const { error } = comparisonBase(root);
  if (error === null) return [];
  const what = 'the shrink check, the fragment and changelog retention, the AC coverage and the AC text against main';
  return [{ key: 'docs:normen:geen-basis', message: `${what}: ${error} (ADR 0067)` }];
}

/**
 * The shrink check against `git merge-base origin/main HEAD`, with the worktree as the new state (krimp-op-normen/AC-1 to
 * AC-4); never in the baseline. A failed read of the base is a violation of its own (lesson #1171).
 * @param {string} root @returns {Violation[]}
 */
export function normsFromGit(root) {
  const base = baseOf(root);
  if (base === null) return withoutComparison(root);
  const book = fileAtBase(root, base, RULEBOOK);
  const list = fileAtBase(root, base, LIST);
  const old = sizeIn(root, base);
  const error = book.error ?? list.error ?? old.error;
  if (error !== null) {
    const message = `shrink check: the merge-base cannot be read; ${error}`;
    return [{ key: 'docs:normen:unreadable-base', message }, ...withoutComparison(root)];
  }
  const tracked = (git(root, ['ls-files', '-z']) ?? '').split('\0').filter((f) => binding(f) && now(root, f) !== null);
  const fresh = Object.fromEntries(tracked.map((f) => [f, statSync(path.join(root, f)).size]));
  return normViolations({
    book: { old: book.text, fresh: now(root, RULEBOOK) },
    list: { old: list.text, fresh: now(root, LIST) },
    bytes: { old: old.size, fresh },
  });
}

/** Without a readable base only what needs no comparison: the shape of definitions and list (AC-1, AC-4). @param {string} root */
function withoutComparison(root) {
  const book = now(root, RULEBOOK);
  const bytes = { old: {}, fresh: {} };
  return normViolations({ book: { old: book, fresh: book }, list: { old: null, fresh: now(root, LIST) }, bytes });
}

/** The notices of krimp-op-normen/AC-6. @param {string} root @returns {string[]} */
export function normMessagesFromGit(root) {
  const base = baseOf(root);
  if (base === null) return [];
  // An unreadable rulebook is reported by `normenUitGit`; here it only means no notice.
  return normMessages({ old: fileAtBase(root, base, RULEBOOK).text, fresh: now(root, RULEBOOK) });
}

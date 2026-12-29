// ac-toets (spec ac-toets, lesson #793): an acceptance criterion that is new or changed against
// `git merge-base origin/main HEAD` names a test file after `Toets:`. Strict channel of `pnpm ratchet`: never in
// .kit/baseline.json. Existing, unchanged ACs need not have the field (owner decision 2026-11-19).
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import {
  AC_ITEM,
  covers,
  ownerStatus,
  validPath,
  LABEL,
  MARKERS,
  SPEC_FILE,
  specNames,
  CHECK_WITH_MARKER,
  lapsedAcs,
} from '../../rails/hooks/lib/ac-dekking.mjs';
import { alternation, canonical, escape } from '../../rails/hooks/lib/bilingual.mjs';
import { eitherName } from '../../rails/hooks/lib/document-words.mjs';
import { coverageAgainstBase } from './ac-dekking.mjs';
import { comparisonBase } from './basis.mjs';
import { readRenames } from './onderdrukkingen.mjs';
import { dutchRid, ridPrefixEntries } from './rename-map.mjs';

/** @typedef {{ key: string, message: string }} Violation */
/** @typedef {{ id: string, line: number, text: string }} AcItem */

// The parser of an AC item (`AC_NR`, gebouwd-zonder-nummer/AC-30) and its `Toets:` fields, in Dutch and English (spec
// english-conversion-expand/AC-10, AC-12), comes from rails/hooks/lib/ac-dekking.mjs, because the coverage reads the same
// fields (gebouwd-zonder-nummer/AC-31, AC-32).
const MARKER = new RegExp(`\\s*(?:${MARKERS.map(([nl]) => escape(nl)).join('|')})`, 'g');
// The English markers are common words (decision D9): they read as a marker only directly after the closing backtick
// of a literal, with spaces or one line break between, as `TOETS_MET_MERKTEKEN` reads them. Every literal is consumed
// whole, so backticks pair from the left and `(new)` inside a literal such as `` `(new)` `` or in prose stays as it is.
const ENGLISH_MARKER = new RegExp(
  `(\`[^\`\\n]*\`)(?:([ \\t]*(?:\\n[ \\t]*)?)(${MARKERS.map(([, en]) => escape(en)).join('|')}))?`,
  'g',
);
const CHECK = new RegExp(`${LABEL}\\s+\`([^\`\\n]*)\``, 'gu');
// The English forms that stay in the normalised text, written as their Dutch form (decision D2).
const LABEL_FOR_PATH = new RegExp(`${LABEL}(?=\\s+\`)`, 'gu');
const ONE_ENGLISH_MARKER = new RegExp(`^${ENGLISH_MARKER.source}$`);

/** A literal with its English marker after it written as the Dutch marker; a bare literal unchanged. @param {string} whole */
function asDutchMarker(whole) {
  const [, literal = '', white = '', mark] = ONE_ENGLISH_MARKER.exec(whole) ?? [];
  return mark === undefined ? whole : `${literal}${white}${canonical('pathMarker', mark) ?? mark}`;
}
const STILL_NOT_BUILT = new RegExp(eitherName('pathMarker', '(nog niet gebouwd)'), 'g');
const WITHDRAWAL = new RegExp(alternation('acWithdrawal'), 'g');

// The `rid-prefix` entries of the rename map of the repository these scripts run from, in every state (D26, AC-42).
// A missing or malformed map maps nothing; in the template the strict channel `rename-map` reports it.
const RID_PREFIXES = ridPrefixEntries(path.resolve(import.meta.dirname, '../..'));
// A whole R-id, as `old-rids` reads it: no word character or hyphen on either side, an optional letter suffix.
const WHOLE_RID = /(?<![\w-])R-[A-Z]+-\d+[a-z]?(?![\w-])/g;

/**
 * The text with each whole R-id in the Dutch form of its prefix (an English prefix becomes the old one of its entry, the
 * number stays), so a renamed id is no change (D26, AC-42); an id of an unmapped prefix stays as it is. `entries`
 * defaults to the map of this repository.
 * @param {string} text @param {readonly import('./rename-map.mjs').Entry[]} [entries]
 */
export function dutchRids(text, entries = RID_PREFIXES) {
  return entries.length === 0 ? text : text.replace(WHOLE_RID, (id) => dutchRid(id, entries));
}

/**
 * The text with each English word of an AC item in its Dutch form (decision D2), otherwise byte for byte: `Test:` before
 * a path, `(new)`, `(example)` and `(withdrawn)` directly after a path, `(not yet built)` and `Withdrawn by ADR` (AC-12,
 * AC-31), and each R-id in the Dutch form of its prefix (AC-42).
 * @param {string} text
 */
export function dutchWords(text) {
  return dutchRids(text)
    .replace(LABEL_FOR_PATH, (label) => canonical('testField', label) ?? label)
    .replace(ENGLISH_MARKER, asDutchMarker)
    .replace(STILL_NOT_BUILT, (mark) => canonical('pathMarker', mark) ?? mark)
    .replace(WITHDRAWAL, (word) => canonical('acWithdrawal', word) ?? word);
}

/**
 * Whitespace becomes one space and the markers drop out (ac-toets/AC-2), after `nederlandseWoorden`, so an English copy
 * does not count as changed (AC-12).
 * @param {string} text
 */
export function normalize(text) {
  return dutchWords(text).replace(MARKER, '').replace(/\s+/g, ' ').trim();
}

/** At least one `Toets:` with a test path between backticks, with extension and without placeholder (ac-toets/AC-1). @param {string} text */
export function validCheck(text) {
  return [...text.matchAll(CHECK)].some(([, path = '']) => validPath(path));
}

/**
 * The AC items of the own namespace, with line number and normalised text.
 * @param {string} text @param {ReadonlySet<string | undefined>} own @returns {AcItem[]}
 */
export function acItems(text, own) {
  return rawItems(text, own).map((item) => ({ ...item, text: normalize(item.text) }));
}

/** Like `acItems`, but with the text of the item as it stands. @param {string} text @param {ReadonlySet<string | undefined>} own @returns {AcItem[]} */
function rawItems(text, own) {
  const clean = text.replaceAll('\r\n', '\n');
  return [...clean.matchAll(AC_ITEM)]
    .filter(([, name]) => own.has(name))
    .map((match) => ({ id: match[2] ?? '', line: clean.slice(0, match.index).split('\n').length, text: match[0] }));
}

/** @param {string} file @param {string} text */
function ownNames(file, text) {
  return new Set([path.basename(file, '.md'), /^namespace:\s*(\S+)\s*$/m.exec(text)?.[1]]);
}

/**
 * Violations of one spec: new or changed items without a valid `Toets:`, except withdrawn ACs (ac-toets/AC-4).
 * @param {{ file: string, now: string, previous: { file: string, text: string } | null }} spec
 * @param {ReadonlySet<string>} lapsed
 * @returns {Violation[]}
 */
export function specViolations({ file, now, previous }, lapsed) {
  if (ownerStatus(now) === 'vervallen') return [];
  const old = new Set(
    previous === null ? [] : acItems(previous.text, ownNames(previous.file, previous.text)).map((item) => item.text),
  );
  return acItems(now, ownNames(file, now))
    .filter((item) => !lapsed.has(item.id) && !old.has(item.text) && !validCheck(item.text))
    .map((item) => ({
      key: `docs:ac-toets:${file}:${String(item.line)}:${item.id}`,
      message: `${file}:${String(item.line)}: ${item.id} is new or changed and names no test file; end the item with Test: \`<testbestand>\` (spec ac-toets)`,
    }));
}

/**
 * AC-7 and AC-8: an own AC that any test file names in the worktree (`gebouwdNu`) and that is new or changed against the
 * merge-base, was not named there or is newly built (both: not in `gebouwdToen`), has per `Toets:` path (except
 * `(vervallen)` or `(voorbeeld)`) no `(nieuw)`, and an existing file (`lees` does not return null) that names the id as a
 * whole word. Both sets come from `genoemd` of the AC coverage, not `gebouwd`: the AC need not count as built
 * (gebouwd-zonder-nummer/AC-31); `gebouwdToen` leaves out the ACs that this PR newly brings into `gebouwd`.
 * @param {{ file: string, now: string, previous: { file: string, text: string } | null }} spec
 * @param {{ builtNow: ReadonlySet<string>, builtThen: ReadonlySet<string>, read: (path: string) => string | null }} coverage
 * @returns {Violation[]}
 */
export function checkPathViolations({ file, now, previous }, { builtNow, builtThen, read: readPath }) {
  if (ownerStatus(now) === 'vervallen') return [];
  const { name, namespace, own } = specNames(file, now);
  const old = new Set(
    previous === null ? [] : acItems(previous.text, ownNames(previous.file, previous.text)).map((item) => item.text),
  );
  return rawItems(now, own)
    .filter(({ id, text }) => builtNow.has(id) && (!builtThen.has(id) || !old.has(normalize(text))))
    .flatMap(({ id, text }) =>
      [...text.matchAll(CHECK_WITH_MARKER)].flatMap(([, path = '', raw]) => {
        const mark = raw === undefined ? undefined : canonical('pathMarker', raw)?.slice(1, -1);
        if (mark === 'vervallen' || mark === 'voorbeeld' || !validPath(path)) return [];
        const content = mark === 'nieuw' ? null : readPath(path);
        const error =
          mark === 'nieuw'
            ? 'nieuw'
            : content === null
              ? 'bestaat-niet'
              : covers(content, { name, namespace }, id)
                ? null
                : 'noemt-niet';
        return error === null ? [] : [checkPathError({ file, id, path }, error)];
      }),
    );
}

const EXPLANATION = {
  nieuw: 'is still marked (new); remove the marker now that a test names the AC',
  'bestaat-niet': 'does not exist (tracked); point to the test file that names the id',
  'noemt-niet': 'does not name the id; point to the test file that names the id',
};

/** @param {{ file: string, id: string, path: string }} spot @param {keyof typeof EXPLANATION} error @returns {Violation} */
function checkPathError({ file, id, path }, error) {
  return {
    key: `docs:ac-toets:${file}:${id}:${error}:${path}`,
    message: `${file}: ${id} is named by a test, but the Test: path \`${path}\` ${EXPLANATION[error]} (ac-toets/AC-7)`,
  };
}

/**
 * AC-7 and AC-8 for every spec in the worktree, also an unchanged one: a test can newly name or build an AC.
 * With an unreadable tree at the merge-base this checks nothing; check-docs already reports it (`docs:ac:basis-onleesbaar`).
 * @param {string} root @returns {Violation[]}
 */
function checkPathFromGit(root) {
  const { base, now, renamed, trees } = coverageAgainstBase(root);
  if (base === null || trees.base === null || trees.base.unreadable) return [];
  const [oldTree, currentTree] = [trees.base, trees.now];
  const existing = new Set(currentTree.files);
  const readPath = (/** @type {string} */ path) => (existing.has(path) ? currentTree.read(path) : null);
  return [...now.entries()].flatMap(([file, coverage]) => {
    const oldPath = renamed[file] ?? file;
    const oldText = oldTree.read(oldPath);
    const old = base.get(oldPath);
    const newlyBuilt = new Set(coverage.built.filter((ac) => !old?.built.includes(ac)));
    return checkPathViolations(
      {
        file,
        now: currentTree.read(file) ?? '',
        previous: oldText === null ? null : { file: oldPath, text: oldText },
      },
      {
        builtNow: new Set(coverage.named),
        builtThen: new Set(old?.named.filter((ac) => !newlyBuilt.has(ac))),
        read: readPath,
      },
    );
  });
}

/** @param {string} root @param {readonly string[]} args @returns {string | null} */
function git(root, args) {
  const r = spawnSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  return r.status === 0 ? r.stdout : null;
}

/** @param {string} root @param {string} file */
function read(root, file) {
  return existsSync(path.join(root, file)) ? readFileSync(path.join(root, file), 'utf8') : null;
}

/**
 * Strict channel of `pnpm ratchet` (ac-toets/AC-1 to AC-5): tracked specs in the worktree against the merge-base, with
 * renames per `git diff -M`; without a base red, locally and in CI (ac-toets/AC-5, spec gate-basis).
 * @param {string} root @returns {Violation[]}
 */
export function acChecksFromGit(root) {
  const { baseRef: base, error } = comparisonBase(root);
  if (error !== null) return [{ key: 'docs:ac-toets:geen-basis', message: `ac-toets: ${error} (ac-toets/AC-5)` }];
  if (base === null) return [];
  const tracked = (git(root, ['ls-files', '-z']) ?? '').split('\0').filter((file) => file !== '');
  const status = git(root, ['diff', '-M', '--name-status', '-z', base]);
  const renamed = readRenames(status ?? '');
  // Only specs that changed against the base (an unchanged spec has no new AC); when git fails, the check tests
  // everything instead of being silently green.
  const changed = status === null ? null : new Set(status.split('\0'));
  const readCurrent = (/** @type {string} */ file) => read(root, file) ?? '';
  const newOrChanged = tracked
    .filter((file) => SPEC_FILE.test(file) && (changed === null || changed.has(file)) && read(root, file) !== null)
    .flatMap((file) => {
      const now = readCurrent(file);
      const oldPath = renamed.get(file) ?? file;
      const oldText = git(root, ['show', `${base}:${oldPath}`]);
      const previous = oldText === null ? null : { file: oldPath, text: oldText };
      const lapsed = lapsedAcs({ file, text: now, own: ownNames(file, now) }, tracked, readCurrent);
      return specViolations({ file, now, previous }, lapsed);
    });
  return [...newOrChanged, ...checkPathFromGit(root)];
}

// Run on its own this file would report nothing and exit with 0; only the ratchet calls the check (lesson #752).
if (import.meta.main) {
  console.error('✗ ac-toets runs only through the ratchet: use `pnpm ratchet`.');
  process.exitCode = 1;
}

// Spec rolhek-leerpunten/AC-13 to AC-17 (#1347): the comparers and the base read that notice a dropped corpus row. The
// synthetic cases are in `dropped-rows.test.ts`, the assertions on the real repo in
// `shell-lezer-differentieel.test.ts`. STUB: final signatures, empty results, no logic.
import type { Vergelijkingsbasis } from '../../scripts/kit/basis.mjs';

/** Ends every finding: how the owner approves a drop. Empty in the stub. */
export const HINT: string = '';

/**
 * Per corpus name its rows. A row is a string (`literalRows`) or an object whose text is `commando` or `tekst`. A
 * missing name is an empty corpus.
 */
export type Corpora = Readonly<Record<string, readonly unknown[]>>;

/** `approved`: how many more entries the list has now than on the base; only above zero is listed. */
export interface NewApproval {
  readonly corpus: string;
  readonly row: string;
  readonly approved: number;
}

export interface Vanished {
  readonly corpus: string;
  readonly row: string;
  readonly dropped: number;
  readonly approved: number;
}

/** git in one directory. `out` is stdout as written, `err` is stderr. */
export type Git = (args: readonly string[]) => { readonly ok: boolean; readonly out: string; readonly err: string };

/** Stub only: the empty result, with the inputs named so that the signatures are final. */
const stub = <T>(empty: T, ...inputs: unknown[]): T => (inputs.length > 0 ? empty : empty);

export function gitIn(root: string): Git {
  return stub(() => ({ ok: false, out: '', err: '' }), root);
}

/**
 * The text of `dropped-rows.json` on the base and now; `null` is a missing file (on the base: an empty list, now: an
 * error). `errors` names every entry of `now` with a wrong shape (AC-13).
 */
export function newApprovals(
  base: string | null,
  now: string | null,
): { readonly approvals: readonly NewApproval[]; readonly errors: readonly string[] } {
  return stub({ approvals: [], errors: [] }, base, now);
}

/** The rows that occur less often than on the base and that the new approvals do not cover (AC-14). */
export function vanishedRows(base: Corpora, now: Corpora, approvals: readonly NewApproval[]): Vanished[] {
  return stub([], base, now, approvals);
}

/** `<corpus>: <row as a JSON string>: <dropped> dropped, <approved> approved: <HINT>`. */
export function vanishedLine(finding: Vanished): string {
  return stub('', finding);
}

/**
 * The literal rows of a test source (AC-16), per corpus `guard.test.ts:<name>`. `errors` is not empty for a source
 * without any row. Do not call it for an absent file: that is an empty side.
 */
export function literalRows(source: string): {
  readonly corpora: Corpora;
  readonly errors: readonly string[];
} {
  return stub({ corpora: {}, errors: [] }, source);
}

/**
 * One file on the base commit: `git ls-tree -r --name-only <basis> -- <file>`, then `git show <basis>:<file>`. A file
 * that ls-tree does not find gives `text` and `cause` both `null`; a failing git call gives its stderr in `cause`.
 */
export function baseFile(
  basis: string,
  file: string,
  git: Git,
): { readonly text: string | null; readonly cause: string | null } {
  return stub({ text: null, cause: null }, basis, file, git);
}

/**
 * The four corpora (`BASISSEN`, `TOEGESTAAN`, `COMMENTAAR_RIJEN`, `PADCORPUS`) on the base commit and in the worktree
 * `root`, both loaded the same way (AC-17): the non-test `.ts` files of `test/hooks/` in a temporary directory with the
 * `.claude/settings.json` of the worktree. The base files come from `git` (`ls-tree -r --name-only` on `test/hooks`,
 * then `show`). `causes` not empty is red. Without a base commit (`basis` and `fout` both `null`) `base` is empty.
 */
export async function loadCorpora(
  root: string,
  basis: Vergelijkingsbasis,
  git: Git,
): Promise<{ readonly base: Corpora; readonly now: Corpora; readonly causes: readonly string[] }> {
  return Promise.resolve(stub({ base: {}, now: {}, causes: [] }, root, basis, git));
}

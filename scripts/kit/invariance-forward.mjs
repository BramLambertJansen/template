// Fix forward of the invariance CLI (spec english-conversion-tools, AC-35; lesson #1290). A slip in a `comments` or
// `docs` commit X can only be repaired without a history rewrite by a later commit Y of the same kind that restores
// the same file. Such a pair is not red when every hit of X and of Y for that file is a multiset hit (a B1 bucket or
// an A4 comment-reference bucket), no other first-parent commit between them changes the file, the path stays the
// same, and the check of the kind on the file before X against the file after Y is green. Because nothing else
// changes the file between them, Y starts where X ended; per multiset bucket "Y is exactly the inverse of X" then
// means the same as "before X equals after Y", which the combined check proves. Pairs go earliest X first; each
// commit is in at most one pair per file. A fix spread over two commits stays red on purpose.

/** @typedef {{ check: string, text: string }} Hit */
/** @typedef {{ file: string, status: string, from: string, hits: Hit[] }} FileHits */
/**
 * @typedef {{ sha: string, short: string, kind: string | null, files: FileHits[], touched: readonly string[] }} CommitHits
 * `touched`: every file the commit changes against its first parent, merges included.
 */

const FORWARD_KINDS = Object.freeze(['comments', 'docs']);

/** A hit whose items are a multiset difference that a later commit can undo item by item. @param {Hit} hit */
export function isMultisetHit(hit) {
  return hit.check === 'B1' || (hit.check === 'A4' && hit.text.startsWith('comment references: '));
}

/** The hits of a commit for a file, when the file is changed in place and every hit is a multiset hit. */
function multisetOnly(/** @type {CommitHits} */ commit, /** @type {string} */ file) {
  const entry = commit.files.find((candidate) => candidate.file === file);
  if (entry === undefined || entry.from !== file || !entry.status.startsWith('M')) return null;
  return entry.hits.length > 0 && entry.hits.every(isMultisetHit) ? entry : null;
}

/** The next commit after `index` that changes `file`, or undefined. */
function nextToucher(
  /** @type {readonly CommitHits[]} */ commits,
  /** @type {number} */ index,
  /** @type {string} */ file,
) {
  return commits.slice(index + 1).find((commit) => commit.touched.includes(file));
}

/**
 * The fix-forward pairs of a range. `combinedGreen(kind, file, [x, y])` runs the check of the kind on the file before
 * X against the file after Y. Returns the `<sha> <file>` keys whose hits are no longer red and one note per pair.
 * @param {readonly CommitHits[]} commits first-parent order
 * @param {(kind: string, file: string, pair: [string, string]) => boolean} combinedGreen
 * @returns {{ cancelled: Set<string>, notes: string[] }}
 */
export function forwardPairs(commits, combinedGreen) {
  /** @type {Set<string>} */
  const cancelled = new Set();
  /** @type {string[]} */
  const notes = [];
  commits.forEach((x, index) => {
    if (x.kind === null || !FORWARD_KINDS.includes(x.kind)) return;
    for (const { file } of x.files) {
      if (cancelled.has(`${x.sha} ${file}`) || multisetOnly(x, file) === null) continue;
      const y = nextToucher(commits, index, file);
      if (y === undefined || y.kind !== x.kind || multisetOnly(y, file) === null) continue;
      if (!combinedGreen(x.kind, file, [x.sha, y.sha])) continue;
      cancelled.add(`${x.sha} ${file}`);
      cancelled.add(`${y.sha} ${file}`);
      notes.push(`${x.short} ${file} ${x.kind}: fixed forward by ${y.short}`);
    }
  });
  return { cancelled, notes };
}

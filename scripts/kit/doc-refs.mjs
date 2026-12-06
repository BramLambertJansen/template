// Strict channel `doc-refs` (spec english-conversion-rulebook, deel A, B3): a reference from one tracked `.md` file to a
// section of another that resolved at the comparison base keeps resolving in the working tree. Two kinds of reference:
// a markdown link with a `#slug` fragment, and a quoted section name on a line that names a `.md` path. The verdict is
// relative and per pair of source and target file: a reference already broken at the base never blocks. Two rules,
// either one is red: the key rule (a candidate with the name of a key that resolved at the base no longer resolves)
// and the lost-key rule (a key loses a candidate and the pair gains unresolved candidates, matched as a multiset). One
// hit per candidate line; the key-rule message wins (the messages are equal). Runs in the template and in apps.
import { Buffer } from 'node:buffer';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { vergelijkingsbasis } from './basis.mjs';
import { CODESPAN, HEK, sluitHek } from './markdown.mjs';

/** @typedef {{ key: string, message: string }} Violation */
/** @typedef {Violation & { file: string, line: number }} Hit */
/** @typedef {{ line: number, text: string }} Line */
/** `text` is the line as written, `bare` the same line with code spans blanked. */
/** @typedef {{ file: string, line: number, text: string, bare: string }} At */
/**
 * One reference. `name` is the decoded fragment (link) or the quoted name with whitespace collapsed (quote); `raw` is
 * the text as written; `resolves` holds the targets where it resolves.
 * @typedef {{ kind: 'link' | 'quote', file: string, line: number, raw: string, name: string, targets: string[],
 *   resolves: Set<string> }} Candidate
 */
/**
 * The tracked markdown files of one side (base commit or working tree).
 * @typedef {{ md: Set<string>, byBase: Map<string, string[]>, text: (file: string) => string,
 *   anchors: (file: string) => Set<string>, sections: (file: string) => Set<string> }} Tree
 */

/** Frozen history (D2 of the plan): never a source. */
const EXCLUDED = Object.freeze(['docs/roadmap-archief.md', 'docs/template-changelog.md', 'CHANGELOG.md']);
const EXCLUDED_DIRS = Object.freeze(['docs/reviews/', 'docs/template-changelog.d/']);

const TAIL = 'resolved at the base and no longer resolves';
const LINK = /!?\[[^\]]*\]\(<?([^)\s>]+)>?(?:\s+"[^"]*")?\)/g;
const QUOTE = /"([^"\n]*)"|“([^”\n]*)”/g;
/** A `.md` path, backticked or bare; a line suffix (`:19`, `#slug`) is not part of it, and a URL is no path. */
const MD_PATH = /(?<![\w./:-])([\w./-]*\.md)(?![\w-]|\.\w)/g;
const ANCHOR_TAG = /<a\s[^>]*?\b(?:id|name)\s*=\s*["']([^"']+)["']/g;
const ATX = /^ {0,3}#{1,6}(?:[ \t]+(.*?))?(?:[ \t]+#+)?[ \t]*$/;
const BOLD_LABEL = /^\s*(?:[-*+]\s+|\d+[.)]\s+)?\*\*(.+?)\*\*/;
const SCHEME = /^[a-z][a-z\d+.-]*:/i;
const MAX_NAME = 100;
/** @type {'link'} */
const LINK_KIND = 'link';
/** @type {'quote'} */
const QUOTE_KIND = 'quote';

/** @param {string} file */
const isSource = (file) =>
  file.endsWith('.md') && !EXCLUDED.includes(file) && !EXCLUDED_DIRS.some((dir) => file.startsWith(dir));

/** @param {string} text */
const collapse = (text) => text.replace(/\s+/g, ' ').trim();

/**
 * The text with every code span blanked to spaces, line breaks kept, so link syntax and quotes inside it are no
 * reference. An unmatched backtick run stays literal (CommonMark).
 * @param {string} text
 */
const blank = (text) => text.replace(CODESPAN, (span) => span.replace(/[^\n]/g, ' '));

/** @param {string} text */
function decode(text) {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

/**
 * The lines outside fenced code blocks (the fence lines themselves excluded), numbered from 1.
 * @param {string} markdown
 * @returns {Line[]}
 */
function unfencedLines(markdown) {
  /** @type {Line[]} */
  const lines = [];
  let open = '';
  markdown.split('\n').forEach((raw, index) => {
    const text = raw.replace(/\r$/, '');
    if (open !== '') {
      if (sluitHek(text, open)) open = '';
      return;
    }
    const fence = HEK.exec(text)?.[1];
    if (fence !== undefined) open = fence;
    else lines.push({ line: index + 1, text });
  });
  return lines;
}

/** A line that is a block of its own: an ATX heading or a table row. @param {string} text */
const isSingle = (text) => ATX.test(text) || /^\s*\|/.test(text);
/** A line that starts a new block: a list item. @param {string} text */
const startsBlock = (text) => /^\s*(?:[-*+]|\d+[.)])(?:\s|$)/.test(text);

/** Whether a line continues the paragraph of the line before it. @param {Line | undefined} previous @param {Line} current */
const continues = (previous, current) =>
  previous !== undefined &&
  previous.line + 1 === current.line &&
  ![previous.text, current.text].some((text) => text.trim() === '' || isSingle(text)) &&
  !startsBlock(current.text);

/**
 * The unfenced lines grouped into paragraphs: runs of consecutive non-blank lines, broken by a fence, a heading, a
 * table row or a list item, the blocks a code span cannot cross.
 * @param {readonly Line[]} lines
 * @returns {Line[][]}
 */
function paragraphs(lines) {
  /** @type {Line[][]} */
  const groups = [];
  lines.forEach((current, index) => {
    const last = groups.at(-1);
    if (last !== undefined && continues(lines[index - 1], current)) last.push(current);
    else groups.push([current]);
  });
  return groups;
}

/**
 * The unfenced lines, each with `bare`: its text with code spans blanked, where a span may cross line breaks within a
 * paragraph (CommonMark), so a line maps back to its own number.
 * @param {string} markdown
 * @returns {(Line & { bare: string })[]}
 */
function spanFreeLines(markdown) {
  return paragraphs(unfencedLines(markdown)).flatMap((group) => {
    const bare = blank(group.map(({ text }) => text).join('\n')).split('\n');
    return group.map((at, index) => ({ ...at, bare: bare[index] ?? '' }));
  });
}

/** HTML tags removed until none are left, so `<<b>b>` does not leave `<b>`. @param {string} text */
function dropTags(text) {
  let current = text;
  let previous;
  do {
    previous = current;
    current = current.replace(/<\/?[A-Za-z][^>]*>/g, '');
  } while (current !== previous);
  return current;
}

/** Inline markup outside code spans: link text kept, HTML tags and emphasis markers dropped. @param {string} text */
function stripMarkup(text) {
  return dropTags(text.replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1'))
    .replace(/(\*{1,3})(?=\S)(.+?)(?<=\S)\1/g, '$2')
    .replace(/(^|[^\p{L}\p{N}_])(_{1,2})(?=\S)(.+?)(?<=\S)\2(?![\p{L}\p{N}_])/gu, '$1$3');
}

/** Heading or cell text without inline markup; a code span keeps its content verbatim. @param {string} text */
function plain(text) {
  /** @type {string[]} */
  const spans = [];
  const shielded = text.replace(CODESPAN, (span) => {
    const ticks = /^`+/.exec(span)?.[0].length ?? 1;
    spans.push(span.slice(ticks, span.length - ticks).replace(/^ (.*) $/, '$1'));
    return `\uE000${String(spans.length - 1)}\uE001`;
  });
  return stripMarkup(shielded).replace(/\uE000(\d+)\uE001/g, (_, index) => spans[Number(index)] ?? '');
}

/** The GitHub slug of a heading text that is already plain. @param {string} text */
const slug = (text) =>
  text
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}_\- ]/gu, '')
    .replaceAll(' ', '-');

/** A repeated slug gets `-1`, `-2`, ... (github-slugger). @param {string} base @param {Map<string, number>} seen */
function unique(base, seen) {
  let result = base;
  while (seen.has(result)) {
    const count = (seen.get(base) ?? 0) + 1;
    seen.set(base, count);
    result = `${base}-${String(count)}`;
  }
  seen.set(result, 0);
  return result;
}

/** The text of an ATX heading, or undefined when the line is none. @param {string} line */
const atxText = (line) => {
  const match = ATX.exec(line);
  return match === null ? undefined : (match[1] ?? '').trim();
};

/**
 * The anchors of one file in document order: the GitHub slug of every ATX heading outside fenced blocks (a repeated
 * slug gets `-1`, `-2`, ...) and every `<a id="…">` or `<a name="…">`.
 * @param {string} markdown
 * @returns {string[]}
 */
export function headingAnchors(markdown) {
  /** @type {string[]} */
  const anchors = [];
  /** @type {Map<string, number>} */
  const seen = new Map();
  for (const { text, bare } of spanFreeLines(markdown)) {
    const heading = atxText(text);
    if (heading !== undefined && heading !== '') anchors.push(unique(slug(plain(heading)), seen));
    for (const [, id = ''] of bare.matchAll(ANCHOR_TAG)) anchors.push(id);
  }
  return anchors;
}

/**
 * The section names of one file, whitespace collapsed: heading texts (a leading `<n>. ` stripped), the first cell of
 * every table row and the bold label at the start of a line or list item (a trailing `:` dropped).
 * @param {string} markdown
 * @returns {Set<string>}
 */
function sectionNames(markdown) {
  /** @type {Set<string>} */
  const names = new Set();
  for (const { text } of unfencedLines(markdown)) {
    const heading = atxText(text);
    if (heading !== undefined) names.add(collapse(plain(heading).replace(/^\d+\.\s+/, '')));
    const cell = /^\s*\|([^|]*)\|/.exec(text)?.[1];
    if (cell !== undefined) names.add(collapse(plain(cell)));
    const label = BOLD_LABEL.exec(text)?.[1];
    if (label !== undefined) names.add(collapse(plain(label).replace(/:\s*$/, '')));
  }
  names.delete('');
  return names;
}

/**
 * A tree over tracked markdown files with cached anchors and section names.
 * @param {readonly string[]} files every tracked file of the side
 * @param {(file: string) => string} read
 * @returns {Tree}
 */
function makeTree(files, read) {
  const md = new Set(files.filter((file) => file.endsWith('.md')));
  /** @type {Map<string, string[]>} */
  const byBase = new Map();
  for (const file of md)
    byBase.set(path.posix.basename(file), [...(byBase.get(path.posix.basename(file)) ?? []), file]);
  /** @type {Map<string, string>} */
  const texts = new Map();
  /** @type {Map<string, Set<string>>} */
  const anchorCache = new Map();
  /** @type {Map<string, Set<string>>} */
  const sectionCache = new Map();
  /** @param {string} file */
  const text = (file) => texts.get(file) ?? texts.set(file, read(file)).get(file) ?? '';
  return {
    md,
    byBase,
    text,
    anchors: (file) =>
      anchorCache.get(file) ?? anchorCache.set(file, new Set(headingAnchors(text(file)))).get(file) ?? new Set(),
    sections: (file) =>
      sectionCache.get(file) ?? sectionCache.set(file, sectionNames(text(file))).get(file) ?? new Set(),
  };
}

/**
 * Where a path on a quote line points: from the repository root, then from the source's directory, then the unique
 * tracked file with that base name; undefined when it names no tracked `.md` file.
 * @param {Tree} tree @param {string} source @param {string} written
 */
function resolvePath(tree, source, written) {
  const relative = written.replace(/^\/+/, '');
  const fromRoot = path.posix.normalize(relative);
  if (tree.md.has(fromRoot)) return fromRoot;
  const fromSource = path.posix.normalize(path.posix.join(path.posix.dirname(source), relative));
  if (tree.md.has(fromSource)) return fromSource;
  const named = tree.byBase.get(path.posix.basename(relative)) ?? [];
  return named.length === 1 ? named[0] : undefined;
}

/** The link target as a repository path: relative to the source, or from the root with a leading `/`. @param {string} source @param {string} written */
const linkPath = (source, written) =>
  written.startsWith('/')
    ? path.posix.normalize(written.replace(/^\/+/, ''))
    : path.posix.normalize(path.posix.join(path.posix.dirname(source), written));

/** @param {Tree} tree @param {At} at @returns {Candidate[]} */
function linkCandidates(tree, at) {
  return [...at.bare.matchAll(LINK)].flatMap(([, raw = '']) => {
    const hash = raw.indexOf('#');
    if (hash < 0 || SCHEME.test(raw)) return [];
    const written = decode(raw.slice(0, hash));
    const target = written === '' ? at.file : linkPath(at.file, written);
    if (!tree.md.has(target)) return [];
    const name = decode(raw.slice(hash + 1));
    const resolves = new Set(tree.anchors(target).has(name) ? [target] : []);
    return [{ kind: LINK_KIND, file: at.file, line: at.line, raw, name, targets: [target], resolves }];
  });
}

/** @param {Tree} tree @param {At} at @returns {Candidate[]} */
function quoteCandidates(tree, at) {
  const found = [...at.text.matchAll(MD_PATH)].map(([, written = '']) => resolvePath(tree, at.file, written));
  const targets = [...new Set(found.filter((target) => target !== undefined))];
  if (targets.length === 0) return [];
  return [...at.bare.matchAll(QUOTE)]
    .map(([, straight, curly]) => straight ?? curly ?? '')
    .filter((raw) => raw.length >= 1 && raw.length <= MAX_NAME && collapse(raw) !== '')
    .map((raw) => {
      const name = collapse(raw);
      const resolves = new Set(targets.filter((target) => tree.sections(target).has(name)));
      return { kind: QUOTE_KIND, file: at.file, line: at.line, raw, name, targets, resolves };
    });
}

/** Every candidate of every source of one side, per source. @param {Tree} tree @returns {Map<string, Candidate[]>} */
function candidatesOf(tree) {
  /** @type {Map<string, Candidate[]>} */
  const result = new Map();
  for (const file of [...tree.md].filter(isSource)) {
    const found = spanFreeLines(tree.text(file)).flatMap(({ line, text, bare }) => {
      const at = { file, line, text, bare };
      return [...linkCandidates(tree, at), ...quoteCandidates(tree, at)];
    });
    if (found.length > 0) result.set(file, found);
  }
  return result;
}

/** How many candidates resolve at the target, per name. @param {readonly Candidate[]} list @param {string} target */
function resolving(list, target) {
  /** @type {Map<string, number>} */
  const counts = new Map();
  for (const c of list) if (c.resolves.has(target)) counts.set(c.name, (counts.get(c.name) ?? 0) + 1);
  return counts;
}

/** The unresolved head candidates beyond those at the base, matched by name as a multiset. @param {readonly Candidate[]} base @param {readonly Candidate[]} head */
function extraUnresolved(base, head) {
  /** @type {Map<string, number>} */
  const left = new Map();
  for (const c of base) if (c.resolves.size === 0) left.set(c.name, (left.get(c.name) ?? 0) + 1);
  return head.filter((c) => {
    if (c.resolves.size > 0) return false;
    const count = left.get(c.name) ?? 0;
    left.set(c.name, count - 1);
    return count <= 0;
  });
}

/**
 * The verdict of one pair (source, target) for one kind: the key rule, then the lost-key rule.
 * @param {string} target @param {readonly Candidate[]} base @param {readonly Candidate[]} head
 * @returns {Candidate[]}
 */
function pairHits(target, base, head) {
  const before = resolving(base, target);
  const after = resolving(head, target);
  const keyHits = head.filter((c) => !c.resolves.has(target) && (before.get(c.name) ?? 0) > 0);
  const lost = [...before].some(([name, count]) => (after.get(name) ?? 0) < count);
  return lost ? [...keyHits, ...extraUnresolved(base, head)] : keyHits;
}

/** @param {Candidate} c @param {string} target @returns {Hit} */
function hit(c, target) {
  const what = c.kind === 'link' ? `link ${c.raw}` : `section "${c.raw}" of ${target}`;
  const where = `${c.file}:${String(c.line)}`;
  return {
    key: `doc-refs:${where}:${c.kind}:${target}:${c.raw}`,
    message: `${where}: ${what} ${TAIL}`,
    file: c.file,
    line: c.line,
  };
}

/** Every hit of one source over all its targets and both kinds. @param {readonly Candidate[]} base @param {readonly Candidate[]} head @returns {Hit[]} */
function sourceHits(base, head) {
  const targets = new Set([...base, ...head].flatMap((c) => c.targets));
  /** @param {readonly Candidate[]} list @param {string} kind @param {string} target */
  const of = (list, kind, target) => list.filter((c) => c.kind === kind && c.targets.includes(target));
  return ['link', 'quote'].flatMap((kind) =>
    [...targets].flatMap((target) =>
      pairHits(target, of(base, kind, target), of(head, kind, target)).map((c) => hit(c, target)),
    ),
  );
}

/** @param {string} root @param {readonly string[]} args */
function gitOut(root, args) {
  const r = spawnSync('git', ['-c', 'core.quotePath=false', ...args], { cwd: root, maxBuffer: 1024 * 1024 * 1024 });
  return { ok: r.status === 0, out: r.stdout ?? Buffer.alloc(0), error: failure(r) };
}

/**
 * Why a git call failed, or undefined when it succeeded (status !== 0 is an error, as in old-rids).
 * @param {import('node:child_process').SpawnSyncReturns<Buffer>} r
 */
function failure(r) {
  if (r.error !== undefined) return r.error.message;
  if (r.status === 0) return undefined;
  const stderr = (r.stderr ?? Buffer.alloc(0)).toString('utf8').trim();
  return (stderr || `exit ${String(r.status)}`).split('\n')[0] ?? '';
}

/** One red hit for a side git could not read; the channel fails closed. @param {'base' | 'head'} side @param {string} why @returns {Violation} */
const readError = (side, why) => ({
  key: `doc-refs:unreadable-${side}`,
  message: `doc-refs: cannot read the ${side}: ${why}`,
});

/** @param {Buffer} out */
const nulList = (out) => out.toString('utf8').split('\0').filter(Boolean);

/**
 * The markdown contents of a commit, read in one `git cat-file --batch`. A failed call, a `missing` object or a
 * truncated output is an error, never a skipped file.
 * @param {string} root @param {string} commit @param {readonly string[]} files
 * @returns {{ texts: Map<string, string>, error?: undefined } | { error: string }}
 */
function commitTexts(root, commit, files) {
  const md = files.filter((file) => file.endsWith('.md') && !file.includes('\n'));
  const input = md.map((file) => `${commit}:${file}\n`).join('');
  const r = spawnSync('git', ['cat-file', '--batch'], { cwd: root, input, maxBuffer: 1024 * 1024 * 1024 });
  const failed = failure(r);
  if (failed !== undefined) return { error: `git cat-file: ${failed}` };
  /** @type {Map<string, string>} */
  const texts = new Map();
  const out = r.stdout ?? Buffer.alloc(0);
  let offset = 0;
  for (const file of md) {
    const end = out.indexOf(10, offset);
    if (end < 0) return { error: `git cat-file: output ends before ${file}` };
    const header = out.toString('utf8', offset, end);
    const size = Number(/ blob (\d+)$/.exec(header)?.[1] ?? -1);
    offset = end + 1;
    if (size < 0) return { error: `git cat-file: ${file}: ${header}` };
    if (offset + size > out.length) return { error: `git cat-file: output of ${file} is truncated` };
    texts.set(file, out.toString('utf8', offset, offset + size));
    offset += size + 1;
  }
  return { texts };
}

/** @param {string} root @param {string} commit @returns {{ tree: Tree, error?: undefined } | { error: string }} */
function baseTree(root, commit) {
  const listed = gitOut(root, ['ls-tree', '-r', '-z', '--name-only', commit]);
  if (listed.error !== undefined) return { error: `git ls-tree: ${listed.error}` };
  const read = commitTexts(root, commit, nulList(listed.out));
  if (read.error !== undefined) return { error: read.error };
  const { texts } = read;
  return { tree: makeTree([...texts.keys()], (file) => texts.get(file) ?? '') };
}

/**
 * The working tree. Files are read lazily, so an unreadable tracked file is reported through `failed()` after use.
 * @param {string} root
 * @returns {{ tree: Tree, failed: () => string | undefined, error?: undefined } | { error: string }}
 */
function headTree(root) {
  const listed = gitOut(root, ['ls-files', '-z']);
  if (listed.error !== undefined) return { error: `git ls-files: ${listed.error}` };
  const files = nulList(listed.out).filter((file) => existsSync(path.join(root, file)));
  /** @type {string | undefined} */
  let failed;
  /** @param {string} file */
  const read = (file) => {
    try {
      return readFileSync(path.join(root, file), 'utf8');
    } catch (error) {
      failed ??= `${file}: ${error instanceof Error ? error.message : String(error)}`;
      return '';
    }
  };
  return { tree: makeTree(files, read), failed: () => failed };
}

/**
 * The strict channel: references that resolved at the comparison base and no longer resolve in the working tree,
 * sorted by file and line. Without a base it is red, never a skip.
 * @param {string} root
 * @returns {Violation[]}
 */
export function docRefsViolations(root) {
  const { basis, fout } = vergelijkingsbasis(root);
  if (fout !== null) return [{ key: 'doc-refs:no-base', message: 'doc-refs: no merge-base, cannot compare' }];
  if (basis === null) return [];
  // No markdown file differs: every pair has the same candidates on both sides, so nothing can be red.
  if (gitOut(root, ['diff', '--quiet', basis, '--', '*.md']).ok) return [];
  const base = baseTree(root, basis);
  const head = headTree(root);
  if (base.error !== undefined) return [readError('base', base.error)];
  if (head.error !== undefined) return [readError('head', head.error)];
  const before = candidatesOf(base.tree);
  const after = candidatesOf(head.tree);
  const failed = head.failed();
  if (failed !== undefined) return [readError('head', failed)];
  /** @type {Map<string, Hit>} */
  const hits = new Map();
  for (const file of new Set([...before.keys(), ...after.keys()]))
    for (const h of sourceHits(before.get(file) ?? [], after.get(file) ?? [])) if (!hits.has(h.key)) hits.set(h.key, h);
  return [...hits.values()].sort(byPlace).map(({ key, message }) => ({ key, message }));
}

/** By file, then line, then message. @param {Hit} a @param {Hit} b */
function byPlace(a, b) {
  if (a.file !== b.file) return a.file < b.file ? -1 : 1;
  return a.line - b.line || (a.message < b.message ? -1 : a.message > b.message ? 1 : 0);
}

// Run on its own this file would report nothing and exit 0; only the ratchet calls the check (leerpunt #752).
if (import.meta.main) {
  console.error('✗ doc-refs: run through pnpm ratchet (strict channel).');
  process.exitCode = 1;
}

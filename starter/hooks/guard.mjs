// Thin guard hook for apps (starter design §1, §1b): one PreToolUse hook for Bash, Edit, Write, MultiEdit,
// NotebookEdit, Read, Grep, Glob and mcp__* tools. It stops what an app cannot undo (secrets, history, hooks, schema,
// the merge boundary) plus two role checks (the tester writes only tests, the reviewer only reads).
// Best-effort first line, built as an ALLOW-LIST: a Bash command word that is not on the list asks the user, launchers
// are unwrapped or ask, and git, gh and every writer refuse a word the guard cannot read literally (`$`, glob, brace,
// line continuation). GitHub does not enforce the owner boundary:
// this hook and the merge script stop mistakes; the owner reviewing and landing owner-path PRs in the GitHub UI is the
// real control.
// deny -> exit 2 with the reason on stderr; ask -> JSON `ask` on stdout, exit 0; otherwise silent exit 0.
// Fails closed: an internal error is exit 2. The list of refusals (numbers #1-#20, #34 and #36) and the questions of
// #32 to #35 are the KEEP set of the design. #36 refuses a known wrong form that has a right one, and names that one.
import { execFileSync } from 'node:child_process';
import {
  closeSync,
  constants,
  existsSync,
  fstatSync,
  lstatSync,
  openSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  statSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, posix, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** @typedef {{ t: string, glob: boolean, dollar: boolean, cont: boolean, bare?: string, under?: boolean, pathspec?: boolean, gitEscape?: boolean }} Word `bare`: the text when every variable in it is empty; `gitEscape`: a `\]` or `\-` in double quotes inside a bracket */
/** @typedef {{ words: Word[], outs: Word[], ins: Word[], sep?: string, depth?: number, redirects?: Redirect[] }} Segment */
/** A redirect as written, also a here-document, `<&3` and `2>&1`. @typedef {{ op: string, word: Word }} Redirect */
/** @typedef {{ deny: string[], ask: string[] }} Out */
/** @typedef {{ root: string, cwd: string, tmp: string, migrations: () => string[], branch: () => string,
 *   cdpath?: string, unrooted?: boolean, unsureCwd?: boolean, noRepo?: boolean, line?: LineRepo | undefined, bareLine?: string, ownRoot?: () => boolean, lesson?: () => LessonEnv,
 *   hooks?: (cwd: string) => HookFiles, scripts?: () => Record<string, string> | null, mark?: Mark, fed?: boolean, fetched?: boolean, pnpx?: boolean,
 *   askedFiles?: () => string[], eachFolder?: boolean }} Env
 *   `askedFiles`: those that git tracks and Edit asks about, from the root; `eachFolder`: `find -execdir` or `-okdir`
 *   runs this command; `bareLine`: the whole line; `ownRoot`: the session stands in the root of the repository of this guard, or of a
 *   worktree of it; `scripts`: those of package.json in the root (null: it cannot be read); `mark`: of the command of the
 *   line; `fed`: a launcher under `xargs` starts this command; `fetched`: `npx` or `pnpx` starts it, `pnpx`: the latter */
/**
 * For #35, what one command of the line is: `other` when it is not on the free list, `detached` when the next one need not
 * wait for it, the `paths` it writes, and the commits and pushes it starts.
 * @typedef {{ other: boolean, detached: boolean, paths: string[], starts: { sub: string, hooks: HookFiles }[] }} Mark
 */
/**
 * For #35, in the worktree of a folder: its root, the files that exist of the list behind the git hooks, and the names of
 * those that differ from the trusted state (null: they cannot be compared).
 * @typedef {{ root: string, files: () => string[], differs: () => string[] | null }} HookFiles
 */
/**
 * For #34: whether the files behind `pnpm issue:lesson` are those of `origin/main`, the kit repositories that the birth
 * cards name, the remotes of a folder (none: they cannot be read) and `GH_REPO` of the session.
 * @typedef {{ unchanged: boolean, kits: string[], remotes: (dir: string) => string[], ghRepo?: string | undefined }} LessonEnv
 */
/** `GH_REPO` earlier on the line: `exported` reaches every later command, `assigned` is a shell variable only. @typedef {{ exported?: string | undefined, assigned: string[] }} LineRepo */
/** @typedef {{ program: string, args: Word[], assigns: { name: string, value: string }[], wrappers: string[],
 *   outs: Word[], ins: Word[], bad: string | null, sep: string, depth: number, keywords: string[], emptied?: boolean,
 *   head?: string, redirects: Redirect[], fed?: { options: Word[], words: Word[] } }} Cmd `head`: the command word as written;
 *   `emptied`: `env` takes `GH_REPO` away; `fed`: the options of `xargs` and the words behind them */

// ---------------------------------------------------------------------------------------------------------------
// 1. Shell tokenizer. The exact reader of the kit gives the borders of words, operators and here-documents
// (spec guard-one-reader); the guard reads the quotes and escapes inside each word and refuses what it cannot read.

// The reader is a file beside this one, which a switch that stopped halfway can leave missing or broken. So it is loaded
// by hand and has to read one fixed text as this guard needs it; without that, no command is read.
const PROOF = 'a "b c" 2>&1<d <<E\nf\nE\n';
/** Per token of `PROOF`: kind, value, raw, at, end and the body of the here-document. */
const PROVEN = JSON.stringify([
  ['word', 'a', 'a', 0, 1],
  ['word', 'b c', '"b c"', 2, 7],
  ['op', '>&', undefined, 8, 11],
  ['word', '1', '1', 11, 12],
  ['op', '<', undefined, 12, 13],
  ['word', 'd', 'd', 13, 14],
  ['op', '<<', undefined, 15, 17],
  ['word', 'E', 'E', 17, 18, 'f\n'],
  ['op', '\n', undefined, 18, 19],
]);
const NO_READER =
  'the reader of the guard (.claude/hooks/lib/shell-exact.mjs) is missing or does not work, so no command is read: every command is refused. Route: the owner runs git restore --staged --worktree .claude/hooks in a terminal of their own (#12)';

async function loadReader() {
  try {
    const { readExactly: read } = await import('./lib/shell-exact.mjs');
    const { tokens, unsure } = read(PROOF);
    const seen = tokens.map(({ kind, value, raw, at, end, body }) => [
      kind,
      value,
      raw,
      at,
      end,
      ...(body === undefined ? [] : [body.text]),
    ]);
    return unsure === null && JSON.stringify(seen) === PROVEN ? read : null;
  } catch {
    return null;
  }
}

/**
 * Whether node runs this file as the hook. Node loads the file that a link points to, so both paths are followed first.
 * A path that cannot be followed counts as the hook: that one judges or refuses, and never ends unjudged.
 */
function startedAsHook() {
  const started = process.argv[1];
  if (started === undefined) return false;
  try {
    return realpathSync(started) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return true;
  }
}

const AS_HOOK = startedAsHook();
// A file that never finishes loading ends node with code 13, which stops no tool call: so the code is 2 during the load.
if (AS_HOOK) process.exitCode = 2;
const readExactly = await loadReader();
if (AS_HOOK) process.exitCode = 0;

class Unparsable extends Error {}

const STOP = new Set([' ', '\t', '\n', ';', '&', '|', '(', ')', '<', '>']);

// Also `$` before a line continuation: bash joins the lines first, so `(` can follow.
const SUBSTITUTES = /^(`|\$([([]|\\\n))/;

/**
 * @param {string} s @param {number} start
 * @returns {{ text: string, live: string, end: number, dollar: boolean, cont: boolean }} `live`: `text` with every escaped character blanked out
 */
function readDouble(s, start) {
  let i = start + 1;
  let text = '';
  let live = '';
  let dollar = false;
  let cont = false;
  while (i < s.length && s[i] !== '"') {
    const c = s[i] ?? '';
    if (SUBSTITUTES.test(s.slice(i, i + 3))) throw new Unparsable('command substitution');
    if (c === '$') dollar = true;
    if (c === '\\' && s[i + 1] === '\n') {
      cont = true; // bash joins the lines inside the quotes: `"ma\<NL>in"` is `main`
      i += 2;
      continue;
    }
    const escaped = c === '\\' && i + 1 < s.length;
    if (escaped) i += 1;
    text += s[i];
    live += escaped ? '\0' : s[i];
    i += 1;
  }
  if (i >= s.length) throw new Unparsable('unterminated quote');
  return { text, live, end: i + 1, dollar, cont };
}

const PARAMETER = /^\$(\{[^{}'"`$\\\s();|&<>]*\}|[A-Za-z_]\w*|[0-9@*#?!$-])/;
// The same inside double quotes, where `\$X` is already without its backslash.
const PARAMETERS = /\$(\{[^{}]*\}|[A-Za-z_]\w*|[0-9@*#?!$-])/g;

/** The text between double quotes when every variable in it is empty, a nested one first. @param {string} text */
function withoutParameters(text) {
  let bare = text;
  for (let before = ''; before !== bare;) {
    before = bare;
    bare = bare.replace(PARAMETERS, '');
  }
  if (bare.includes('${')) throw new Unparsable('a variable the guard cannot read');
  return bare;
}

/** @typedef {{ add: string, next: number, glob: boolean, dollar: boolean, cont: boolean, lit: boolean, live?: string, bare?: string, open?: boolean }} Part */

/**
 * A variable. `${X}` is one part: bash makes no list of its braces. One with quotes, a space or
 * a line continuation in it is refused.
 * @param {string} s @param {number} i
 */
function readParameter(s, i) {
  const add = PARAMETER.exec(s.slice(i, i + 256))?.[0] ?? '$';
  const rest = s.slice(i + add.length, i + add.length + 3);
  // A backslash with a newline drops out, so the name goes on behind it; a name longer than the slice is cut off.
  const goesOn = add === '$' ? /^(\{|\\\n)/.test(rest) : /^\\\n[\w\\]/.test(rest) && !add.endsWith('}');
  if (goesOn || add.length > 255) throw new Unparsable('a variable the guard cannot read');
  return {
    add,
    next: i + add.length,
    glob: /\{.*[*?[]/.test(add),
    dollar: true,
    bare: add === '$' ? add : '',
    open: !add.endsWith('}'),
  };
}

/** @param {string} s @param {number} i @returns {Part} */
function readPart(s, i) {
  const c = s[i] ?? '';
  const n = s[i + 1] ?? '';
  const plain = { glob: false, dollar: false, cont: false, lit: false };
  if (c === "'") {
    const e = s.indexOf("'", i + 1);
    if (e < 0) throw new Unparsable('unterminated quote');
    return { ...plain, add: s.slice(i + 1, e), next: e + 1 };
  }
  if (c === '"') {
    const { text: add, live, end: next, dollar, cont } = readDouble(s, i);
    return { ...plain, add, live, next, dollar, cont, bare: withoutParameters(add) };
  }
  if (c === '`' || (c === '$' && ['(', '[', "'", '"'].includes(n))) throw new Unparsable('command substitution');
  if (c === '\\') return { ...plain, add: n === '\n' ? '' : n, next: i + 2, cont: n === '\n' };
  if (c === '$') return { ...plain, ...readParameter(s, i) };
  return { ...plain, add: c, next: i + 1, glob: '*?['.includes(c), lit: true };
}

const VARIABLE_OR_CHAR = /\$(?:\{[^}]*\}|[A-Za-z_]\w*|[0-9@*#?!$-])|./gs;

/** The text of a part, blanked out when it was quoted, escaped or a variable; `\uE000` ends a `$X` without braces, `\uE001` is a `$` on its own. @param {Part} part @param {string} text */
function masked(part, text) {
  if (part.lit) return text;
  // A `${…}`, also in double quotes but not with an escaped `$`, is no quoted text: a `]`, `-` or `:` in it is for the rules on `$`.
  const blank = part.dollar
    ? text.replace(VARIABLE_OR_CHAR, (found) => (found.length > 1 ? '\uE002' : '\0').repeat(found.length))
    : '\0'.repeat(text.length);
  if (part.open !== true || text === '') return blank;
  return blank.slice(1) + (text === '$' ? '\uE001' : '\uE000');
}

/**
 * A part, written as `raw`, as bash hands it on; the same with `\]` and `\-` in double quotes blanked out, since
 * `readDouble` drops those backslashes but git reads them; and the same blanked out when it can make no list.
 * @param {string} raw @param {Part} part @returns {[string, string, string]}
 */
function asPassed(raw, { add, lit }) {
  if (!raw.startsWith('"')) return [add, add, lit ? add : '\0'.repeat(add.length)];
  const passed = raw.slice(1, -1).replace(/\\([$`"\\])|\\\n/g, '$1');
  return [passed, passed.replace(/\\[\]-]/g, '\0\0'), '\0'.repeat(passed.length)];
}

/**
 * `quotedInBracket` on a word as typed and on each word that its lists `{a,b}` make: a list can put a bracket around a
 * quoted character. `lists` is `text` with all that can make no list blanked out. Lists that the guard does not read
 * are refused here as in `listWords`, which a redirect does not reach.
 * @param {string} text @param {string} mask @param {string} lists
 */
function quotedInAnyWord(text, mask, lists) {
  // A list only moves characters: without a `[` no word of it has a bracket.
  if (!mask.includes('\0') || !mask.includes('[')) return false;
  // `oddBraces` first: it is quick where `braceWords` is slow.
  const odd = oddBraces(lists);
  const texts = odd ? null : braceWords(text, lists);
  const masks = odd ? null : braceWords(mask, lists);
  if (texts === null || masks === null) throw new Unparsable(UNREAD_BRACES);
  return quotedInBracket(text, mask) || texts.some((word, i) => quotedInBracket(word, masks[i] ?? ''));
}

/**
 * Whether a quoted character stands in an unquoted bracket. In a word with a variable every one behind a `[` counts:
 * the value of the variable decides where the bracket ends, so the guard does not read it. Only a bracket of plain
 * characters, such as `[id]`, surely ends at its `]`.
 * @param {string} text @param {string} mask @param {boolean} variable
 */
function quotedAroundBracket(text, mask, variable) {
  const rest = mask.replace(/\[[\w.]+\]/g, '');
  const open = variable ? rest.indexOf('[') : -1;
  return (open >= 0 && rest.includes('\0', open)) || quotedInAnyWord(text, mask, mask);
}

/**
 * @param {string} s @param {number} start
 * @returns {{ word: Word, end: number, mask: string, bareMask: string }} `mask`: the word with every quoted or escaped character blanked out; `bareMask`: the same for `bare`
 */
function lexWord(s, start) {
  let i = start;
  let t = '';
  let mask = '';
  let bare = '';
  let bareMask = '';
  let passed = '';
  let passedMask = '';
  let passedLists = '';
  const flags = { glob: false, dollar: false, cont: false };
  while (i < s.length && !STOP.has(s[i] ?? '')) {
    const startsWord = t === '' && i === start;
    const part = readPart(s, i);
    t += part.add;
    const partBare = part.bare ?? part.add;
    mask += masked(part, part.live ?? part.add);
    bare += partBare;
    bareMask += masked(part, partBare);
    const [seen, seenMask, seenLists] = asPassed(s.slice(i, part.next), part);
    passed += seen;
    passedMask += seenMask;
    passedLists += seenLists;
    flags.glob = flags.glob || part.glob || (startsWord && s[i] === '~');
    flags.dollar = flags.dollar || part.dollar;
    flags.cont = flags.cont || part.cont;
    i = part.next;
  }
  flags.glob = flags.glob || hasBraceGlob(mask);
  if (quotedAroundBracket(t, mask, flags.dollar)) throw new Unparsable(QUOTED_IN_BRACKET);
  // An escaped `\[` opens no bracket for git.
  const gitEscape = quotedInAnyWord(passed, passedMask.replace(/\\\[/g, '\0\0'), passedLists);
  const word = { t, ...flags, gitEscape, ...(flags.dollar ? { bare } : {}) };
  return { word, end: i, mask, bareMask };
}

/** A brace is a glob only as `{a,b}` or `{1..3}`; `@{u}`, `HEAD@{1}` and `stash@{0}` are plain words. @param {string} unquoted */
function hasBraceGlob(unquoted) {
  const open = unquoted.indexOf('{');
  const close = unquoted.lastIndexOf('}');
  return open >= 0 && close > open && /,|\.\./.test(unquoted.slice(open + 1, close));
}

// `EOF`, `\EOF`, `'EOF'` or `"EOF"`: where another form ends its body, bash and the guard can read it differently.
const DELIMITER = /^(\\?[\w.-]+|'[\w .-]+'|"[\w .-]+")$/;

/** A token of the reader. @typedef {{ kind: string, value: string, raw?: string, at?: number, end?: number, body?: { text: string } }} Token */
/** @typedef {{ segs: Segment[], seg: Segment, depth: number, opaque: string[] }} Scan */

/** The word of a token, read to its end. @param {string} raw */
function wordOf(raw) {
  const found = lexWord(raw, 0);
  // A safety line: no text is known in which the reader and `lexWord` end a word at another place.
  if (found.end < raw.length) throw new Unparsable('a word that goes on past where the guard reads it');
  return found;
}

/** What an unquoted delimiter lets bash do in the body of a here-document. @param {string} body */
function checkBody(body) {
  if (/\$[([]|`/.test(body)) throw new Unparsable('command substitution in a heredoc body');
  // bash joins the lines first: that hides a substitution, and a delimiter after it does not end the body
  if (body.includes('\\\n')) throw new Unparsable('a line continuation in a heredoc body');
  if (SETS.test(body)) throw new Unparsable('a computed variable in a heredoc body');
}

/** The forms of a redirect that are not read, seen before its target. @param {string} s @param {Token} token @param {string[]} opaque */
function checkRedirect(s, { value: op, end = 0 }, opaque) {
  if (/^[<>]$/.test(op) && s[end] === '(') throw new Unparsable('process substitution');
  if (opaque.length > 0 && op.startsWith('<<')) throw new Unparsable('`<<` next to `((`: a shift or a heredoc');
  const behind = s.slice(end);
  // bash joins the lines before it reads the operator: `<`, a continuation and `<` are a here-document
  if (/^[ \t]*\\\n/.test(behind)) throw new Unparsable('a line continuation after a redirect');
  if (/^[ \t]*#/.test(behind)) throw new Unparsable('a comment where a redirect needs its target');
}

/** The delimiter of a here-document, and its body when bash fills something in there. @param {Token | undefined} token */
function checkHeredoc(token) {
  const raw = token?.raw ?? '';
  if (!DELIMITER.test(raw)) throw new Unparsable('a heredoc delimiter that is no plain name');
  // The reader adds no newline behind a last line without one.
  if (!/['"\\]/.test(raw)) checkBody(`${token?.body?.text ?? ''}\n`);
}

/**
 * One redirect: records its target, the token behind it, and returns how many tokens that target takes.
 * @param {string} s @param {{ op: Token, next: Token | undefined }} pair @param {Scan} sc
 */
function readRedirect(s, { op, next }, { seg, opaque }) {
  checkRedirect(s, op, opaque);
  const target = next?.kind === 'word' ? next : undefined;
  const raw = target?.raw ?? '';
  const { word } = wordOf(raw);
  const { value } = op;
  seg.redirects?.push({ op: value, word });
  if (value === '<<' || value === '<<-') checkHeredoc(target);
  else if (!(value.endsWith('&') && /^(\d+|-)$/.test(word.t))) {
    (value === '<' || value === '<<<' || value === '<&' ? seg.ins : seg.outs).push(word);
  }
  return target === undefined ? 0 : 1;
}

/** Ends the current segment; `sep` is the operator after it, `depth` the number of open parentheses around it. @param {Scan} sc @param {string} sep */
function closeSegment(sc, sep) {
  const { seg } = sc;
  // A part with only a redirect such as `2>&1` counts too: the operator after it stands between two commands.
  if (seg.words.length + (seg.redirects?.length ?? 0) > 0) sc.segs.push({ ...seg, sep, depth: sc.depth });
  sc.seg = { words: [], outs: [], ins: [], redirects: [] };
}

/** An operator that is no redirect: it ends the segment. @param {string} s @param {Token} op @param {Scan} sc */
function scanOperator(s, { value, at = 0, end = 0 }, sc) {
  if (value === '\n') return closeSegment(sc, value);
  // bash joins the lines first: `&`, a continuation and `&` are one operator
  if (/^(\\\n)+[&|;()<>]/.test(s.slice(end))) throw new Unparsable('a line continuation in an operator');
  if (value === '(' && s[at - 1] === '(') sc.opaque.push('((');
  closeSegment(sc, value);
  sc.depth = Math.max(0, sc.depth + (value === '(' ? 1 : value === ')' ? -1 : 0));
}

/**
 * The first list `{a,b}` in `mask`: its parts as [from, to], or null. A `{x}` without a comma is plain text.
 * @param {string} mask @returns {[number, number][] | null}
 */
function firstList(mask) {
  for (let start = mask.indexOf('{'); start >= 0; start = mask.indexOf('{', start + 1)) {
    /** @type {[number, number][]} */
    const parts = [];
    let from = start + 1;
    let depth = 1;
    for (let i = from; i < mask.length && depth > 0; i += 1) {
      const c = mask[i];
      depth += c === '{' ? 1 : c === '}' ? -1 : 0;
      if (depth > 0 && !(c === ',' && depth === 1)) continue;
      parts.push([from, i]);
      from = i + 1;
    }
    if (depth === 0 && parts.length > 1) return parts;
  }
  return null;
}

/**
 * The words bash makes of the lists `{a,b}` in a word; past 256 words null. `mask` is the word with every quoted
 * character blanked out. A list in a list of more than 256 is past that too, before the stack is.
 * @param {string} text @param {string} [mask] @param {number} [depth] @returns {string[] | null}
 */
function braceWords(text, mask = text, depth = 0) {
  if (depth > 256) return null;
  const parts = firstList(mask);
  if (parts === null) return [text];
  const [open, close] = [(parts[0]?.[0] ?? 1) - 1, (parts.at(-1)?.[1] ?? 0) + 1];
  const words = [];
  for (const [from, to] of parts) {
    const pick = (/** @type {string} */ s) => s.slice(0, open) + s.slice(from, to) + s.slice(close);
    const made = braceWords(pick(text), pick(mask), depth + 1);
    if (made === null || words.length + made.length > 256) return null;
    words.push(...made);
  }
  return words;
}

// A sequence of numbers hides no name.
const NUMBERS = /\{-?\d+\.\.-?\d+(\.\.-?\d+)?\}/g;

/** `{a..e}`, and every other `..` inside braces: bash also drops the braces of `{..","}`. @param {string} mask */
function hasSequence(mask) {
  const rest = mask.replace(NUMBERS, '');
  const open = rest.indexOf('{');
  return open >= 0 && rest.slice(open, rest.lastIndexOf('}') + 1).includes('..');
}

/**
 * More braces than anyone writes, or a `}` before the first comma while the list goes on (bash makes `ax}` and `ab` of
 * `a{x},b}`): the guard does not read these.
 * @param {string} mask
 */
function oddBraces(mask) {
  if (mask.split('{').length > 65) return true;
  for (let at = mask.indexOf('{'); at >= 0; at = mask.indexOf('{', at + 1)) {
    const close = mask.indexOf('}', at);
    const comma = mask.indexOf(',', at);
    const later = close >= 0 && (comma < 0 || close < comma) ? mask.indexOf(',', close) : -1;
    if (later >= 0 && mask.includes('}', later)) return true;
  }
  return false;
}

const UNREAD_BRACES = 'braces that the guard does not read: write the words out';

// A name that goes on in what a list puts behind it.
const ABSORBS = /\uE000(\w|\{-?\d+\.\.)|\uE001[\w{@*#?!-]/;

/** A word with a brace list as the words bash makes of it, each still marked as not literal: every rule reads them. @param {Word} word @param {string} mask @param {string} bareMask @returns {Word[]} */
function listWords(word, mask, bareMask) {
  if (!mask.includes('{')) return [word];
  const words = oddBraces(mask) ? null : braceWords(word.t, mask);
  // The same lists on the mask itself: what is left there is a sequence, or no list at all.
  const masks = braceWords(mask);
  if (words === null || masks?.some(hasSequence)) throw new Unparsable(UNREAD_BRACES);
  // Bash makes the lists before it reads a variable: `$X{a,b}` is `$Xa` and `$Xb`.
  if (masks?.some((made) => ABSORBS.test(made))) throw new Unparsable('a variable against a brace list: write `${X}`');
  if (words.length === 1) return [word];
  const bares = word.bare === undefined ? null : braceWords(word.bare, bareMask);
  return words
    .map((t, i) => (bares === null ? { ...word, t } : { ...word, t, bare: bares[i] ?? t }))
    .filter((w) => w.t !== '');
}

/**
 * One word; an empty word is dropped unless it was quoted (`""`). A number right against a `<` or `>` that is no
 * descriptor for the reader was quoted, escaped, continued or too long: bash and the guard can read it differently.
 * @param {string} s @param {Token} token @param {Scan} sc
 */
function scanWord(s, { raw = '', end = 0 }, sc) {
  const { word, mask, bareMask } = wordOf(raw);
  if (/^\d+$/.test(word.t) && (s[end] === '<' || s[end] === '>'))
    throw new Unparsable('a quoted number in front of a redirect');
  if (word.t !== '' || /['"]/.test(raw)) sc.seg.words.push(...listWords(word, mask, bareMask));
}

/** @param {string} s @returns {Token[]} */
function tokensOf(s) {
  if (readExactly === null) throw new Unparsable(NO_READER);
  const { tokens, unsure } = readExactly(s);
  if (unsure !== null) throw new Unparsable(unsure);
  return tokens;
}

/**
 * The reader gives `(( … ))` as four brackets: what stands in it is the gap between the second and the third. Empty
 * when `op` is not the second one.
 * @param {string} s @param {(Token | undefined)[]} around the token before the operator, the operator and the one behind it
 */
function arithmeticText(s, [before, op, next]) {
  const second = op?.value === '(' && before?.kind === 'op' && before.value === '(' && before.end === op.at;
  return second && next?.kind === 'op' && next.value === ')' ? s.slice(op.end, next.at) : '';
}

/** What is refused in the text of a `(( … ))`. @param {string} inside @param {boolean} heredoc whether one waits for its body */
function checkArithmetic(inside, heredoc) {
  // The reader starts the body behind the line that closes the `((`, a reader that does not skip it starts earlier.
  if (heredoc && inside.includes('\n')) throw new Unparsable('a line break in `(( ))` with a here-document open');
  // For bash a `#` there is no comment, but the text is read as commands, where it would hide what follows.
  if (/(^|[ \t\n;&|()<>])#/.test(inside)) throw new Unparsable('a `#` at the start of a word in `(( ))`');
}

/**
 * Walks the tokens of `s` into the segments. What stands in `(( … ))` is read as commands, so every rule sees it.
 * @param {string} s @param {Scan} sc @param {number} [nested] how many `((` stand around `s`
 */
function scan(s, sc, nested = 0) {
  if (nested > 20) throw new Unparsable('more than 20 times `((` in each other');
  const tokens = tokensOf(s);
  // A here-document waits for its body from the next line break on.
  let heredoc = false;
  for (let i = 0; i < tokens.length; i += 1) {
    const [before, token, next] = [tokens[i - 1], tokens[i], tokens[i + 1]];
    if (token === undefined) break;
    if (token.kind === 'word') scanWord(s, token, sc);
    else if (/[<>]/.test(token.value)) {
      heredoc ||= /^<<-?$/.test(token.value);
      i += readRedirect(s, { op: token, next }, sc);
    } else {
      scanOperator(s, token, sc);
      heredoc &&= token.value !== '\n';
      const inside = arithmeticText(s, [before, token, next]);
      checkArithmetic(inside, heredoc);
      if (inside !== '') scan(inside, sc, nested + 1);
    }
  }
}

/** @param {string} s @returns {{ segs: Segment[], opaque: string[] }} */
function segmentsOf(s) {
  // A carriage return is no line break for bash: `\<CR><LF>` is no continuation. Nobody needs one here: refuse.
  if (s.includes('\r')) throw new Unparsable('carriage return');
  /** @type {Scan} */
  const sc = { segs: [], seg: { words: [], outs: [], ins: [], redirects: [] }, depth: 0, opaque: [] };
  scan(s, sc);
  closeSegment(sc, '');
  return { segs: sc.segs, opaque: sc.opaque };
}

// ---------------------------------------------------------------------------------------------------------------
// 2. From segment to command: env assignments, wrappers, shells.

// One option table per wrapper: an option that is not in its table makes the command unparsable (fail closed), so a
// value that the guard does not know about can never be read as the program.
/** @type {Record<string, { flags: string[], values: string[] }>} */
const WRAPPER_OPTIONS = {
  env: { flags: ['-i', '-0', '-v', '-', '--ignore-environment', '--null', '--debug'], values: ['-u', '--unset'] },
  command: { flags: ['-p'], values: [] },
  builtin: { flags: [], values: [] },
  exec: { flags: ['-c', '-l'], values: ['-a'] },
  time: { flags: ['-p'], values: [] },
  nohup: { flags: [], values: [] },
  nice: { flags: [], values: ['-n', '--adjustment'] },
  ionice: { flags: ['-t', '--ignore'], values: ['-c', '-n', '--class', '--classdata'] },
  timeout: {
    flags: ['--foreground', '--preserve-status', '-v', '--verbose'],
    values: ['-s', '--signal', '-k', '--kill-after'],
  },
  sudo: { flags: ['-E', '-H', '-n', '-P', '-S', '--preserve-env'], values: ['-u', '-g', '--user', '--group'] },
  doas: { flags: ['-n'], values: ['-u'] },
  xargs: {
    flags: [
      '-0',
      '-r',
      '-t',
      '-x',
      '-p',
      '--null',
      '--no-run-if-empty',
      '--verbose',
      '--exit',
      '--interactive',
      '--open-tty',
      '--replace',
      '--eof',
    ],
    values: [
      '-I',
      '-n',
      '-P',
      '-L',
      '-s',
      '-d',
      '-E',
      '-a',
      '--max-args',
      '--max-procs',
      '--max-lines',
      '--max-chars',
      '--delimiter',
      '--arg-file',
    ],
  },
  setsid: { flags: ['-c', '-f', '-w', '--ctty', '--fork', '--wait'], values: [] },
  stdbuf: { flags: [], values: ['-i', '-o', '-e', '--input', '--output', '--error'] },
  flock: {
    flags: ['-n', '-x', '-s', '-u', '-o', '--nonblock', '--exclusive', '--shared', '--unlock'],
    values: ['-w', '-E', '--timeout', '--wait', '--conflict-exit-code'],
  },
  busybox: { flags: [], values: [] },
};
const WRAPPERS = new Set(Object.keys(WRAPPER_OPTIONS));
const SHELLS = new Set(['sh', 'bash', 'zsh', 'dash', 'ksh', 'fish', 'ash', 'csh', 'tcsh']);
const COMMAND_STRING = new Set(['su', 'script', 'flock', 'runuser']);
// Programs that write, delete or run what they are given: fed from a pipe by xargs the guard cannot see the paths.
const FED_WRITERS = new Set([
  'rm',
  'rmdir',
  'unlink',
  'shred',
  'truncate',
  'mv',
  'tee',
  'touch',
  'mkdir',
  'chmod',
  'chown',
  'chgrp',
  'cp',
  'install',
  'ln',
  'rsync',
  'dd',
  'sed',
  'perl',
  'ruby',
  'awk',
  'gawk',
  'tar',
  'bsdtar',
  'unzip',
  'find',
]);
// `NAME=value` and `NAME+=value`; the name has no trailing `+`.
const ASSIGN = /^([A-Za-z_][A-Za-z0-9_]*)\+?=(.*)$/s;
// Shell keywords. The first group only introduces a command (stripped, the command after it is checked); the second
// group hides its words from the command position (a loop head, a case pattern) and counts as shell control flow.
const KEYWORD_LEAD = new Set(['if', 'then', 'else', 'elif', 'do', 'while', 'until', 'coproc', '{', '!']);
const KEYWORD_HEAD = new Set(['for', 'select', 'case', 'in', 'function', 'fi', 'done', 'esac', '}']);

/** How many words the option `o` of wrapper `name` takes; an unknown option is unparsable. @param {string} name @param {string} o */
function optionWidth(name, o) {
  const spec = WRAPPER_OPTIONS[name] ?? { flags: [], values: [] };
  const width = o.startsWith('--') ? longWidth(spec, o) : shortWidth(spec, o);
  if (width !== null) return width;
  if (name === 'nice' && /^-\d+$/.test(o)) return 1;
  throw new Unparsable(`option ${o} of ${name} is not known to the guard`);
}

/** @param {{ flags: string[], values: string[] }} spec @param {string} o @returns {number | null} */
function longWidth(spec, o) {
  const base = o.split('=')[0] ?? o;
  if (spec.flags.includes(base)) return 1;
  if (spec.values.includes(o)) return 2;
  return o.includes('=') && spec.values.includes(base) ? 1 : null;
}

/** @param {{ flags: string[], values: string[] }} spec @param {string} o @returns {number | null} */
function shortWidth(spec, o) {
  if (spec.flags.includes(o)) return 1;
  if (spec.values.includes(o)) return 2;
  if (o.length > 2 && spec.values.includes(o.slice(0, 2))) return 1; // -oL, -n1, -I{}
  const bundle = /^-[a-zA-Z]{2,}$/.test(o) && [...o.slice(1)].every((ch) => spec.flags.includes(`-${ch}`));
  return bundle ? 1 : null;
}

/** Options that run a text as a command or change the directory. @param {string} name @param {string} a */
function rejectOption(name, a) {
  if (name === 'env' && /^-[a-zA-Z]*[SC]|^--(split-string|chdir)/.test(a))
    throw new Unparsable('env -S runs a text as a command and env -C changes the directory');
  if (name === 'flock' && /^-[a-zA-Z]*c$|^--command/.test(a)) throw new Unparsable('flock -c runs a text as a command');
}

/**
 * `env` and `sudo` read every word with `=` before the command as an assignment, whatever its name; `sudo` runs a word
 * that starts with `/`. @param {string} name @param {string} a
 */
const namesVariable = (name, a) => a.includes('=') && (name === 'env' || (name === 'sudo' && !a.startsWith('/')));

/** Bash still expands this word, so it can become several words: the command itself. @param {Word} word */
const expands = (word) => word.glob || word.dollar || word.cont;

/** One assignment word; an unusual name has to be literal. @param {Word} word @returns {{ name: string, value: string }} */
function readVariable(word) {
  if (expands(word) && !ASSIGN.test(word.t)) throw new Unparsable('assignment is not literal');
  const at = word.t.indexOf('=');
  return { name: word.t.slice(0, at).replace(/\+$/, ''), value: word.t.slice(at + 1) };
}

/**
 * Moves the assignments at the start of `words` to `assigns`.
 * @param {string} name @param {Word[]} words @param {{ name: string, value: string }[]} assigns @returns {Word[]}
 */
function takeVariables(name, words, assigns) {
  const end = words.findIndex((word) => !namesVariable(name, word.t));
  const count = end < 0 ? words.length : end;
  assigns.push(...words.slice(0, count).map(readVariable));
  return words.slice(count);
}

/** Without the first `count` words, the wrapper itself or what belongs to it; each of them has to be literal. @param {Word[]} words @param {number} count @returns {Word[]} */
function dropWords(words, count) {
  if (words.slice(0, count).some(expands))
    throw new Unparsable('a launcher, its option, duration or lock file is not literal');
  return words.slice(count);
}

/**
 * Drops the wrapper's own options (and its duration or lock word for `timeout` and `flock`) and collects `env`
 * assignments. @param {string} name @param {Word[]} rest @param {{ name: string, value: string }[]} assigns
 * @returns {Word[]} the remaining words
 */
function unwrap(name, rest, assigns) {
  let words = rest;
  while (words.length > 0) {
    const a = words[0]?.t ?? '';
    if (!a.startsWith('-') && namesVariable(name, a)) {
      words = takeVariables(name, words, assigns);
      continue;
    }
    rejectOption(name, a);
    if (!a.startsWith('-') || (a === '-' && name !== 'env')) break;
    if (a === '--') {
      if (name === 'sudo' && words[1]?.t.includes('='))
        throw new Unparsable('sudo -- runs a word with = as the program');
      words = takeVariables(name, words.slice(1), assigns);
      break;
    }
    words = dropWords(words, optionWidth(name, a));
  }
  return name === 'timeout' || name === 'flock' ? dropWords(words, 1) : words;
}

// An option of `env`, alone or with its next word, that takes `GH_REPO` of the session away from the command.
const EMPTIES_REPO = /^(-|-[0v]*i[0v]*|--ignore-environment|-u=?GH_REPO|--unset=GH_REPO|(-u|--unset) GH_REPO)$/;

/** Whether `env` in front of a command does that. @param {string[]} lead the words before the program */
function emptiesRepo(lead) {
  const at = lead.findIndex((word) => basename(word) === 'env');
  if (at < 0) return false;
  return lead
    .slice(at + 1)
    .some((word, i, all) => EMPTIES_REPO.test(word) || EMPTIES_REPO.test(`${all[i - 1]} ${word}`));
}

/** @param {Segment} seg @returns {Cmd} */
export function commandOf(seg) {
  /** @type {{ name: string, value: string }[]} */
  const assigns = [];
  /** @type {string[]} */
  const wrappers = [];
  /** @type {Cmd['fed']} */
  let fed;
  let words = seg.words;
  const take = () => {
    for (let m = ASSIGN.exec(words[0]?.t ?? ''); m !== null; m = ASSIGN.exec(words[0]?.t ?? '')) {
      assigns.push({ name: m[1] ?? '', value: m[2] ?? '' });
      words = words.slice(1);
    }
  };
  /** @type {string[]} */
  const keywords = [];
  const lead = () => {
    while (words[0] !== undefined && KEYWORD_LEAD.has(words[0].t)) {
      keywords.push(words[0].t);
      words = words.slice(1);
    }
    if (words[0] !== undefined && KEYWORD_HEAD.has(words[0].t)) {
      keywords.push(words[0].t);
      words = [];
    }
  };
  lead();
  take();
  lead();
  while (words[0] !== undefined && WRAPPERS.has(basename(words[0].t))) {
    const name = basename(words[0].t);
    wrappers.push(name);
    const rest = dropWords(words, 1);
    words = name === 'command' && /^-[vV]$/.test(rest[0]?.t ?? '') ? [] : unwrap(name, rest, assigns);
    if (name === 'xargs') fed ??= { options: rest.slice(0, rest.length - words.length), words };
    take();
  }
  const base = {
    ...{ assigns, wrappers, keywords, outs: seg.outs, ins: seg.ins, sep: seg.sep ?? '', depth: seg.depth ?? 0 },
    ...{ redirects: seg.redirects ?? [], ...(fed === undefined ? {} : { fed }) },
  };
  const head = words[0];
  if (head === undefined) return { ...base, program: '', args: [], bad: null };
  const program = basename(head.t).toLowerCase();
  const args = words.slice(1);
  const emptied = emptiesRepo(seg.words.slice(0, seg.words.length - words.length).map((w) => w.t));
  return { ...base, head: head.t, program, args, emptied, bad: badCommand(head, program, args) };
}

/** @param {Word} head @param {string} program @param {Word[]} args @returns {string | null} */
function badCommand(head, program, args) {
  if ((head.glob && !['[', '[['].includes(head.t)) || head.dollar || head.cont) return 'command word is not literal';
  if (head.t === '') return 'the command word is empty';
  if (['eval', 'source', '.', 'watch', 'parallel'].includes(program)) return `${program} runs a text as a command`;
  const a = args.map((w) => w.t);
  if (COMMAND_STRING.has(program) && a.some((x) => /^-[a-zA-Z]*c$|^--command/.test(x)))
    return `${program} -c runs a text as a command`;
  if (!SHELLS.has(program)) return null;
  if (a.some((x) => /^-[a-zA-Z]*c/.test(x)) || !a.some((x) => !x.startsWith('-')))
    return `${program} -c runs a text as a command`;
  return null;
}

/**
 * @param {string} command
 * @returns {{ cmds: Cmd[], unparsable: string | null, opaque: string[] }}
 */
export function parseBash(command) {
  try {
    const { segs, opaque } = segmentsOf(command);
    return { cmds: segs.map(commandOf), unparsable: null, opaque };
  } catch (error) {
    if (error instanceof Unparsable) return { cmds: [], unparsable: error.message, opaque: [] };
    throw error;
  }
}

// ---------------------------------------------------------------------------------------------------------------
// 3. Paths: secrets (#1), .git (#5), generated files (#15), committed migrations (#16), outside the worktree (#18).

const GENERATED = [
  'src/web/routeTree.gen.ts',
  'src/api/db/schema.ts',
  'src/core/api/db/schema.ts',
  'db/schema.snapshot.sql',
];
const SECRET_SEGMENT =
  /^(\.env(\.(?!example$).*)?|id_(rsa|dsa|ecdsa|ed25519)|.*\.pem|\.ssh|\.aws|\.gnupg|\.netrc|\.git-credentials)$/i;
const SAFE_TARGETS = new Set(['/dev/null', '/dev/stdout', '/dev/stderr', '/dev/tty']);
const DESTRUCTIVE = new Set(['rm', 'rmdir', 'unlink', 'shred', 'truncate', 'mv']);

const SECRET_PLACE = /(^|\/)\.config\/(gh|gcloud)(\/|$)|(^|\/)\.(azure|kube|docker)(\/|$)|\.vault-token/;
// Names a glob word is tried against; a dotfile name only counts when the pattern itself starts with a literal dot.
const SECRET_NAMES = [
  '.env',
  '.env.local',
  '.env.production',
  '.ssh',
  '.aws',
  '.gnupg',
  '.netrc',
  '.git-credentials',
].concat(['id_rsa', 'id_dsa', 'id_ecdsa', 'id_ed25519', 'server.pem', 'secret', 'secrets']);

/** @param {string} text */
export function isSecretPath(text) {
  const parts = text.split(/[/:=\\]/).filter((p) => p !== '');
  if (parts.some((p) => SECRET_SEGMENT.test(p)) || SECRET_PLACE.test(text)) return true;
  const last = parts.at(-1) ?? '';
  // A bare name only counts with an extension, so that `rg secret src` (a pattern) stays allowed.
  return /secret/i.test(last) && (text.includes('/') || /\.[a-z0-9]+$/i.test(last));
}

/** A glob that can match a secret file name (`.env*`, `.en?`, `id_*`). @param {string} text @param {Mode} mode */
function globHitsSecret(text, mode) {
  return text.split('/').some((seg) => {
    // Pure wildcards (`*`, `*.*`) stay allowed, but `.*` reaches `.env`, `.ssh` and `.aws`.
    if (!/[^*?[\]{},.]/.test(seg) && !seg.startsWith('.')) return false;
    if (seg === '.' || seg === '..') return false;
    const re = globRegex(seg, mode);
    const dotless = /^[*?[{]/.test(seg);
    return SECRET_NAMES.some((n) => !(dotless && n.startsWith('.')) && re.test(n));
  });
}

/** @param {string} text @param {boolean} glob @param {Mode} [mode] */
function secretWord(text, glob, mode = 'shell') {
  if (isSecretPath(text) || (glob && globHitsSecret(text, mode))) return true;
  const words = glob ? braceWords(text) : [];
  return words === null || words.some((word) => isSecretPath(word) || globHitsSecret(word, mode));
}

/** What a word can name after an `@` (`body=@file`, also up to a `;` as in `@file;type=x`) or behind the letters of a short option (`-Ffile`). @param {string} t */
function attachedParts(t) {
  const afterAt = [...t.matchAll(/@/g)]
    .map((m) => t.slice(m.index + 1))
    .flatMap((part) => [part, part.split(';')[0] ?? '']);
  const letters = /^-([a-zA-Z]+)/.exec(t)?.[1] ?? '';
  return [...afterAt, ...[...letters].map((_, i) => t.slice(i + 2))];
}

/** The part before a `#` (`file#label`); with whitespace it is prose or a label, so only the exact names count, and `.env.<x>` only without whitespace. @param {string} part @param {boolean} glob */
function secretBeforeHash(part, glob) {
  if (!/\s/.test(part)) return secretWord(part, glob);
  return part.split(/[/:=\\]/).some((p) => SECRET_SEGMENT.test(p) && !(/^\.env\./i.test(p) && /\s/.test(p)));
}

/** A word of a command: the whole of it, and the parts of it that can name a file. @param {Word} w */
function secretInWord({ t, glob }) {
  return (
    [t, ...attachedParts(t)].some((p) => secretWord(p, glob)) ||
    [...t.matchAll(/#/g)].some((m) => secretBeforeHash(t.slice(0, m.index), glob))
  );
}

/** A `.git` path segment, also the shared common directory of a linked worktree. @param {string} path */
function hasGitSegment(path) {
  return /(^|[/\\])\.git([/\\]|$)/i.test(path);
}

/** @param {string} text @param {Env} env */
function expandTmp(text, env) {
  return text.replace(/^\$\{?TMPDIR\}?(?=\/|$)/, env.tmp);
}

/** @param {string} abs @param {string} base */
function within(abs, base) {
  const rel = relative(base, abs);
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
}

/**
 * The path with symlinks resolved for the part that exists (the rest is appended as written), so a link inside the
 * worktree that points at `.git` or `db/migrations` is judged by where it leads.
 * @param {string} abs
 */
function realResolve(abs) {
  let rest = '';
  let cur = abs;
  for (;;) {
    try {
      return join(realpathSync(cur), rest);
    } catch {
      const parent = dirname(cur);
      if (parent === cur) return abs;
      rest = join(basename(cur), rest);
      cur = parent;
    }
  }
}

/** The text of a link, or null when the path is no link or cannot be read. @param {string} path */
function linkText(path) {
  try {
    return readlinkSync(path);
  } catch {
    return null;
  }
}

/**
 * A path as the system resolves it: segment by segment from `from`, each link at its place, so before a `..` behind it.
 * A link whose target is not there yet counts as that target.
 * @param {string} text @param {string} from a path without links @param {{ links: number }} [left] as many as the system follows
 * @returns {string}
 */
function followed(text, from, left = { links: 40 }) {
  let cur = isAbsolute(text) ? '/' : from;
  for (const name of text.split('/')) {
    if (name === '' || name === '.') continue;
    const next = name === '..' ? dirname(cur) : join(cur, name);
    const link = name === '..' || left.links === 0 ? null : linkText(next);
    if (link !== null) left.links -= 1;
    cur = link === null ? next : followed(link, cur, left);
  }
  return cur;
}

/** `text` from the folder `cwd`, as the system resolves it. @param {string} text @param {string} cwd */
const systemPath = (text, cwd) => followed(text, followed(cwd, '/'));

/** What a word names: the path as `typed`, and where it leads (`real`): by its links, and as the system resolves it. @param {string} text @param {Env} env */
function resolved(text, env) {
  const t = expandTmp(text, env);
  const typed = resolve(realResolve(env.cwd), t);
  return { typed, real: [realResolve(typed), systemPath(t, env.cwd)] };
}

/** Unknown (`$`), home (`~`) or outside the worktree and the temp directory. @param {string} text @param {Env} env */
function outside(text, env) {
  const t = expandTmp(text, env);
  if (SAFE_TARGETS.has(t)) return false;
  if (/[$`]/.test(t) || t.startsWith('~')) return true;
  const bases = [realResolve(env.root), realResolve(env.tmp)];
  return resolved(t, env).real.some((abs) => !bases.some((base) => within(abs, base)));
}

/** @param {string[]} paths @param {Env} env @returns {string[]} the paths from the root */
function fromRoot(paths, env) {
  const root = realResolve(env.root);
  return [...new Set(paths.map((path) => relative(root, path)))];
}

/** The paths from the root that a rule that protects looks at: as typed and where it leads. @param {string} text @param {Env} env */
function relsOf(text, env) {
  const { typed, real } = resolved(text, env);
  return fromRoot([typed, ...real], env);
}

/** A target that is a directory (trailing slash, `.`, `..` or one that exists): a write there reaches everything under it. @param {string} text @param {Env} env */
function isDirTarget(text, env) {
  if (/(^|\/)\.{1,2}\/?$/.test(text) || text.endsWith('/')) return true;
  return resolved(text, env).real.some((path) => {
    try {
      return statSync(path).isDirectory();
    } catch {
      return false;
    }
  });
}

/** @param {string} rel */
function isGenerated(rel) {
  return GENERATED.includes(rel.toLowerCase()) || /\.gen\.tsx?$/i.test(rel);
}

/**
 * How a pattern is read (spec `starter-guard-brackets`): as the shell, Grep and Glob (`shell`), as a git pathspec,
 * where a backslash takes the next character as it is, or as text that may be no pattern at all, such as JSON or a
 * literal file name (`text`). @typedef {'shell' | 'pathspec' | 'text'} Mode
 */

const NAMED_CLASS = /\[:[a-z]+:\]/y;

/** What stands in the bracket that opens at `i`: `end` is its `]`, or the length of `p` without one; `odd`: the guard does not read it exactly. @param {string} p @param {number} i */
function readBracket(p, i) {
  const negated = p[i + 1] === '!' || p[i + 1] === '^';
  const start = i + (negated ? 2 : 1);
  let [end, named, loose, odd] = [start, false, false, false];
  while (end < p.length && (p[end] !== ']' || end === start)) {
    NAMED_CLASS.lastIndex = end;
    const name = NAMED_CLASS.exec(p)?.[0];
    if (name !== undefined) {
      named = true;
      odd ||= p[end - 1] === '-';
      end += name.length;
      continue;
    }
    loose ||= p[end] === '[';
    // A backslash, or a `[=`, `[.` or `[:` that is no named class.
    odd ||= /^(\\|\[[:.=])/.test(p.slice(end, end + 2));
    end += 1;
  }
  return { negated, start, end, named, odd: odd || (named && loose) };
}

const LITERAL_BRACKET = { src: '\\[', length: 1 };

/** @param {string} source */
function isRegex(source) {
  try {
    RegExp(source);
    return true;
  } catch {
    return false;
  }
}

/**
 * The bracket from `start` to its `]` at `end`: exactly its characters, or any one character when it is negated or has
 * a named class. A range that runs backwards stays in the source, so the whole pattern counts as anything. A negated
 * one is tried behind the `/` it leaves out: there `[!-*]` runs backwards too.
 * @param {string} p @param {{ start: number, end: number, negated: boolean, named: boolean }} at
 */
function classOf(p, { start, end, negated, named }) {
  const chars = p.slice(start, end).replace(/[\\\]^[]/g, '\\$&');
  const any = named || (negated && isRegex(`[/${chars}]`));
  return { src: any ? '[^/]' : `[${negated ? '/' : ''}${chars}]`, end: end + 1 };
}

/** Whether the literal text in front of `i`, back to the last `/`, `{` or `,`, starts a secret name. @param {string} p @param {number} i */
function startsSecretName(p, i) {
  // No secret name has 20 characters, so what stands further back does not matter.
  const tail = p.slice(Math.max(0, i - 20), i);
  const front = (tail.split(/[{,/]/).at(-1) ?? '').toLowerCase();
  return front !== '' && SECRET_NAMES.some((name) => name.startsWith(front));
}

/**
 * The bracket at `i` (`[abc]`, `[!x]`, `[[:alpha:]]`) as a regex source and its end. One that the guard does not read
 * exactly counts as anything up to the end of the pattern; a `[` without an end is that character.
 * @param {string} p @param {number} i @param {Mode} [mode] @returns {{ src: string, end: number }}
 */
function bracketClass(p, i, mode = 'shell') {
  const literal = { src: LITERAL_BRACKET.src, end: i + LITERAL_BRACKET.length };
  // Without any `]` there is no bracket: a long row of `[` stays quick.
  if (!p.includes(']', i + 1)) return literal;
  const { negated, start, end, named, odd } = readBracket(p, i);
  const closed = end < p.length;
  const unread = closed ? odd : named || (negated && p[start] === ']');
  if (!unread) return closed ? classOf(p, { start, end, negated, named }) : literal;
  if (mode !== 'text' || startsSecretName(p, i)) return { src: '.*', end: p.length };
  const first = p.indexOf(']', start + 1);
  return first < 0 ? literal : classOf(p, { start, end: first, negated, named: false });
}

/**
 * Where the first list opens that holds a bracket with a comma or a brace in it, or the length of `p`: where such a
 * list splits is unknown, so from there on the pattern is anything. One pass, however many braces there are.
 * @param {string} p @param {Mode} mode
 */
function firstSplitList(p, mode) {
  if (!p.includes('{')) return p.length;
  /** @type {number[]} */
  const open = [];
  for (let j = 0; j < p.length; j += 1) {
    if (p[j] === '{') open.push(j);
    else if (p[j] === '}') open.pop();
    // As in `globSource`: outside a list a `\[` in a pathspec opens no bracket.
    else if (open.length === 0 && mode === 'pathspec' && /^\\[[\\]/.test(p.slice(j, j + 2))) j += 1;
    else if (p[j] === '[') {
      const read = mode !== 'text' || startsSecretName(p, j);
      // In a list, what text does not read as a bracket stays part of the list, braces too.
      if (!read && open.length > 0) continue;
      const { end } = bracketClass(p, j, mode);
      if (read && open.length > 0 && /[,{}]/.test(p.slice(j, end))) return Number(open[0]);
      j = end - 1;
    }
  }
  return p.length;
}

/**
 * Whether a quoted or escaped `]`, `-` or `:` stands inside an unquoted bracket; a `-` right before the closing `]`
 * passes, unless `text` still has its backslash, as git gets it. `mask` is `text` with every such character blanked
 * out, so the reader finds the unquoted brackets.
 * @param {string} text @param {string} mask
 */
function quotedInBracket(text, mask) {
  if (!mask.includes('\0')) return false;
  for (let i = mask.indexOf('['); i >= 0; i = mask.indexOf('[', i + 1)) {
    const { src, end } = bracketClass(mask, i);
    if (src === LITERAL_BRACKET.src) continue;
    const passes = (/** @type {number} */ k) => text[k] === '-' && k === end - 2 && text[k - 1] !== '\\';
    for (let k = i + 1; k < end - 1; k += 1)
      if (mask[k] === '\0' && ']-:'.includes(text[k] ?? ' ') && !passes(k)) return true;
    i = end - 1;
  }
  return false;
}

const QUOTED_IN_BRACKET =
  'a quoted or escaped `]`, `-` or `:` inside brackets: write a range such as `[0-9]` or the literal name, or put a search pattern in single quotes';

/** What a refusal adds when a word with a `[` is refused for what its pattern can match. @param {string[]} words */
const wayOut = (words) =>
  words.some((word) => word.includes('[')) ? ': write a range such as `[0-9]` or the literal name' : '';

/** The end of the brace group that opens at `i` (matching depth), or -1. @param {string} p @param {number} i */
function braceEnd(p, i) {
  let depth = 0;
  for (let j = i; j < p.length; j += 1) {
    if (p[j] === '{') depth += 1;
    if (p[j] === '}' && (depth -= 1) === 0) return j;
  }
  return -1;
}

/** The brace group at `i` as a regex source and its end; a sequence `{a..c}` counts as anything. @param {string} p @param {number} i @param {Mode} mode @returns {{ src: string, end: number }} */
function braceGroup(p, i, mode) {
  const close = braceEnd(p, i);
  if (close < 0) return { src: '\\{', end: i + 1 };
  const inner = p.slice(i + 1, close);
  if (inner.includes('..') && !inner.includes(',')) return { src: '[^/]*', end: close + 1 };
  const parts = inner.split(',').map((part) => globSource(part, mode));
  // One choice needs no group, and an empty one is nothing: a group would keep the stars around it apart.
  const choices = [...new Set(parts)];
  return { src: choices.length === 1 ? (choices[0] ?? '') : `(?:${choices.join('|')})`, end: close + 1 };
}

/** A glob (`*`, `?`, `[…]`, `{a,b}`, `{a..c}`) as regex source. @param {string} p @param {Mode} [mode] @returns {string} */
function globSource(p, mode = 'shell') {
  let source = '';
  const split = firstSplitList(p, mode);
  for (let i = 0; i < split; i += 1) {
    const ch = p[i] ?? '';
    if (ch === '*') source += '[^/]*';
    else if (ch === '?') source += '[^/]';
    else if (ch === '[' || ch === '{') {
      const group = ch === '[' ? bracketClass(p, i, mode) : braceGroup(p, i, mode);
      source += group.src;
      i = group.end - 1;
    } else if (ch === '\\' && mode === 'pathspec') {
      // `\[` opens no bracket. Behind any other backslash the next character is read as without it: `\*` stays broad.
      if (p[i + 1] === '[' || p[i + 1] === '\\') source += `\\${p[(i += 1)]}`;
    } else source += /[.+^$|\\()}]/.test(ch) ? `\\${ch}` : ch;
  }
  if (split < p.length) source += '.*';
  // Stars side by side are one: a regex tries every way to share a name between them.
  return source.replace(/(?:\[\^\/\]\*){2,}/g, '[^/]*');
}

/** A git pathspec glob: `*` and `?` also match a slash. @param {string} pattern @returns {RegExp} */
function pathspecRegex(pattern) {
  try {
    const source = globSource(pattern, 'pathspec').replaceAll('[^/]*', '.*').replaceAll('[^/]', '.');
    return new RegExp(`^${source}$`, 'i');
  } catch {
    return /./;
  }
}

/** @param {string} pattern @param {Mode} [mode] @returns {RegExp} */
function globRegex(pattern, mode = 'shell') {
  try {
    return new RegExp(`^${globSource(pattern, mode)}$`, 'i');
  } catch {
    return /./; // an unreadable pattern counts as matching everything: fail closed
  }
}

/**
 * Why writing to this path is refused, or null. `destructive`: a parent directory counts too (rm, mv).
 * @param {{ text: string, glob: boolean, destructive: boolean, pathspec?: boolean }} target @param {Env} env
 * @returns {string | null}
 */
function protectedReason({ text, ...target }, env) {
  for (const rel of relsOf(text, env)) {
    const why = relReason(rel, target, env);
    if (why !== null) return why;
  }
  return null;
}

/** @param {string} typed @param {{ glob: boolean, destructive: boolean, pathspec?: boolean }} target @param {Env} env @returns {string | null} */
function relReason(typed, { glob, destructive, pathspec = false }, env) {
  // In a pathspec a backslash takes the next character as it is. A pattern keeps it: inside a bracket it counts.
  const rel = pathspec ? typed.replace(/\\(.)/g, '$1') : typed;
  const low = rel.toLowerCase();
  if (rel.startsWith('..') || isAbsolute(rel)) return null;
  const files = [...GENERATED, ...env.migrations()];
  const migration = (/** @type {string} */ p) => !GENERATED.includes(p);
  if (low === '.git' || low.startsWith('.git/')) return `${rel} is inside .git: hooks and config are not edited (#5)`;
  if (rel !== '' && isGenerated(rel)) return `${rel} is generated: run the script that makes it (#15)`;
  const prefix = rel === '' ? '' : `${low}/`;
  const hit = files.find((p) => p.toLowerCase() === low || (destructive && p.toLowerCase().startsWith(prefix)));
  if (hit !== undefined) {
    return migration(hit)
      ? `${hit} is a committed migration: never change it, make a new one (#16)`
      : `${hit} is generated: run the script that makes it (#15)`;
  }
  if (glob) return globReason(typed, files, { destructive, pathspec });
  return destructive && rel === '' ? '.git and the whole worktree are not removed (#5)' : null;
}

/**
 * A glob matching a protected file; a destructive glob (rm, mv) also counts when it can match a directory above
 * one or `.git` (`rm -rf *`, `rm -rf .g*`, `rm -rf db/m*`).
 * A git pathspec (`pathspec`) is expanded by git itself, where `*` also matches a slash.
 * @param {string} rel @param {string[]} files @param {{ destructive: boolean, pathspec: boolean }} mode
 */
function globReason(rel, files, { destructive, pathspec }) {
  const re = pathspec ? pathspecRegex(rel) : globRegex(rel);
  const above = files.flatMap((p) =>
    p
      .split('/')
      .slice(0, -1)
      .map((_, i, parts) => parts.slice(0, i + 1).join('/')),
  );
  // A first segment that starts with a literal dot and can be `.git`, with something under it, writes into .git.
  const first = rel.split('/')[0] ?? '';
  const hidesGit = !/^[*?[{]/.test(first) && globRegex(first, pathspec ? 'pathspec' : 'shell').test('.git');
  const intoGit = rel.includes('/') && hidesGit ? ['.git'] : [];
  const candidates = destructive ? [...files, ...above, '.git'] : [...files, ...intoGit];
  const hit = candidates.find((p) => re.test(p) || (p === '.git' && intoGit.length > 0));
  return hit === undefined ? null : `${rel} can match ${hit}, which is protected (#5, #15, #16)${wayOut([rel])}`;
}

// ---------------------------------------------------------------------------------------------------------------
// 4. git rules (#2, #3, #4, #5, #6, #7, #13).

const GIT_ENV = /^(GIT_CONFIG[A-Z_]*|GIT_DIR|GIT_WORK_TREE|GIT_COMMON_DIR|GIT_EXEC_PATH|GIT_SSH_COMMAND)$/;
const PERSIST =
  /^(core\.(pager|fsmonitor|editor|sshcommand|askpass|gitproxy)|sequence\.editor|alias\.|diff\.external|trailer\.|diff\.[^.]*\.(textconv|command)|filter\.[^.]+\.(clean|smudge|process)|credential\.|gpg\.|merge\.[^.]+\.driver|include\.|includeif\.|uploadpack\.|url\..*\.insteadof|protocol\.|pager\.|mergetool\.|difftool\.|interactive\.difffilter|core\.alternaterefscommand)/;
const GIT_READISH = new Set([
  'log',
  'diff',
  'show',
  'status',
  'grep',
  'ls-files',
  'blame',
  'rev-parse',
  'cat-file',
  'ls-tree',
  'show-ref',
  'branch',
  'add',
  'commit',
  'fetch',
  'pull',
  'push',
  'config',
  'remote',
]);
const GIT_PATH_WRITERS = new Set(['rm', 'mv', 'checkout', 'restore', 'apply', 'checkout-index', 'clean']);
const VALUE_GLOBALS = new Set(['-C', '-c', '--git-dir', '--work-tree', '--namespace', '--config-env']);
// Every other global option git has takes a value or changes what runs, so only these are read; another one is refused
// (`--attr-source HEAD push`, `--super-prefix x`). `--exec-path` is only known as `--exec-path=<dir>` (denied below).
const FLAG_GLOBALS = new Set([
  '--no-pager',
  '-p',
  '-P',
  '--paginate',
  '--no-optional-locks',
  '--literal-pathspecs',
  '--glob-pathspecs',
  '--noglob-pathspecs',
  '--icase-pathspecs',
  '--no-replace-objects',
  '--bare',
  '--no-advice',
  '--version',
  '--help',
  '-h',
  '--html-path',
  '--man-path',
  '--info-path',
  '--exec-path',
]);
const CONFIG_VALUE_FLAGS = new Set(['--file', '-f', '--blob', '--default', '--type', '-t']);

/** @param {string} kv `key=value` @returns {{ key: string, value: string }} */
function splitConfig(kv) {
  const eq = kv.indexOf('=');
  return { key: eq < 0 ? kv : kv.slice(0, eq), value: eq < 0 ? '' : kv.slice(eq + 1) };
}

/** @param {Word | undefined} w */
const isOption = (w) => w?.t.startsWith('-') === true;

/** A global option git has that the guard reads, with or without `=value`. @param {string} a */
function knownGlobal(a) {
  const name = a.split('=')[0] ?? a;
  return VALUE_GLOBALS.has(name) || FLAG_GLOBALS.has(name);
}

/** @param {Cmd} cmd */
export function parseGit(cmd) {
  const args = cmd.args;
  /** @type {{ key: string, value: string }[]} */
  const configs = [];
  /** @type {string[]} */
  const flags = [];
  /** @type {Word[]} */
  const dirs = [];
  /** @type {string[]} */
  const unknown = [];
  let i = 0;
  while (isOption(args[i])) {
    const a = args[i]?.t ?? '';
    const next = args[i + 1];
    if (a === '-C' && next !== undefined) dirs.push(next);
    else if (a === '-c') configs.push(splitConfig(next?.t ?? ''));
    else (knownGlobal(a) ? flags : unknown).push(knownGlobal(a) ? (a.split('=')[0] ?? a) : a);
    i += VALUE_GLOBALS.has(a) ? 2 : 1;
  }
  const bare = args[i] === undefined; // `git` or `git --version`: no subcommand at all (an empty word is not that)
  return { sub: args[i]?.t ?? '', rest: args.slice(i + 1), configs, flags, dirs, unknown, bare };
}

/**
 * A long option, also in git's unique-prefix form (`--no-ver` for `--no-verify`); `min` is the shortest prefix read.
 * @param {string} opt @param {string} name @param {number} [min]
 */
function isLong(opt, name, min = 4) {
  const head = opt.split('=')[0] ?? '';
  return head.startsWith('--') && head.length >= min && name.startsWith(head);
}

/**
 * The directory a git command works in after its `-C` options; `bad` when one is outside the worktree.
 * @param {Cmd} cmd @param {Env} env @returns {{ env: Env, bad: string | null }}
 */
function gitWorkDir(cmd, env) {
  let cwd = env.cwd;
  for (const d of parseGit(cmd).dirs) {
    const t = expandTmp(d.t, env);
    if (d.dollar || d.glob || outside(t, { ...env, cwd }))
      return { env, bad: `git -C ${d.t}: the directory is outside the worktree (#18)` };
    cwd = systemPath(t, cwd);
  }
  return { env: { ...env, cwd }, bad: null };
}

/** @param {Cmd} cmd @param {Env} env @param {Out} out @returns {Env} */
function gitEnv(cmd, env, out) {
  const w = gitWorkDir(cmd, env);
  if (w.bad !== null) out.deny.push(w.bad);
  return w.env;
}

/**
 * The flag letters of a short option, up to the first that takes a value or the first character that is no letter.
 * @param {string} a @param {string} letters short flags that take a value
 */
function shortFlags(a, letters) {
  const run = /^-([a-zA-Z]+)/.exec(a)?.[1] ?? '';
  const cut = [...run].findIndex((ch) => letters.includes(ch));
  return cut < 0 ? run : run.slice(0, cut);
}

/** @param {string} key @param {string} value @param {Out} out */
function configRule(key, value, out) {
  const k = key.toLowerCase();
  if (k === 'core.hookspath') out.deny.push('core.hooksPath skips the git hooks (#2)');
  else if (k === 'core.worktree' || k === 'core.bare')
    out.deny.push(`${k} points git at another working tree: not set here (#3)`);
  else if (k === 'help.autocorrect') out.deny.push('help.autocorrect runs a mistyped command by itself (#12)');
  else if (k.startsWith('alias.') && value.startsWith('!'))
    out.deny.push('a git alias that runs a shell command is refused (#13)');
  else if (k.startsWith('remote.') || /^branch\..*\.(push)?remote$/.test(k))
    out.deny.push('remote settings move the trusted base (#6)');
  else if (k.startsWith('push.'))
    out.deny.push('push settings change what a push sends (`push.default=matching`) (#7)');
  else if (PERSIST.test(k)) out.ask.push(`git config ${key} makes git run a program: confirm (#4)`);
}

// Every spelling that git completes to main or to origin/main; a push into main has #7.
const MAIN_NAMES = ['main', 'heads/main', 'refs/heads/main'];
// refs/remotes/origin/HEAD points to origin/main, so its names count too.
const ORIGIN_MAIN_NAMES = [
  ...['origin/main', 'remotes/origin/main', 'refs/remotes/origin/main'],
  ...['origin', 'origin/head', 'remotes/origin', 'remotes/origin/head'],
  ...['refs/remotes/origin', 'refs/remotes/origin/head'],
  ...['refs/origin/main', 'refs/origin/head'],
];
// The options of `git push` whose value can be the next word.
const PUSH_VALUES = ['--repo', '--push-option', '--receive-pack', '--exec', '--recurse-submodules'];
// The one pattern that can write origin/main and passes: from `origin`, behind options that take no value.
const ORIGIN_PATTERN = /^\+?refs\/heads\/\*:refs\/remotes\/origin\/\*$/;
const PLAIN_FETCH_FLAG = /^(-[pqvtf]|--prune|--quiet|--verbose|--tags|--no-tags|--force|--unshallow|--depth=\d+)$/;

/** Whether the destination of a refspec, also a pattern, can be one of `names`. @param {string} spec @param {string[]} names */
function canName(spec, names) {
  const dest = spec.slice(spec.lastIndexOf(':') + 1).replace(/^\+/, '');
  // Adjacent stars are one: each `.*` more is another place to backtrack to.
  const source = dest.split(/\*+/).map((text) => text.replace(/[.+?^${}()|[\]\\]/g, '\\$&'));
  const pattern = new RegExp(`^${source.join('.*')}$`, 'i');
  return names.some((name) => pattern.test(name));
}

/** The words of a push that are the remote and the refspecs: no option and no value of one. @param {string[]} words */
function pushOperands(words) {
  const isValue = (/** @type {string} */ before) =>
    /^-[^-o]*o$/.test(before) || PUSH_VALUES.some((name) => !before.includes('=') && isLong(before, name));
  return words.filter((a, i) => !a.startsWith('-') && !isValue(words[i - 1] ?? ''));
}

/** Whether the destination of a refspec or ref is a branch or tag that hides origin/main. @param {string} spec */
const hides = (spec) => HIDING_NAME.test(spec.slice(spec.lastIndexOf(':') + 1).replace(/^\+/, ''));

/** The same for a refspec that names its destination. @param {string} spec */
const writesHiding = (spec) => spec.includes(':') && hides(spec);

/** Whether a `push` can write origin/main. A bare `origin` in front of the refspecs is the remote. @param {string[]} words */
function pushMovesBase(words) {
  const pos = pushOperands(words);
  const named = [...pos.filter((p) => p.toLowerCase() !== 'origin'), ...pos.slice(1)];
  return named.some((p) => canName(p, ORIGIN_MAIN_NAMES) || hides(p));
}

/** Whether a `fetch`, `pull` or `push` can write main or origin/main. @param {string} sub @param {string[]} words */
function movesBase(sub, words) {
  const pos = words.filter((a) => !a.startsWith('-'));
  if (sub === 'push') return pushMovesBase(words);
  if (sub !== 'fetch' && sub !== 'pull') return false;
  // Both give refspecs in another place.
  if (words.some((a) => isLong(a, '--refmap', 5) || isLong(a, '--stdin'))) return true;
  const first = words.findIndex((a) => !a.startsWith('-'));
  const fromOrigin = words[first] === 'origin' && words.slice(0, first).every((a) => PLAIN_FETCH_FLAG.test(a));
  // `tag X` is the refspec refs/tags/X:refs/tags/X.
  if (pos.some((p, i) => pos[i - 1] === 'tag' && (canName(p, ORIGIN_MAIN_NAMES) || hides(p)))) return true;
  return pos.some(
    (p) =>
      writesHiding(p) ||
      (p.includes(':') && !(fromOrigin && ORIGIN_PATTERN.test(p)) && canName(p, [...MAIN_NAMES, ...ORIGIN_MAIN_NAMES])),
  );
}

// A branch or tag of this name is read before origin/main itself.
const HIDING_NAME = /^(?:(?:refs\/)?(?:heads|tags)\/|refs\/)?origin\/(?:main|head)$/i;
// What `git branch` and `git tag` do with a word: the long options whose value can be the next word, those that surely
// take none, the short forms of both, and the forms with which the command names nothing new. A list option can be
// taken back by `--no-list`, and another one by a form of `UNDOES`: then the command counts as one that names.
const FILTERS = ['--contains', '--no-contains', '--merged', '--no-merged', '--points-at', '--delete'];
const UNDOES = ['--no-points-at', '--no-set-upstream-to', '--no-delete', '--no-verify'];
const BRANCH_WORDS = {
  takes: ['--sort', '--format', '--set-upstream-to'],
  takesShort: /^-[^-u]*u$/,
  flags: [
    ...['--force', '--quiet', '--track', '--verbose', '--create-reflog', '--ignore-case'],
    ...['--move', '--copy', '--color', '--column', '--abbrev'],
  ],
  flagsShort: /^-(?:[aCcDdfilMmqrtv]+|[^-]*[tu].+)$/,
  reads: /^-[^-ut]*[dDu]/,
  lists: /^-[^-ut]*l/,
  readsLong: [...FILTERS, '--set-upstream-to'],
};
const TAG_WORDS = {
  takes: ['--message', '--file', '--local-user', '--cleanup', '--sort', '--format', '--trailer'],
  takesShort: /^-[^-mFu]*[mFu]$/,
  flags: ['--annotate', '--sign', '--force', '--edit', '--create-reflog', '--ignore-case', '--color', '--column'],
  flagsShort: /^-(?:[aefis]+|[^-]*[mFu].+)$/,
  reads: /^-[^-mFu]*[dnv]/,
  lists: /^-[^-mFu]*l/,
  readsLong: [...FILTERS, '--verify', '--set-upstream-to'],
};

/** An option that surely takes no value from the next word. @param {string} a @param {typeof BRANCH_WORDS} kind */
function isFlag(a, kind) {
  if (!a.startsWith('--')) return kind.flagsShort.test(a);
  return a.includes('=') || a.startsWith('--no-') || kind.flags.some((name) => isLong(a, name));
}

/** Whether the command only reads or changes what it names. @param {string[]} options @param {typeof BRANCH_WORDS} kind */
function readsOnly(options, kind) {
  if (options.some((a) => UNDOES.some((name) => isLong(a, name, 6)))) return false;
  if (options.some((a) => kind.reads.test(a) || kind.readsLong.some((name) => isLong(a, name)))) return true;
  return lastWins(
    options,
    (a) => kind.lists.test(a) || isLong(a, '--list'),
    (a) => isLong(a, '--no-list', 6),
  );
}

/**
 * The options and the other words of `git branch` or `git tag`. A word behind an option that is not known may be its
 * value: it is `unsure`.
 * @param {string[]} words @param {typeof BRANCH_WORDS} kind
 */
function nameWords(words, kind) {
  /** @type {string[]} */
  const options = [];
  /** @type {{ word: string, unsure: boolean }[]} */
  const operands = [];
  let unsure = false;
  for (let i = 0; i < words.length; i += 1) {
    const a = words[i] ?? '';
    if (a === '--') {
      operands.push(...words.slice(i + 1).map((word) => ({ word, unsure: false })));
      break;
    }
    if (!a.startsWith('-')) operands.push({ word: a, unsure });
    else options.push(a);
    const takes = kind.takesShort.test(a) || (!a.includes('=') && kind.takes.some((name) => isLong(a, name)));
    unsure = a.startsWith('-') && !takes && !isFlag(a, kind);
    if (takes) i += 1;
  }
  return { options, operands };
}

/** The words up to and including the first that is surely no value. @param {{ word: string, unsure: boolean }[]} operands */
function candidates(operands) {
  const sure = operands.findIndex((o) => !o.unsure);
  return operands.slice(0, sure < 0 ? operands.length : sure + 1).map((o) => o.word);
}

/**
 * The value of an option that makes a branch: attached to the letter or the long name, or the next word; else null.
 * @param {{ word: string, next: string }} at @param {{ letters: string, long: [string, number][] }} flags
 */
function branchValue({ word, next }, { letters, long }) {
  if (word.startsWith('--')) {
    if (!long.some(([name, min]) => isLong(word, name, min))) return null;
    return word.includes('=') ? word.slice(word.indexOf('=') + 1) : next;
  }
  const at = shortFlags(word, letters).length + 1;
  const letter = word[at] ?? '';
  return word.startsWith('-') && letter !== '' && letters.includes(letter) ? word.slice(at + 1) || next : null;
}

/** The names `git checkout` or `git switch` gives by an option. @param {string} sub @param {string[]} words */
function optionNames(sub, words) {
  /** @type {{ letters: string, long: [string, number][] }} */
  const flags =
    sub === 'checkout'
      ? { letters: 'bB', long: [['--orphan', 4]] }
      : {
          letters: 'cC',
          long: [
            ['--orphan', 4],
            ['--create', 4],
            ['--force-create', 8],
          ],
        };
  return words.flatMap((word, i) => branchValue({ word, next: words[i + 1] ?? '' }, flags) ?? []);
}

/** With `--track` and no name of its own, the name comes from that of the remote branch. @param {string} sub @param {string[]} words */
function switchNames(sub, words) {
  const named = optionNames(sub, words);
  if (named.length > 0 || !words.some((a) => /^-[^-]*t/.test(a) || isLong(a, '--track', 3))) return named;
  return words.map((a) => a.replace(/^(?:refs\/)?(?:remotes\/)?[^/]+\//, ''));
}

/** The names `git branch` or `git tag` creates or renames to. @param {string} sub @param {string[]} words */
function createdNames(sub, words) {
  const kind = sub === 'branch' ? BRANCH_WORDS : TAG_WORDS;
  const { options, operands } = nameWords(words, kind);
  if (readsOnly(options, kind)) return [];
  const renames =
    sub === 'branch' &&
    (/[mMcC]/.test(branchLetters(options)) || options.some((a) => isLong(a, '--move') || isLong(a, '--copy', 5)));
  return renames ? operands.map((o) => o.word) : candidates(operands);
}

/** The names a git command gives to a branch or tag. @param {string} sub @param {string[]} words */
function givenNames(sub, words) {
  if (sub === 'branch' || sub === 'tag') return createdNames(sub, words);
  if (sub === 'checkout' || sub === 'switch') return switchNames(sub, words);
  if (sub === 'stash') return words[0] === 'branch' ? words.slice(1, 2) : [];
  if (sub !== 'worktree' || words[0] !== 'add') return [];
  const flags = { letters: 'bB', long: [] };
  return words.flatMap((word, i) => branchValue({ word, next: words[i + 1] ?? '' }, flags) ?? []);
}

/** @param {string[]} words @param {string} sub @param {Out} out */
function refMoves(words, sub, out) {
  const pos = words.filter((a) => !a.startsWith('-'));
  const deletesSymbolic = words.some((a) => /^-[a-zA-Z]*d/.test(a) || isLong(a, '--delete', 3));
  if (sub === 'update-ref' || (sub === 'symbolic-ref' && (pos.length > 1 || deletesSymbolic)))
    out.deny.push(`git ${sub} moves a ref (#6)`);
  if (sub === 'replace' && words.length > 0 && !words.includes('-l') && !words.includes('--list'))
    out.deny.push('git replace makes a commit point to other content, so it moves the trusted base (#6)');
  if (givenNames(sub, words).some((name) => HIDING_NAME.test(name)))
    out.deny.push('a branch or tag named origin/main hides the trusted base (#6)');
  if (sub === 'remote' && /^(add|set-url|rename|remove|rm|set-head|set-branches)$/.test(pos[0] ?? ''))
    out.deny.push('git remote changes the trusted base (#6)');
  if (movesBase(sub, words)) out.deny.push(`git ${sub} into main or origin/main moves the trusted base (#6)`);
}

/** @param {string[]} rest @param {Env} env @param {Out} out */
function pushRule(rest, env, out) {
  const flags = rest.filter((a) => a.startsWith('-'));
  const repoGiven = flags.some((f) => isLong(f, '--repo'));
  // A value of --repo or --push-option is no refspec; without --repo the first positional is the remote.
  const pos = rest.filter((a, i) => !a.startsWith('-') && !/^(--repo|--push-option|-o)$/.test(rest[i - 1] ?? ''));
  const dangerous = [
    '--force',
    '--force-with-lease',
    '--force-if-includes',
    '--delete',
    '--mirror',
    '--all',
    '--branches',
    '--prune',
  ];
  if (flags.some((f) => dangerous.some((n) => isLong(f, n, 3)) || /^-[a-zA-Z]*[fd]/.test(f))) {
    out.deny.push('force-push, delete, mirror and --all pushes are refused (#7)');
  }
  const specs = repoGiven ? pos : pos.slice(1);
  // The destination of a refspec in every spelling: `main`, `heads/main`, `refs/heads/main`, `:main` (a delete).
  const dest = (/** @type {string} */ s) =>
    (s.includes(':') ? (s.split(':').pop() ?? '') : s).replace(/^\+/, '').replace(/^(refs\/)?(heads\/)?/, '');
  if (specs.some((s) => s.startsWith('+'))) out.deny.push('a forced refspec (+) is refused (#7)');
  if (specs.some((s) => s.replace(/^\+/, '') === ':'))
    out.deny.push('the refspec : pushes every branch with the same name, main too (#7)');
  if (specs.some((s) => s.includes('*'))) out.deny.push('a wildcard refspec can reach main: name the branch (#7)');
  if (specs.some((s) => dest(s).toLowerCase() === 'main'))
    out.deny.push('push to main is refused: use a branch and a pull request (#7)');
  else if (sendsMain(rest, env)) out.deny.push('push from main is refused (#7)');
}

// The answers of git for the branch with which a push of the current branch may send main: main, none, or detached.
const MAY_BE_MAIN = ['main', '', 'HEAD'];

/**
 * A push of the current branch (no refspec, or `HEAD` or `@` among them) while that may be main.
 * @param {string[]} rest @param {Env} env
 */
function sendsMain(rest, env) {
  // The first word is the remote, also next to --repo.
  const sent = pushOperands(rest);
  const current = sent.length <= 1 || sent.some((s) => /^\+?(?:HEAD|@)$/.test(s));
  return current && MAY_BE_MAIN.includes(env.branch());
}

/** Options that skip the hooks, point git elsewhere or run a command (#2, #3, #12, #13). @param {{ sub: string, words: string[], flags: string[] }} g @param {Out} out */
function gitHookRules({ sub, words, flags }, out) {
  if (flags.includes('--config-env')) out.deny.push('git --config-env injects config (#13)');
  if (flags.includes('--exec-path')) out.deny.push('git --exec-path runs other git programs (#13)');
  if (['--git-dir', '--work-tree', '--bare'].some((flag) => flags.includes(flag)))
    out.deny.push('git --git-dir, --work-tree or --bare points git at another repository (#3)');
  if (words.some((a) => isLong(a, '--no-verify', 6))) out.deny.push('--no-verify skips the git hooks (#2)');
  if (sub === 'rebase' && words.some((a) => isLong(a, '--exec', 4) || /^-[a-zA-Z]*x/.test(a)))
    out.deny.push('git rebase --exec runs a command (#12)');
  if (sub === 'commit' && words.some((a) => shortFlags(a, 'mFCcutS').includes('n')))
    out.deny.push('git commit -n skips the git hooks (#2)');
}

// The git subcommands the guard knows (round 4, B3); any other asks. Read-ish ones, the everyday writers, and the
// transport ones whose arguments are read by the rules above.
const GIT_ALLOWED = new Set([
  ...GIT_READISH,
  ...['rev-list', 'describe', 'shortlog', 'ls-remote', 'name-rev', 'merge-base', 'diff-tree', 'diff-index'],
  ...['for-each-ref', 'tag', 'symbolic-ref', 'version', 'help', 'switch', 'checkout', 'stash', 'reset', 'restore'],
  ...['rm', 'mv', 'rebase', 'clean'],
]);

// git takes a long option by each start of its name. From the first letter on, it is read for the subcommands that have
// the option: those that reach another repository, and those that show a diff.
const TRANSPORT = new Set(['ls-remote', 'fetch', 'push', 'clone', 'archive', 'fetch-pack', 'send-pack']);
const DIFFS = new Set(['diff', 'log', 'show', 'grep', 'blame', 'format-patch', 'diff-tree', 'diff-index']);

/** Options and subcommands that start a program (a shell, a pager, a transport command) in any role. @param {{ sub: string, words: string[] }} g @param {Out} out */
function gitRunsProgram({ sub, words }, out) {
  const any = (/** @type {RegExp} */ re) => words.some((a) => re.test(a));
  const why = [];
  if (sub === 'bisect' && words.includes('run')) why.push('git bisect run runs a command');
  if (sub === 'submodule' && words.includes('foreach')) why.push('git submodule foreach runs a command');
  if (sub === 'filter-branch') why.push('git filter-branch runs commands');
  if (sub === 'difftool' && (any(/^-[a-zA-Z]*x/) || words.some((a) => isLong(a, '--extcmd', 3))))
    why.push('git difftool -x runs a command');
  if (sub === 'clone' && any(/^-[a-zA-Z]*u/)) why.push('git clone -u runs a command');
  const min = TRANSPORT.has(sub) ? 3 : 4;
  if (words.some((a) => ['--upload-pack', '--receive-pack', '--exec'].some((n) => isLong(a, n, min))))
    why.push('--upload-pack, --receive-pack and --exec run a command');
  if (words.some((a) => isGitExecLong(a, sub) || (sub === 'grep' && /^-[a-zA-Z]*O/.test(a))))
    why.push('a git option that writes a file or starts a pager or converter');
  for (const w of why) out.deny.push(`${w} (#12)`);
}

/** `git clean -x` and `-X` remove ignored files too: an extra question, also in a dry run. @param {string[]} words @param {Out} out */
function cleanRule(words, out) {
  if (words.some((a) => /^-[a-zA-Z]*[xX]/.test(a)))
    out.ask.push('git clean -x or -X also removes ignored files: confirm');
}

/**
 * The options before `--` or `--end-of-options` in order, short bundles split into `-x` and values left out. `letters` and `long` name the
 * options that take a value, attached or as the next word; `long` holds each name with its shortest prefix.
 * @param {string[]} words @param {string} letters @param {[string, number][]} [long]
 */
function gitOptions(words, letters, long = []) {
  /** @type {string[]} */
  const options = [];
  for (let i = 0; i < words.length && !['--', '--end-of-options'].includes(words[i] ?? ''); i += 1) {
    const a = words[i] ?? '';
    if (a.startsWith('--')) {
      options.push(a);
      if (!a.includes('=') && long.some(([name, min]) => isLong(a, name, min))) i += 1;
    } else if (a.startsWith('-')) {
      const run = shortFlags(a, letters);
      options.push(...[...run].map((ch) => `-${ch}`));
      if (a.length === run.length + 2 && letters.includes(a.at(-1) ?? '')) i += 1;
    }
  }
  return options;
}

/** Whether the last of an option and its negation is the option. @param {string[]} options @param {(o: string) => boolean} on @param {(o: string) => boolean} off */
function lastWins(options, on, off) {
  return options.reduce((state, o) => (on(o) ? true : off(o) ? false : state), false);
}

/** @param {string[]} options */
function isDryRun(options) {
  return lastWins(
    options,
    (o) => o === '-n' || isLong(o, '--dry-run', 3),
    (o) => isLong(o, '--no-dry-run', 6),
  );
}

/** @param {string[]} words @returns {string | null} */
function cleanLoss(words) {
  const options = gitOptions(words, 'e', [['--exclude', 3]]);
  return isDryRun(options) ? null : 'git clean deletes files that were never committed';
}

/** @param {string[]} words @returns {string | null} */
function resetLoss(words) {
  const discards = gitOptions(words, '').some((o) => isLong(o, '--hard', 3) || isLong(o, '--merge', 4));
  return discards ? 'git reset --hard and --merge discard uncommitted changes' : null;
}

/** `git stash` without an action, or with options only, is a push. @param {string[]} words @returns {string | null} */
function stashLoss(words) {
  const first = words[0] ?? '-';
  if (first === 'drop' || first === 'clear') return 'git stash drop and clear delete stashed work';
  if (!(first.startsWith('-') || first === 'push' || first === 'save')) return null;
  const takes = gitOptions(words, 'm', [['--message', 3]]).some(
    (o) => o === '-u' || o === '-a' || isLong(o, '--include-untracked', 3) || isLong(o, '--all', 3),
  );
  return takes ? 'git stash with -u or -a takes files that were never committed out of the worktree' : null;
}

/** `git checkout` and `git switch` with force. @param {string[]} words @param {string} sub @returns {string | null} */
function switchLoss(words, sub) {
  const forced =
    sub === 'checkout'
      ? gitOptions(words, 'bB').some((o) => o === '-f' || isLong(o, '--force', 3))
      : gitOptions(words, 'cC').some((o) => o === '-f' || isLong(o, '--force', 7) || isLong(o, '--discard-changes', 4));
  return forced ? `git ${sub} with force discards uncommitted changes` : null;
}

/** @param {string[]} words @returns {string | null} */
function rmLoss(words) {
  const options = gitOptions(words, '');
  const cached = lastWins(
    options,
    (o) => isLong(o, '--cached', 3),
    (o) => isLong(o, '--no-cached', 6),
  );
  const forced = options.some((o) => o === '-f' || isLong(o, '--force', 3));
  return forced && !cached && !isDryRun(options) ? 'git rm -f deletes files with their uncommitted changes' : null;
}

/** @type {Map<string, (words: string[], sub: string) => string | null>} */
const LOSSES = new Map([
  ['clean', cleanLoss],
  ['reset', resetLoss],
  ['stash', stashLoss],
  ['checkout', switchLoss],
  ['switch', switchLoss],
  ['rm', rmLoss],
]);

/** Work that was never committed cannot be brought back, so throwing it away asks (#32). @param {string} sub @param {string[]} words @param {Out} out */
function uncommittedRule(sub, words, out) {
  const loss = LOSSES.get(sub)?.(words, sub) ?? null;
  if (loss !== null) out.ask.push(`${loss}: commit the work or name it to the user first, then confirm (#32)`);
}

/** Pathspec magic (`:/db/...`, `:(top)...`), `--pathspec-from-file` and a `\]` in double quotes hide the paths from the checks. @param {{ sub: string, words: string[], escaped: boolean }} g @param {Out} out */
function gitPathspecRules({ sub, words, escaped }, out) {
  if (!GIT_PATH_WRITERS.has(sub)) return;
  if (escaped) out.deny.push(`git ${sub}: ${QUOTED_IN_BRACKET} (#12)`);
  if ((sub === 'checkout' || sub === 'restore') && wholeTree(words))
    out.ask.push(`git ${sub} on the whole tree discards every local change: confirm`);
  if (words.some((a) => a.startsWith(':') || isLong(a, '--pathspec-from-file', 6)))
    out.deny.push(`git ${sub} with pathspec magic (:...) or --pathspec-from-file hides the paths (#12)`);
}

/** @param {Cmd} cmd @param {Env} env @param {Out} out */
function checkGit(cmd, env, out) {
  const { sub, rest, configs, flags, unknown, bare } = parseGit(cmd);
  const words = rest.map((w) => w.t);
  const pos = words.filter((a) => !a.startsWith('-'));
  for (const c of configs) configRule(c.key, c.value, out);
  gitHookRules({ sub, words, flags }, out);
  gitRunsProgram({ sub, words }, out);
  gitPathspecRules({ sub, words, escaped: rest.some((w) => w.gitEscape === true) }, out);
  if (sub === 'clean') cleanRule(words, out);
  uncommittedRule(sub, words, out);
  if (sub !== '' && !GIT_ALLOWED.has(sub)) out.ask.push(`git ${sub} is not a subcommand the guard knows: confirm`);
  if (unknown.length > 0)
    out.deny.push(`git option ${unknown.join(' ')} before the subcommand is not known to the guard (#12)`);
  if (sub === '' && !bare) out.deny.push('git with an empty subcommand is refused (#12)');
  if (sub.startsWith('credential')) out.deny.push('git credential releases tokens (#1)');
  if (sub === 'push') pushRule(words, env, out);
  if (sub === 'config') configSub(rest, out);
  mainBranchRules({ sub, words, pos }, out);
  refMoves(words, sub, out);
}

/** The branch name attached to `-B`, `-C` or `--force-create=`, or ''. @param {string} a */
function attachedReset(a) {
  if (isLong(a, '--force-create', 4)) return a.includes('=') ? a.slice(a.indexOf('=') + 1) : '';
  const at = shortFlags(a, 'bBcC').length + 1;
  return a.startsWith('-') && /^[BC]$/.test(a[at] ?? '') ? a.slice(at + 1) : '';
}

/** An option that resets the branch it names. @param {string} a */
const isBranchReset = (a) => /^-[a-zA-Z]*[BC]$/.test(a) || isLong(a, '--force-create', 4);

// main, and the names that stand for it in a command that resets, deletes or renames; capitals do not count.
const MAIN_BRANCH = /^(?:origin\/|refs\/heads\/)?main$/i;

/** `git checkout -B main` and `git switch -C main` reset the branch. @param {string[]} words @param {string[]} pos */
function resetsMain(words, pos) {
  const next = words.filter((_, i) => isBranchReset(words[i - 1] ?? '') && !words[i - 1]?.includes('='));
  const first = words.some(isBranchReset) ? pos.slice(0, 1) : [];
  const names = [...first, ...next, ...words.map(attachedReset)];
  return names.some((n) => MAIN_BRANCH.test(n));
}

/** `git worktree add -B main` resets the branch; `--force` is an option of its own there. @param {string[]} words */
function addResetsMain(words) {
  if (words[0] !== 'add') return false;
  return words.some((word, i) => {
    const value = branchValue({ word, next: words[i + 1] ?? '' }, { letters: 'bB', long: [] });
    return value !== null && word[shortFlags(word, 'bB').length + 1] === 'B' && MAIN_BRANCH.test(value);
  });
}

/** The letters of the short options of `git branch`, without the value of `-u`. @param {string[]} words */
function branchLetters(words) {
  return words
    .filter((a) => /^-[^-]/.test(a))
    .map((a) => a.slice(1).split('u')[0])
    .join('');
}

/** `git branch` with a flag that deletes, moves or resets a branch named main. @param {string[]} words @param {string[]} pos */
function branchTouchesMain(words, pos) {
  const letters = branchLetters(words);
  // A letter anywhere in a cluster; a cluster that ends in it counts too, also behind `u`.
  const has = (/** @type {string} */ flags, /** @type {string[]} */ ...long) =>
    [...flags].some((flag) => letters.includes(flag)) ||
    words.some((a) => new RegExp(`^-[a-zA-Z]*[${flags}]$`).test(a) || long.some((name) => isLong(a, name, 3)));
  // With -r a delete removes the remote refs themselves, origin/HEAD too, which points at main.
  const remote = letters.includes('r') || words.some((a) => isLong(a, '--remotes', 5));
  if (remote && has('dD', '--delete') && words.some((a) => HIDING_NAME.test(a))) return true;
  // The value of an option can stand in front of the name (`--sort x -f main`), so those words are skipped too.
  const { operands } = nameWords(words, BRANCH_WORDS);
  const names = has('dD', '--delete')
    ? pos
    : has('mMcC', '--move', '--copy')
      ? [...pos.slice(0, 2), ...operands.slice(0, 2).map((o) => o.word)]
      : has('f', '--force')
        ? [...pos.slice(0, 1), ...candidates(operands)]
        : [];
  return names.some((n) => MAIN_BRANCH.test(n));
}

/** The commands that change or reset the branch main itself (#6). @param {{ sub: string, words: string[], pos: string[] }} g @param {Out} out */
function mainBranchRules({ sub, words, pos }, out) {
  if (sub === 'branch' && branchTouchesMain(words, pos))
    out.deny.push('changing or deleting main moves the trusted base (#6)');
  const resets =
    sub === 'worktree' ? addResetsMain(words) : ['checkout', 'switch'].includes(sub) && resetsMain(words, pos);
  if (resets) out.deny.push(`git ${sub} -B or -C on main resets the trusted base (#6)`);
}

/** The positional words of `git config`, its subcommand form (`set`, `get`, ...) and whether it only reads. @param {string[]} words */
function configShape(words) {
  const valueOf = (/** @type {string} */ prev) =>
    CONFIG_VALUE_FLAGS.has(prev) || (!prev.includes('=') && isLong(prev, '--file', 5));
  const pos = words.filter((a, i) => !a.startsWith('-') && !valueOf(words[i - 1] ?? ''));
  const form = ['set', 'unset', 'get', 'list', 'edit', 'rename-section', 'remove-section'].includes(pos[0] ?? '')
    ? (pos[0] ?? '')
    : '';
  const readFlag = words.some((a) =>
    /^(--get(-all|-regexp|-urlmatch|-color(bool)?)?|-l|--list|--name-only|--show-origin|--show-scope)$/.test(a),
  );
  return { pos, form, reading: form === 'get' || form === 'list' || (form === '' && readFlag) };
}

/** The file a writing `git config --file X` (or `-f X`) changes: a write target like any other. @param {Word[]} rest @returns {Word[]} */
export function configFileTargets(rest) {
  const words = rest.map((w) => w.t);
  if (configShape(words).reading) return [];
  return rest.flatMap((w, i) => {
    const long = isLong(w.t, '--file', 5);
    if (long && w.t.includes('=')) return [{ ...w, t: w.t.slice(w.t.indexOf('=') + 1) }];
    const next = rest[i + 1];
    if ((long || w.t === '-f') && next !== undefined) return [next];
    return /^-f.+/.test(w.t) ? [{ ...w, t: w.t.slice(2) }] : [];
  });
}

/** @param {Word[]} rest @param {Out} out */
function configSub(rest, out) {
  const words = rest.map((w) => w.t);
  if (words.some((a) => a === '-e' || isLong(a, '--edit', 4)))
    return void out.deny.push('git config --edit writes .git/config (#5)');
  const { pos, form, reading } = configShape(words);
  if (form === 'edit') return void out.deny.push('git config edit writes .git/config (#5)');
  if (reading) return;
  const args = form === '' ? pos : pos.slice(1);
  if (form === 'rename-section' || form === 'remove-section') {
    for (const section of args.slice(0, 2)) configRule(`${section}.x`, '', out);
  } else if (args[0] !== undefined) configRule(args[0], args[1] ?? '', out);
}

// ---------------------------------------------------------------------------------------------------------------
// 5. gh rules (#8, #9, #10, #11) and the raw-text safety net.

const GH_GROUPS = new Set([
  'pr',
  'issue',
  'run',
  'repo',
  'release',
  'search',
  'workflow',
  'api',
  'auth',
  'browse',
  'status',
]);
// `--label`, `-l`, and the short forms with the value attached or bundled (`-lbug`, `-dl bug`).
const LABEL_FLAG = /^(--add-label|--remove-label|--label)(=|$)|^-[a-zA-Z]*l/;
// `gh api`: the short options with their long name, and the long names that take a value.
const API_SHORT = new Map(
  Object.entries({
    X: 'method',
    H: 'header',
    f: 'raw-field',
    F: 'field',
    q: 'jq',
    t: 'template',
    p: 'preview',
    i: 'include',
  }),
);
const API_VALUES = new Set([
  'method',
  'header',
  'raw-field',
  'field',
  'input',
  'jq',
  'template',
  'preview',
  'hostname',
  'cache',
]);
const NAMED_FIELDS = new Set(['field', 'raw-field']);
const BODY_FIELDS = new Set([...NAMED_FIELDS, 'input']);
// gh fills in the branch after the check, in the endpoint and in the value of `-F`.
const FILLED_BRANCH = /\{branch\}|:branch\b/;
// In the typed endpoint: a `$`, `\` or backtick anywhere; in the path a `..` segment or a closing `.`.
const UNREADABLE = /[$\\`]/;
const UNREADABLE_SEGMENT = /(?:^|\/)\.\.(?:\/|$)|(?:^|\/)\.\/*$/;
// The issue or pull request itself: a number anywhere, or any text behind the repository.
const ONE_ISSUE =
  /(?:^|\/)(?:issues|pulls)\/\d+$|^(?:repos\/[^/]+\/[^/]+|repositories\/[^/]+)\/(?:issues|pulls)\/[^/]+$/;
/** @type {[RegExp, string][]} */
const API_WRITES = [
  [/\/pulls\/[^/]+\/merge\b|\/merges\b|\/merge-upstream\b/, 'merge through the API (#8)'],
  [
    /\/git\/(refs|commits|trees|tags)\b|\/branches\/|\/contents\//,
    'writes to refs, branches or contents through the API (#7)',
  ],
  [
    /\/pulls\/[^/]+\/(reviews|comments)|\/requested_reviewers\b|\/pulls\/comments\/[^/]+$|\/statuses\/|\/check-(runs|suites)|\/dismissals/,
    'reviews, review comments and statuses are not set by the agent (#9)',
  ],
  [/\/labels\b/, 'labels are not set by the agent (#10)'],
  [
    /\/pulls\/(comments\/\d+|[^/]+\/comments\/\d+)\/replies\b/,
    'replies to review comments are not set by the agent (#9)',
  ],
  [
    /\/(rulesets|protection|hooks|keys|collaborators|environments)\b|\/(actions|dependabot)\/secrets/,
    'repository settings through the API',
  ],
  [
    /^\/?(?:repos\/[^/]+\/[^/]+|repositories\/[^/]+)\/?$|\/(topics|pages|autolinks|transfer)\b|\/actions\/(permissions|workflows\/[^/]+\/(enable|disable))/,
    'repository settings through the API',
  ],
];

/** The options of one word of `gh api`; `value` null when the next word is it. @param {string} a */
function apiOptionWord(a) {
  if (a.startsWith('--')) {
    const [name = '', ...rest] = a.slice(2).split('=');
    return [{ name, value: rest.length > 0 ? rest.join('=') : null }];
  }
  /** @type {{ name: string, value: string | null }[]} */
  const found = [];
  for (let i = 1; i < a.length; i += 1) {
    const name = API_SHORT.get(a.charAt(i)) ?? a.charAt(i);
    const rest = a.slice(i + 1);
    // As gh, one `=` before an attached value drops out.
    const value = rest.replace(/^=(?=.)/s, '');
    if (API_VALUES.has(name)) return [...found, { name, value: rest === '' ? null : value }];
    found.push({ name, value: '' });
    // `-i=t`: the text behind the `=` belongs to this option, so the word ends here.
    if (value !== rest) break;
  }
  return found;
}

/** The words after `gh api`, read once: the options with their values and the endpoint. @param {Word[]} words */
function apiRead(words) {
  /** @type {{ name: string, value: string }[]} */
  const options = [];
  /** @type {Word | undefined} */
  let endpoint;
  for (let i = 0; i < words.length; i += 1) {
    const a = words[i]?.t ?? '';
    // Behind `--` nothing is an option any more, whatever it starts with.
    if (a === '--') return { options, endpoint: endpoint ?? words[i + 1] };
    if (!/^-./s.test(a)) {
      endpoint ??= words[i];
      continue;
    }
    for (const { name, value } of apiOptionWord(a)) {
      const takes = value === null && API_VALUES.has(name);
      if (takes) i += 1;
      options.push({ name, value: takes ? (words[i]?.t ?? '') : (value ?? '') });
    }
  }
  return { options, endpoint };
}

/** Whether a field name (up to the first `=`) is a plain word, with `[…]` parts at most, and not `reserved`. @param {string} value @param {string} reserved */
function plainName(value, reserved) {
  const [, first] = /^(\w+)(?:\[[\w-]*\])*$/.exec(value.split('=')[0] ?? '') ?? [];
  return first !== undefined && first.toLowerCase() !== reserved;
}

/** GraphQL: queries only, written in the command itself. @param {string[]} a @param {{ name: string, value: string }[]} options @param {Out} out */
function ghGraphql(a, options, out) {
  const queries = a.filter((x) => /^query=/.test(x)).map((x) => x.slice(6));
  if (a.some((x) => /^--input(=|$)/.test(x) || x.startsWith('@') || /=@/.test(x)))
    out.deny.push('gh api graphql reads its query from a file: write it in the command (#8)');
  if (a.some((x) => /\bmutation\b/i.test(x)))
    out.deny.push('gh api graphql mutations are refused (merge, review, label, ref changes: #8, #9, #10)');
  if (a.some((x) => x.includes('$')) && !queries.some((q) => /^\s*query\b/.test(q)))
    out.deny.push('gh api graphql with a non-literal query is refused (#8)');
  if (options.some((o) => o.name === 'field' && !plainName(o.value, 'query') && FILLED_BRANCH.test(o.value)))
    out.deny.push('gh api graphql with a branch name in the query is refused (#8)');
}

/** Every `%XX` decoded until nothing changes, except `%3F` and `%23`: those are characters in a name. @param {string} text @returns {string} */
function decodeEscapes(text) {
  const next = text.replace(/%(?!3f|23)([0-9a-f]{2})/gi, (_, hex) =>
    String.fromCharCode(Number.parseInt(String(hex), 16)),
  );
  return next === text ? text : decodeEscapes(next);
}

/** The path of an endpoint without scheme, host, escapes, dot segments, extra slashes and query, in lower case. @param {string} raw */
function apiEndpoint(raw) {
  const [path = ''] = raw.split(/[?#]/, 1);
  const decoded = decodeEscapes(path.replace(/^https?:\/\/[^/]*/i, ''));
  return posix
    .normalize(`/${decoded}`)
    .replace(/^\/|\/$/g, '')
    .replace(/^api\/(?:v3\/)?/i, '')
    .toLowerCase();
}

/** A write to an endpoint that the guard cannot know. @param {Word} word */
function nonLiteral(word) {
  const [path = ''] = word.t.split(/[?#]/, 1);
  return (
    word.dollar ||
    word.glob ||
    UNREADABLE.test(word.t) ||
    FILLED_BRANCH.test(word.t) ||
    UNREADABLE_SEGMENT.test(decodeEscapes(path))
  );
}

/** A write to one issue or pull request that can set labels. @param {string} raw @param {{ name: string, value: string }[]} options */
function setsLabels(raw, options) {
  if (!ONE_ISSUE.test(apiEndpoint(raw))) return false;
  return (
    /^[^#]*\?/.test(raw) ||
    options.some((o) => o.name === 'input' || (NAMED_FIELDS.has(o.name) && !plainName(o.value, 'labels')))
  );
}

/** @param {Word[]} words the words after `gh`, `api` first @param {Out} out */
function ghApi(words, out) {
  const { options, endpoint: word } = apiRead(words.slice(1));
  const endpoint = apiEndpoint(word?.t ?? '');
  const method = options.findLast((o) => o.name === 'method')?.value;
  if (endpoint === 'graphql')
    return ghGraphql(
      words.map((w) => w.t),
      options,
      out,
    );
  if (!(method === undefined ? options.some((o) => BODY_FIELDS.has(o.name)) : method.toUpperCase() !== 'GET')) return;
  if (word !== undefined && nonLiteral(word))
    return void out.deny.push('gh api: a write to a non-literal endpoint is refused (#7, #8)');
  for (const [re, why] of API_WRITES) if (re.test(endpoint)) out.deny.push(`gh api: ${why}`);
  if (setsLabels(word?.t ?? '', options))
    out.deny.push('gh api: a write to an issue or pull request with --input or a labels field can set labels (#10)');
}

const GH_ADMIN =
  /^(repo:(edit|delete|rename|archive|unarchive|deploy-key)|workflow:(disable|enable)|release:(delete|delete-asset))$/;

// gh flags without a value; with every other flag without `=` cobra takes the next word as its value.
const GH_BOOL_FLAGS = new Set(['--help', '-h', '--version']);

/** The command words as cobra finds them; a small copy of `ghCommandWords` in the role gate. @param {string[]} args */
function ghCommandWords(args) {
  /** @type {string[]} */
  const words = [];
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i] ?? '';
    if (arg === '--') break;
    if (arg === '' || arg === '-') continue;
    if (!arg.startsWith('-')) words.push(arg);
    else if (!arg.includes('=') && !GH_BOOL_FLAGS.has(arg) && !/^-[^-]./.test(arg)) i += 1;
  }
  return words;
}

/** Both readings of group and action count: the plain words and those cobra finds. @param {string[]} a @param {string} typed @param {Out} out */
function ghAdminRule(a, typed, out) {
  const found = [typed, ghCommandWords(a).slice(0, 2).join(':')].find((x) => GH_ADMIN.test(x));
  if (found !== undefined) out.deny.push(`gh ${found.replace(':', ' ')} changes the repository itself`);
}

/** Merge, review and label rules of the pr and issue groups (#8, #9, #10). @param {{ group: string, action: string, a: string[] }} g @param {Out} out */
function ghPrRules({ group, action, a }, out) {
  if (group === 'pr' && action === 'merge')
    out.deny.push('merging with gh is refused: the merge goes through the merge script (#8)');
  if (group === 'pr' && action === 'review') out.deny.push('the agent does not approve or review (#9)');
  if (
    (group === 'pr' || group === 'issue') &&
    ['edit', 'create', 'new'].includes(action) &&
    a.some((x) => LABEL_FLAG.test(x))
  )
    out.deny.push('labels are not set by the agent (#10)');
}

/** `repo clone` passes only <owner/repo> and a directory; `repo sync --force` asks. @param {{ group: string, action: string, a: string[], plain: string[] }} g @param {Out} out */
function ghRepoRules({ group, action, a, plain }, out) {
  if (group !== 'repo') return;
  if (action === 'clone' && (a.some((x) => x.startsWith('-')) || plain.length > 4))
    out.ask.push('gh repo clone passes only <owner/repo> and a directory: confirm any option or text after --');
  if (action === 'sync' && a.includes('--force'))
    out.ask.push('gh repo sync --force overwrites the branch it syncs: confirm');
}

/** @param {Word[]} words words after `gh` @param {Out} out */
export function ghRules(words, out) {
  const a = words.map((w) => w.t);
  const plainWords = words.filter((x, i) => !x.t.startsWith('-') && !['-R', '--repo'].includes(a[i - 1] ?? ''));
  const plain = plainWords.map((w) => w.t);
  const group = plain[0] ?? '';
  const action = plain[1] ?? '';
  if (!GH_GROUPS.has(group))
    return void out.deny.push(`gh ${group}: only the groups ${[...GH_GROUPS].join(', ')} are allowed (#11)`);
  if (plainWords.slice(0, 2).some((w) => w.dollar || w.glob)) out.deny.push('gh group or action is not literal (#11)');
  ghAdminRule(a, `${group}:${action}`, out);
  if (a.some((x) => x === '--auto' || x === '--admin')) out.deny.push('auto-merge is refused (#8)');
  ghPrRules({ group, action, a }, out);
  ghRepoRules({ group, action, a, plain }, out);
  if (group === 'auth' && !(action === 'status' && !a.some((x) => /^(-t|--show-token)$/.test(x))))
    out.deny.push('gh auth releases or changes tokens (#1)');
  if (group !== 'api' && ghCommandWords(a)[0] !== 'api') return;
  // gh passes an option in front of `api` on to it, so the reader below would miss a method given there.
  if (a[0] !== 'api') out.deny.push('gh api: an option in front of api is refused, write it behind api (#8)');
  ghApi(words.slice(a.indexOf('api')), out);
}

/** The word `gh` next to `merge` anywhere in the text, whatever the quoting (#8). @param {string} command @param {Out} out */
function ghRawNet(command, out) {
  if (/(^|[^\w./-])gh(\.exe)?([^\w-]|$)/i.test(command) && /merge/i.test(command)) {
    out.deny.push('the word merge next to gh is refused: merging goes through the merge script (#8)');
  }
}

// ---------------------------------------------------------------------------------------------------------------
// 6. Per-command checks.

const READERS = new Set([
  'echo',
  'printf',
  'cat',
  'head',
  'tail',
  'wc',
  'ls',
  'grep',
  'rg',
  'git',
  'diff',
  'find',
  'test',
]);

// Environment variables (round 4, B5): an allow-list. A name on it is fine, a name on the refusal list changes what git,
// the shell, a path or a loaded library means and is refused in every form (`NAME=`, `NAME+=`, `export`), any other asks.
const ENV_OK = /^(NODE_ENV|FORCE_COLOR|NO_COLOR|DEBUG|TZ|LANG|LC_[A-Z_]+)$/;
const ENV_REFUSED =
  /^(TMPDIR|HOME|XDG_.*|CDPATH|GIT_.*|LEFTHOOK.*|PATH|IFS|GH_.*|LD_.*|DYLD_.*|npm_config_.*|PNPM_.*|BASH_FUNC_.*|BASH_ENV|ENV|PS4|PROMPT_COMMAND|SHELLOPTS|BASHOPTS|NODE_OPTIONS)$/i;
const SETTERS = ['export', 'declare', 'typeset', 'readonly', 'local'];

/** @param {string} name @param {string} value @param {Out} out */
function envRule(name, value, out) {
  if (name.startsWith('LEFTHOOK')) out.deny.push('LEFTHOOK skips the git hooks (#2)');
  else if (name === 'GIT_PAGER' && value === 'cat')
    return; // only turns the pager off
  else if (GIT_ENV.test(name)) out.deny.push(`${name} changes the git config or directory (#3)`);
  else if (name === 'CI') out.deny.push('CI is not set locally (#14)');
  else if (name === 'CDPATH') out.deny.push('CDPATH changes where cd goes: the directory is no longer known (#18)');
  else if (ENV_REFUSED.test(name))
    out.deny.push(`${name} changes what git, the shell, a path or a library means: not set here (#3)`);
  else if (name === 'PAGER' && value === 'cat') return;
  else if (!(ENV_OK.test(name) && !/[$`]/.test(value)))
    out.ask.push(`setting ${name} is not on the guard's list: confirm`);
}

/** @param {Cmd} cmd @param {Out} out */
function checkEnv(cmd, out) {
  const set = [...cmd.assigns];
  if (SETTERS.includes(cmd.program)) {
    for (const w of cmd.args) {
      const eq = w.t.indexOf('=');
      const name = (eq < 0 ? w.t : w.t.slice(0, eq)).replace(/\+$/, '');
      if (/[$*?[{]/.test(name)) out.ask.push(`${cmd.program}: the name in "${w.t}" is not literal: confirm`);
      if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) set.push({ name, value: eq < 0 ? '' : w.t.slice(eq + 1) });
    }
  }
  for (const { name, value } of set) envRule(name, value, out);
}

const TOKEN_NAME = /\$\{?[A-Za-z0-9_]*(TOKEN|SECRET|KEY|PASSWORD)/i;

/** Commands and words that print the environment or a token: `env`, `export`, `declare -p`, a process environ file, `$GITHUB_TOKEN`. @param {Cmd} cmd @param {Out} out */
function checkLeaks(cmd, out) {
  const words = [...cmd.args, ...cmd.outs, ...cmd.ins];
  const lists = SETTERS.includes(cmd.program) && cmd.args.every((w) => w.t.startsWith('-'));
  if ((cmd.program === '' && cmd.wrappers.includes('env')) || lists)
    out.ask.push(`${cmd.program || 'env'} without a command lists the environment, which may hold tokens: confirm`);
  if (words.some((w) => /\/proc\/[^/]*\/environ/.test(w.t)))
    out.ask.push('/proc/<pid>/environ holds the environment of a process: confirm');
  if (words.some((w) => w.dollar && TOKEN_NAME.test(w.t)))
    out.ask.push('a variable whose name looks like a token or secret is read: confirm');
}

/** @param {Cmd} cmd @param {Out} out */
function checkSecrets(cmd, out) {
  const words = [...cmd.args, ...cmd.outs, ...cmd.ins];
  // Exact names first, and patterns up to the first hit only: a pattern can be slow to try.
  const exact = words.some((w) => secretInWord({ ...w, glob: false }));
  const pattern = exact ? undefined : words.find(secretInWord);
  if (exact || pattern !== undefined)
    out.deny.push(`secrets and .env files are not read or written (#1)${wayOut(pattern ? [pattern.t] : [])}`);
  if (cmd.program.startsWith('git-credential')) out.deny.push('git credential releases tokens (#1)');
}

/**
 * The directory given to cp-like programs: `-t X`, `-tX`, `-vtX`, `--target-directory X` and `--target-directory=X`, the
 * long name by every start of it. A short bundle is read up to the first letter that takes a value.
 * @param {Word[]} args @param {string} [program] @returns {Word | undefined}
 */
export function targetDirOption(args, program = '') {
  // The `-t` of `rsync` keeps the times: its last word is the target.
  if (program === 'rsync') return undefined;
  const takes = `${program === 'install' ? 'Sgmo' : 'S'}t`;
  for (const [i, w] of args.entries()) {
    if (w.t === '--') break;
    const at = shortFlags(w.t, takes).length + 1;
    if (isLong(w.t, '--target-directory', 3))
      return w.t.includes('=') ? { ...w, t: w.t.slice(w.t.indexOf('=') + 1) } : args[i + 1];
    if (!/^-[^-]/.test(w.t) || w.t[at] !== 't') continue;
    return w.t.length > at + 1 ? { ...w, t: w.t.slice(at + 1) } : args[i + 1];
  }
  return undefined;
}

// sed scripts (round 4): the `e` command and the `e` flag of `s` run a shell command, `w` and `W` write a file. The script
// is read command by command; a form the reader does not know sets `unsure` and the command asks.

/** The index after the closing `d` that follows `i` (a backslash escapes), or -1. @param {string} s @param {number} i @param {string} d */
function sedDelimited(s, i, d) {
  for (let j = i; j < s.length; j += 1) {
    if (s[j] === '\\') j += 1;
    else if (s[j] === d) return j + 1;
  }
  return -1;
}

/** The position of the next newline at or after `i`, or the end. @param {string} s @param {number} i */
function lineEnd(s, i) {
  const e = s.indexOf('\n', i);
  return e < 0 ? s.length : e;
}

/** The address in front of a command: numbers, `$`, `~`, `+`, `,`, `!`, blanks, `/re/` and `\cREc` with their flags. @param {string} s @param {number} start */
function sedAddress(s, start) {
  let i = start;
  for (;;) {
    const c = s[i] ?? '';
    if (c !== '' && /[0-9$~+,!\s]/.test(c)) i += 1;
    else if (c === '/' || (c === '\\' && i + 1 < s.length)) {
      const end = sedDelimited(s, c === '/' ? i + 1 : i + 2, c === '/' ? '/' : (s[i + 1] ?? '/'));
      if (end < 0) return s.length;
      i = end;
      while (s[i] === 'I' || s[i] === 'M') i += 1;
    } else return i;
  }
}

/** The index after the two parts of `s/a/b/` or `y/a/b/` that start at the delimiter `i`, or -1. @param {string} s @param {number} i */
function sedTwoParts(s, i) {
  const d = s[i] ?? '';
  if (d === '' || d === '\\' || d === '\n') return -1;
  const mid = sedDelimited(s, i + 1, d);
  return mid < 0 ? -1 : sedDelimited(s, mid, d);
}

/** @typedef {{ exec: boolean, writes: string[], unsure: boolean }} SedFacts */

/** The file name of `w`, `W` or the `w` flag runs to the end of the line. @param {string} s @param {number} i @param {SedFacts} f */
function sedFile(s, i, f) {
  const end = lineEnd(s, i);
  const name = s.slice(i, end).trim();
  if (name === '') f.unsure = true;
  else f.writes.push(name);
  return end;
}

/** `s/a/b/flags`: an `e` flag runs a command, a `w` flag names a file. @param {string} s @param {number} i @param {SedFacts} f */
function sedSubst(s, i, f) {
  let j = sedTwoParts(s, i);
  if (j < 0) {
    f.unsure = true;
    return s.length;
  }
  while (/[a-zA-Z0-9]/.test(s[j] ?? '')) {
    if (s[j] === 'w') return sedFile(s, j + 1, f);
    if (s[j] === 'e') f.exec = true;
    j += 1;
  }
  return j;
}

/** A command without a script of its own to read (`p`, `d`, `a text`, `b label`, `q5`); -1 when the reader does not know it. @param {string} s @param {string} c @param {number} next */
function sedPlain(s, c, next) {
  if ('erRaic#'.includes(c)) return lineEnd(s, next);
  if (c === ':' || 'btTv'.includes(c)) return next + (/[;}\n]|$/.exec(s.slice(next))?.index ?? 0);
  if ('lLqQ'.includes(c)) return next + (/^[\d\s]*/.exec(s.slice(next))?.[0].length ?? 0);
  return '=dDgGhHnNpPxzF{}'.includes(c) ? next : -1;
}

/** One command at `i`; returns the position after it. @param {string} s @param {number} i @param {SedFacts} f */
function sedCommand(s, i, f) {
  const c = s[i] ?? '';
  const next = i + 1;
  if (c === 's') return sedSubst(s, next, f);
  if (c === 'w' || c === 'W') return sedFile(s, next, f);
  if (c === 'e') f.exec = true;
  const end = c === 'y' ? sedTwoParts(s, next) : sedPlain(s, c, next);
  if (end >= 0) return end;
  f.unsure = true;
  return s.length;
}

/** @param {string} script @returns {SedFacts} */
function sedFacts(script) {
  /** @type {SedFacts} */
  const f = { exec: false, writes: [], unsure: false };
  let i = 0;
  while (i < script.length) {
    if (';{} \t\n'.includes(script[i] ?? '')) i += 1;
    else {
      i = sedAddress(script, i);
      if (i < script.length) i = sedCommand(script, i, f);
    }
  }
  return f;
}

// `sed` takes a long option by each start of its name that is unique; an ambiguous start such as `--f` stays as typed.
/** @type {[name: string, min: number][]} */
const SED_LONG = [
  ['--expression', 3],
  ['--file', 4],
  ['--in-place', 3],
  ['--line-length', 3],
];

/** A `sed` word with its long option written out (`--exp=x` is `--expression=x`). @param {string} x */
function sedWord(x) {
  const found = SED_LONG.find(([name, min]) => isLong(x, name, min));
  return found === undefined ? x : found[0] + x.slice((x.split('=')[0] ?? '').length);
}

/** A bundle of short sed options is read up to the first letter that takes a value: where that letter stands. @param {string} x */
const sedValueAt = (x) => shortFlags(x, 'eflIi').length + 1;

const SED_SHORT_KINDS = new Map([
  ['e', 'script'],
  ['f', 'file'],
  ['l', 'skip'],
]);
const SED_LONG_KINDS = new Map([
  ['--expression', 'script'],
  ['--file', 'file'],
  ['--line-length', 'skip'],
]);

/** What one sed option is: its script (`-e`, `--expression`), a script file (`-f`), a value to skip (`-l N`), or none. @param {string} x */
function sedOption(x) {
  const short = /^-[^-]/.test(x);
  const at = sedValueAt(x);
  const name = x.split('=')[0] ?? '';
  const kind = short ? SED_SHORT_KINDS.get(x[at] ?? '') : SED_LONG_KINDS.get(name);
  if (kind === undefined) return 'none';
  const attached = short ? x.length > at + 1 : x.includes('=');
  if (kind === 'skip') return attached ? 'none' : 'skip-next';
  return `${kind}-${attached ? 'attached' : 'next'}`;
}

/** The script that an option of sed holds, or null. @param {string} x @param {string} kind @param {string} next */
function scriptIn(x, kind, next) {
  if (kind === 'script-next') return next;
  if (kind !== 'script-attached') return null;
  return x.slice(x.startsWith('--') ? x.indexOf('=') + 1 : sedValueAt(x) + 1);
}

/** The scripts of a sed command line, whether one comes from a file, and its options. Behind `--` no word is an option. @param {Word[]} args */
function sedParts(args) {
  /** @type {string[]} */
  const scripts = [];
  /** @type {string[]} */
  const words = [];
  /** @type {string[]} */
  const options = [];
  let fromFile = false;
  const dashes = args.findIndex((w) => w.t === '--');
  const end = dashes < 0 ? args.length : dashes;
  for (let i = 0; i < end; i += 1) {
    const x = sedWord(args[i]?.t ?? '');
    const kind = sedOption(x);
    const script = scriptIn(x, kind, args[i + 1]?.t ?? '');
    if (script !== null) scripts.push(script);
    fromFile ||= kind.startsWith('file');
    if (x.startsWith('-')) options.push(x);
    else if (kind === 'none') words.push(x);
    if (kind.endsWith('-next')) i += 1;
  }
  words.push(...args.slice(end + 1).map((w) => w.t));
  const first = scripts.length === 0 && !fromFile ? words.shift() : undefined;
  return { scripts: first === undefined ? scripts : [first], fromFile, options };
}

/** @param {Word[]} args @returns {SedFacts} */
function sedInfo(args) {
  const { scripts, fromFile } = sedParts(args);
  /** @type {SedFacts} */
  const all = { exec: false, writes: [], unsure: fromFile || scripts.length === 0 };
  for (const f of scripts.map(sedFacts)) {
    all.exec = all.exec || f.exec;
    all.unsure = all.unsure || f.unsure;
    all.writes.push(...f.writes);
  }
  return all;
}

/** The whole-tree restores that ask instead of being judged: `git restore .`, `git restore -- .`, `git checkout -- .`. @param {string[]} words */
function wholeTree(words) {
  return (words.length === 1 && words[0] === '.') || (words.length === 2 && words[0] === '--' && words[1] === '.');
}

/**
 * Whether a git path writer reaches everything under the paths it names: all of them do (a prefix match), except
 * `git clean` (untracked files only) and the exact whole-tree restores, which ask.
 * @param {string} sub @param {Word[]} rest
 */
function gitDestructive(sub, rest) {
  if (sub === 'clean') return false;
  return !((sub === 'checkout' || sub === 'restore') && wholeTree(rest.map((w) => w.t)));
}

/** The files and directories `gh release download`, `gh run download` (-O, --output, -D, --dir) and `gh repo clone` write. @param {Word[]} args @returns {Word[]} */
function ghWriteTargets(args) {
  const plain = args.filter((w, i) => !w.t.startsWith('-') && !['-R', '--repo'].includes(args[i - 1]?.t ?? ''));
  const [group, action] = plain.map((w) => w.t);
  if (group === 'repo' && action === 'clone') return plain.slice(3, 4);
  if (!(group === 'release' || group === 'run') || action !== 'download') return [];
  return args.flatMap((w, i) => {
    const long = /^(?:-[OD]|--output|--dir)(?:=(.*))?$/.exec(w.t);
    const next = args[i + 1];
    if (long !== null) return long[1] !== undefined ? [{ ...w, t: long[1] }] : next === undefined ? [] : [next];
    const attached = /^-[OD](.+)$/.exec(w.t);
    return attached === null ? [] : [{ ...w, t: attached[1] ?? '' }];
  });
}

/** Whether an option makes the program change its files in place: also `-I` of `sed`, and `i` behind digits in `perl`. @param {string} p @param {string} x */
function inPlaceOption(p, x) {
  if (p === 'sed') return /^(-[a-zA-Z]*[iI]|--in-place)/.test(sedWord(x));
  return (p === 'perl' ? /^(-[a-zA-Z0-9]*i|--in-place)/ : /^(-[a-zA-Z]*i|--in-place)/).test(x);
}

// What git reads as a pattern in a path, also when bash does not: a backslash too.
const PATTERN_CHARS = /[*?[\\]/;

/** The words of a command that are no option: behind `--` every word. @param {Word[]} args */
function operands(args) {
  const dashes = args.findIndex((w) => w.t === '--');
  const end = dashes < 0 ? args.length : dashes;
  return [...args.slice(0, end).filter((w) => !w.t.startsWith('-')), ...args.slice(end + 1)];
}

/** Targets a command writes to, with whether it deletes or moves them. @param {Cmd} cmd @returns {{ targets: Word[], destructive: boolean }} */
export function writeTargets(cmd) {
  const { program: p, args } = cmd;
  const pos = operands(args);
  const options = p === 'sed' ? sedParts(args).options : args.map((w) => w.t);
  const inPlace = options.some((x) => inPlaceOption(p, x));
  const sub = p === 'git' ? parseGit(cmd).sub : '';
  const gitWriter = p === 'git' && GIT_PATH_WRITERS.has(sub);
  const lead = (/** @type {Word[]} */ list) => ({
    targets: [...cmd.outs, ...list],
    destructive: DESTRUCTIVE.has(p) || (gitWriter && gitDestructive(sub, parseGit(cmd).rest)),
  });
  const dir = ['cp', 'install', 'ln', 'mv'].includes(p) ? targetDirOption(args, p) : undefined;
  // `ln` with one operand makes a link with its name in the working directory.
  const [only] = pos;
  if (p === 'ln' && dir === undefined && pos.length === 1 && only !== undefined)
    return lead([{ ...only, t: `./${basename(only.t)}` }]);
  if (['tee', 'touch', 'mkdir', ...DESTRUCTIVE].includes(p)) return lead(dir === undefined ? pos : [...pos, dir]);
  if (['chmod', 'chown', 'chgrp'].includes(p)) return lead(pos.slice(1));
  if (['cp', 'install', 'ln', 'rsync'].includes(p)) return lead(dir === undefined ? pos.slice(-1) : [dir]);
  return lead(programTargets(cmd, { pos, inPlace }));
}

/** The targets of the programs with their own script or subcommand: sed, perl, dd, git and gh. @param {Cmd} cmd @param {{ pos: Word[], inPlace: boolean }} at @returns {Word[]} */
function programTargets(cmd, { pos, inPlace }) {
  const { program: p, args } = cmd;
  if (p === 'sed') return [...(inPlace ? pos : []), ...sedInfo(args).writes.map(literal)];
  if (['perl', 'ruby', 'awk', 'gawk'].includes(p)) return inPlace ? pos : [];
  if (p === 'dd') return args.filter((w) => w.t.startsWith('of=')).map((w) => ({ ...w, t: w.t.slice(3) }));
  if (isGh(p)) return ghWriteTargets(args);
  if (p !== 'git') return [];
  const { sub, rest } = parseGit(cmd);
  if (sub === 'config') return configFileTargets(rest);
  const output = gitOutputs(sub, rest);
  if (output !== null) return output;
  const paths = rest.filter((w) => !w.t.startsWith('-'));
  // git expands a pathspec itself, so a quoted `*?[` is a glob too
  return GIT_PATH_WRITERS.has(sub)
    ? paths.map((w) => ({ ...w, glob: w.glob || PATTERN_CHARS.test(w.t), pathspec: true }))
    : [];
}

/**
 * The file or folder behind `-o` (attached, apart, in a cluster) or the long option, also shortened.
 * @param {Word[]} rest @param {string} long @returns {Word[]}
 */
function outputTargets(rest, long) {
  return rest.flatMap((w, i) => {
    const next = rest.slice(i + 1, i + 2);
    if (isLong(w.t, long, 3)) return w.t.includes('=') ? [{ ...w, t: w.t.slice(w.t.indexOf('=') + 1) }] : next;
    const attached = /^-[^-o]*o(.*)$/.exec(w.t)?.[1];
    if (attached === undefined) return [];
    return attached === '' ? next : [{ ...w, t: attached }];
  });
}

/**
 * What `git bundle create`, `git archive` and `git format-patch` write; null for another subcommand.
 * @param {string} sub @param {Word[]} rest @returns {Word[] | null}
 */
function gitOutputs(sub, rest) {
  if (sub === 'bundle') return bundleTarget(rest);
  if (sub === 'archive') return outputTargets(rest, '--output');
  return sub === 'format-patch' ? outputTargets(rest, '--output-directory') : null;
}

/** The file `git bundle create` writes; `-` is stdout. @param {Word[]} rest @returns {Word[]} */
function bundleTarget(rest) {
  const create = rest.findIndex((w) => w.t === 'create');
  if (create < 0) return [];
  const words = rest.slice(create + 1);
  const file = words.find((w, i) => w.t === '-' || (!w.t.startsWith('-') && words[i - 1]?.t !== '--version'));
  return file === undefined || file.t === '-' ? [] : [file];
}

/** @param {string} t @returns {Word} */
const literal = (t) => ({ t, glob: false, dollar: false, cont: false });

/** The start paths of `find`, after its leading -H -L -P -D -O options. @param {Word[]} a */
function findStarts(a) {
  let i = 0;
  while (i < a.length && /^(-[HLP]|-O\d?|-D)$/.test(a[i]?.t ?? '')) i += a[i]?.t === '-D' ? 2 : 1;
  const rest = a.slice(i);
  const stop = rest.findIndex((w) => w.t.startsWith('-') || w.t === '(' || w.t === '!');
  const starts = stop < 0 ? rest : rest.slice(0, stop);
  return starts.length === 0 ? [literal('.')] : starts;
}

/** The commands `find` runs: the words after -exec, -execdir, -ok and -okdir up to `;` or `+`. @param {Word[]} a */
export function findExecs(a) {
  /** @type {Word[][]} */
  const bodies = [];
  for (let i = 0; i < a.length; i += 1) {
    if (!/^-(exec|execdir|ok|okdir)$/.test(a[i]?.t ?? '')) continue;
    let j = i + 1;
    while (j < a.length && a[j]?.t !== ';' && a[j]?.t !== '+') j += 1;
    bodies.push(a.slice(i + 1, j));
    i = j;
  }
  return bodies;
}

/** Programs that change files in place or delete them; as a `find -exec` body they make `find` destructive. */
const IN_PLACE = new Set(['sed', 'perl', 'ruby', 'awk', 'gawk', 'chmod', 'chown', 'chgrp', 'tee', 'dd']);

/** @param {Word[]} body @returns {boolean} */
function destructiveBody(body) {
  try {
    const c = commandOf({ words: body, outs: [], ins: [] });
    return DESTRUCTIVE.has(c.program) || IN_PLACE.has(c.program) || c.bad !== null;
  } catch {
    return true;
  }
}

/** @typedef {{ word: Word, destructive: boolean, ask: boolean }} Reach */

/** find: -delete and destructive -exec bodies work on the start paths (ask); -fprint writes its file. @param {Word[]} a @returns {Reach[]} */
function findReach(a) {
  const deleting = a.some((w) => w.t === '-delete') || findExecs(a).some(destructiveBody);
  const files = a.flatMap((w, i) => {
    const next = a[i + 1];
    return /^-(fprint0?|fprintf|fls)$/.test(w.t) && next !== undefined ? [next] : [];
  });
  const written = files.map((word) => ({ word, destructive: false, ask: false }));
  return deleting ? [...written, ...findStarts(a).map((word) => ({ word, destructive: true, ask: true }))] : written;
}

/** find with -delete or -exec and archive extraction write to their start paths and directories (#18). @param {Cmd} cmd @returns {Reach[]} */
function reachTargets(cmd) {
  const a = cmd.args;
  if (cmd.program === 'find') return findReach(a);
  const extracting =
    (cmd.program === 'tar' || cmd.program === 'bsdtar') &&
    (a.some((w) => /^-[a-zA-Z]*x|^--(extract|get)$/.test(w.t)) || /^[a-zA-Z]*x[a-zA-Z]*$/.test(a[0]?.t ?? ''));
  if (!extracting && !['unzip', '7z', '7za', 'unar', 'cpio'].includes(cmd.program)) return [];
  const dirs = a.flatMap((w, i) => {
    const next = a[i + 1];
    if (/^(-C|-d|--directory)$/.test(w.t)) return next === undefined ? [] : [next];
    return /^(--directory=|-o)./.test(w.t) ? [literal(w.t.replace(/^(--directory=|-o)/, ''))] : [];
  });
  const absolute = a.some((w) => /^-[a-zA-Z]*P|^--absolute-names$/.test(w.t)) ? [literal('/')] : [];
  return [literal('.'), ...dirs, ...absolute].map((word) => ({
    word,
    destructive: !['.', './'].includes(word.t),
    ask: false,
  }));
}

// Files that change what the agent may do: the hooks and the settings of the agent. A write there asks (m3).
const SENSITIVE = /^\.claude\/(hooks(\/|$)|settings[^/]*\.json$)/i;

/** Why a write to this path asks, or null; a destructive write to `.claude` itself reaches the hooks. @param {string} text @param {boolean} destructive @param {Env} env @returns {string | null} */
function sensitiveReason(text, destructive, env) {
  const rel = relsOf(text, env).find(
    (r) => !r.startsWith('..') && (SENSITIVE.test(r) || (destructive && r.toLowerCase() === '.claude')),
  );
  return rel === undefined ? null : `${rel} holds the agent's hooks or settings: confirm the change`;
}

// Edit asks about these by the settings of the app, so a shell write to one asks too.
const ASKED_FILES = /^\.github(\/|$)|(^|\/)(package\.json|pnpm-lock\.yaml)$/i;

/** The first of those which a pattern of git matches: the two in the root, or one that git tracks. @param {string[]} patterns from the root @param {Env} env */
function matchedAsked(patterns, env) {
  const regexes = patterns.map(pathspecRegex);
  const files = ['package.json', 'pnpm-lock.yaml', ...(env.askedFiles?.() ?? [])];
  return files.find((file) => regexes.some((re) => re.test(file)));
}

/** Why a write to this path asks as Edit does, or null. @param {Word} word @param {Env} env @returns {string | null} */
function askedReason({ t, glob, pathspec }, env) {
  const rels = relsOf(t, env).filter((r) => !r.startsWith('..'));
  // git expands a pattern itself, so it counts as the files it matches.
  const file =
    rels.find((r) => ASKED_FILES.test(r)) ?? (pathspec === true && glob ? matchedAsked(rels, env) : undefined);
  return file === undefined ? null : `this changes ${printable(file)}, which Edit asks about too: confirm`;
}

/** @param {Reach} target @param {Env} env @param {Out} out */
function checkTarget({ word, destructive, ask }, env, out) {
  if (outside(word.t, env))
    return void out.deny.push(`${word.t} is outside the worktree: destructive writes stay inside it (#18)`);
  const sensitive = sensitiveReason(word.t, destructive, env);
  if (sensitive !== null) out.ask.push(sensitive);
  const asked = askedReason(word, env);
  if (asked !== null) out.ask.push(asked);
  const why = protectedReason({ text: word.t, glob: word.glob, destructive, pathspec: word.pathspec === true }, env);
  if (why === null) return;
  const inGit = relsOf(word.t, env).some((rel) => /^\.git(\/|$)/i.test(rel));
  if (ask && !inGit) out.ask.push(`find on ${word.t} can delete protected files (${why}): confirm`);
  else out.deny.push(why);
}

// Programs that write, delete or move: git, gh and these refuse a word the guard cannot read literally (rule 3).
const STRICT_WRITERS = new Set([...DESTRUCTIVE, 'tee', 'touch', 'mkdir', 'chmod', 'chown', 'chgrp', 'cp', 'install']);
for (const p of ['ln', 'rsync', 'dd', 'sed', 'tar', 'bsdtar', 'unzip', '7z', '7za', 'unar', 'cpio'])
  STRICT_WRITERS.add(p);
// A write to a directory reaches everything under it.
const DIR_WRITERS = new Set(['cp', 'install', 'ln', 'rsync']);
// `$TMPDIR` is the one variable a writer may name: its assignment is refused, so the value is the one the hook sees.
const TMP_WORD = /^\$(\{TMPDIR\}|TMPDIR)(\/[^$*?[{`]*)?$/;

/** @param {Word} w */
const unreadable = (w) => (w.glob || w.dollar || w.cont) && !TMP_WORD.test(w.t);

/** @param {string} p */
const isGh = (p) => /^gh(\.exe)?$/.test(p);

const MESSAGE_FLAG = /^(-[a-zA-Z]*m|--message)$/;
const MESSAGE_ATTACHED = /^(-[a-zA-Z]*m.|--message=)/;

/** The values of `-m` and `--message`: a `$` there asks (single quotes or -F), it is not refused. @param {Cmd} cmd @returns {Set<Word>} */
function messageValues(cmd) {
  /** @type {Set<Word>} */
  const found = new Set();
  const gh = isGh(cmd.program);
  if (!gh && (cmd.program !== 'git' || !['commit', 'tag', 'stash', 'merge'].includes(parseGit(cmd).sub))) return found;
  // gh takes its text in --title and --body (and -t, -b); git in -m and --message
  const [value, attached] = gh
    ? [/^(-[tb]|--title|--body)$/, /^(-[tb].|--title=|--body=)/]
    : [MESSAGE_FLAG, MESSAGE_ATTACHED];
  for (const [i, w] of cmd.args.entries()) {
    const next = cmd.args[i + 1];
    if (value.test(w.t) && next !== undefined) found.add(next);
    else if (attached.test(w.t)) found.add(w);
  }
  return found;
}

/** A glob in a writer's path word (no `$`, no line continuation, not an option): asks when nothing protected matches. @param {Word} w */
const globOnly = (w) => w.glob && !w.dollar && !w.cont && !w.t.startsWith('-');

/**
 * Rule 3: git and gh refuse `$`, a glob, a brace or a line continuation in a word; so does a redirect target. Other
 * writers refuse `$` and options with a glob, and ask for a glob in a path (what it matches that is protected or
 * outside the worktree is refused where the path is judged). A `$` in a commit message asks.
 * @param {Cmd} cmd @param {Out} out
 */
function checkStrict(cmd, out) {
  const writer = STRICT_WRITERS.has(cmd.program);
  const messages = messageValues(cmd);
  const words = writer || cmd.program === 'git' || isGh(cmd.program) ? cmd.args : [];
  const softened = (/** @type {Word} */ w) => messages.has(w) || (writer && globOnly(w));
  const bad = [...words, ...cmd.outs].find((w) => unreadable(w) && !softened(w));
  if (bad !== undefined)
    out.deny.push(
      `${cmd.program || 'redirect'}: "${bad.t}" has $, a glob, a brace or a line continuation: write the literal path (#12)`,
    );
  const asked = words.find((w) => unreadable(w) && softened(w));
  if (bad === undefined && asked !== undefined)
    out.ask.push(
      messages.has(asked)
        ? `${cmd.program}: a $ in the message: use single quotes or -F, or confirm`
        : `${cmd.program}: "${asked.t}" is a glob: confirm that it matches only what you mean`,
    );
}

/** The sources of `ln`: a link to a protected path is a way around the checks on its own name. @param {Cmd} cmd @returns {Word[]} */
function linkSources(cmd) {
  if (cmd.program !== 'ln') return [];
  const pos = operands(cmd.args);
  return targetDirOption(cmd.args, cmd.program) === undefined && pos.length > 1 ? pos.slice(0, -1) : pos;
}

const RECURSIVE = /^-[a-zA-Z]*[rRa]|^--(recursive|archive)$/;

/** The directory a cp-like program writes into (`-t X` or a last word that is a directory) and what goes in. @param {Cmd} cmd @param {Env} env @returns {{ dir: Word, sources: Word[] } | null} */
function dirTarget(cmd, env) {
  if (!['cp', 'install', 'ln', 'rsync', 'mv'].includes(cmd.program)) return null;
  const pos = operands(cmd.args);
  const named = targetDirOption(cmd.args, cmd.program);
  const last = pos.at(-1);
  if (named !== undefined) return { dir: named, sources: pos.filter((w) => w !== named) };
  if (last === undefined || pos.length < 2 || !isDirTarget(last.t, env)) return null;
  return { dir: last, sources: pos.slice(0, -1) };
}

/** Where `src` lands in `dir`: `<dir>/<basename(src)>`, or the whole directory when the name says nothing. @param {Word} dir @param {Word} src @returns {Reach} */
function landing(dir, src) {
  const base = basename(src.t);
  if (['', '.', '..'].includes(base)) return { word: dir, destructive: true, ask: false };
  const word = { ...literal(`${dir.t.replace(/\/+$/, '')}/${base}`), glob: dir.glob || src.glob, dollar: dir.dollar };
  return { word, destructive: false, ask: false };
}

/** `cp x dir/` and `mv x dir/` write `dir/x`; the directory itself counts (everything under it) only with -r. @param {Cmd} cmd @param {{ dir: Word, sources: Word[] }} into @returns {Reach[]} */
function dirReaches(cmd, into) {
  const reach = (/** @type {Word} */ word, destructive = false) => ({ word, destructive, ask: false });
  // Behind a letter that takes a value, such as `-t`, the rest of a bundle is that value and no option.
  const flagsOf = (/** @type {string} */ t) =>
    cmd.program === 'rsync' || t.startsWith('--') ? t : `-${shortFlags(t, 'St')}`;
  const recursive = cmd.program !== 'mv' && cmd.args.some((w) => RECURSIVE.test(flagsOf(w.t)));
  return [
    ...cmd.outs.map((w) => reach(w)),
    ...(cmd.program === 'mv' ? into.sources.map((w) => reach(w, true)) : []),
    ...(recursive ? [reach(into.dir, true)] : into.sources.map((w) => landing(into.dir, w))),
  ];
}

/** @param {Cmd} cmd @param {Env} env @returns {Reach[]} */
function writeReaches(cmd, env) {
  const sources = linkSources(cmd).map((word) => ({ word, destructive: true, ask: false }));
  const into = dirTarget(cmd, env);
  if (into !== null && into.dir.under !== true) return [...dirReaches(cmd, into), ...sources, ...reachTargets(cmd)];
  const direct = writeTargets(cmd);
  const dirs = DIR_WRITERS.has(cmd.program);
  const named = targetDirOption(cmd.args, cmd.program)?.t; // `-t X` is a directory by definition
  const targets = direct.targets.map((word) => ({
    word,
    destructive: direct.destructive || (dirs && (word.t === named || isDirTarget(word.t, env))),
    ask: false,
  }));
  return [...targets, ...sources, ...reachTargets(cmd)];
}

/** @param {Cmd} cmd @param {Env} env @param {Out} out */
function checkWrites(cmd, env, out) {
  const all = writeReaches(cmd, env);
  const gitDir =
    cmd.args.some((w) => hasGitSegment(w.t)) &&
    !GIT_READISH.has(parseGit(cmd).sub) &&
    (!READERS.has(cmd.program) || reachTargets(cmd).length > 0);
  // `git` is a reader in that list; what it writes by an option can be attached to it (`-o.git/x`).
  const git = cmd.program === 'git' ? parseGit(cmd) : null;
  const written = git === null ? [] : (gitOutputs(git.sub, git.rest) ?? []);
  if (gitDir || written.some((w) => hasGitSegment(w.t))) out.deny.push('writes into .git are refused (#5)');
  if (all.length > 0 && (env.unrooted === true || hasGitSegment(env.cwd)))
    out.deny.push('the working directory is inside .git or not in a repository: writes are refused (#5)');
  if (all.length > 0 && env.eachFolder === true)
    out.ask.push(`${cmd.program} under find -execdir or -okdir writes in the folder of each file: confirm`);
  for (const target of all) checkTarget(target, env, out);
}

const LAUNCHERS = new Set(['pnpm', 'npx', 'npm', 'yarn', 'bunx', 'pnpx', 'mise']);

/** The file in a `name=@file` field, or ''. @param {string} value */
const fieldFile = (value) => /^[^=]*=@(.*)$/s.exec(value)?.[1] ?? '';

/** The file that one option of `gh` sends, or ''. `fields`: `-F` is a field there (`api`, `workflow`). @param {string} a @param {string} next @param {boolean} fields */
function optionFile(a, next, fields) {
  const long = /^(--body-file|--notes-file|--input|--field)(?:=(.*))?$/s.exec(a);
  if (long !== null) return long[1] === '--field' ? fieldFile(long[2] ?? next) : (long[2] ?? next);
  const at = shortFlags(a, 'FRbtn').length + 1;
  if (!a.startsWith('-') || a[at] !== 'F') return '';
  const value = a.slice(at + 1).replace(/^=/, '') || next;
  return fields ? fieldFile(value) : value;
}

/** Whether the next word is the value of a text option of `gh release`. @param {string} a */
function takesReleaseText(a) {
  if (/^--(repo|notes|title|target|notes-start-tag|discussion-category)$/.test(a)) return true;
  const at = shortFlags(a, 'FRnt').length + 1;
  return a.startsWith('-') && at === a.length - 1 && /[Rnt]/.test(a[at] ?? '');
}

/** The assets of `gh release upload` and `create`: each word as typed, and up to every `#` (`file#label`). @param {string[]} a */
function releaseFiles(a) {
  const plain = a.filter((x, i) => !x.startsWith('-') && !takesReleaseText(a[i - 1] ?? ''));
  return plain.slice(2).map((f) => [f, ...[...f.matchAll(/#/g)].map((m) => f.slice(0, m.index))]);
}

/** The files that `gh` sends: per file the text as typed, then other texts that name it. @param {Word[]} words the words after `gh` */
function sentFiles(words) {
  const a = words.map((w) => w.t);
  const [group = '', action = ''] = a.filter(
    (x, i) => !x.startsWith('-') && !['-R', '--repo'].includes(a[i - 1] ?? ''),
  );
  const fields = group === 'api' || group === 'workflow';
  const named = a.map((x, i) => [optionFile(x, a[i + 1] ?? '', fields)]);
  const assets = group === 'release' && ['upload', 'create', 'new'].includes(action) ? releaseFiles(a) : [];
  return [...named, ...assets].filter(([file]) => file !== '' && file !== '-');
}

/** A file from outside the worktree that `gh` sends asks (#33); `/tmp` counts as a temp directory here only. @param {Word[]} words @param {Env} env @param {Out} out */
function sentRule(words, env, out) {
  for (const texts of sentFiles(words)) {
    const paths = texts.map((t) => expandTmp(t, env));
    const away = paths.some((t) => outside(t, env) && outside(t, { ...env, tmp: '/tmp' }));
    const why = `gh sends ${texts[0]} from outside the worktree and the temp directory: confirm (#33)`;
    // A launcher and the command it runs are both checked: name a file once.
    if (away && !out.ask.includes(why)) out.ask.push(why);
  }
}

/** gh as the program, as an argument of a launcher, or hidden behind a glob or a variable (#11). @param {Cmd} cmd @param {Env} env @param {Out} out */
function checkGhUse(cmd, env, out) {
  const at = cmd.args.findIndex((w) => isGh(basename(w.t).toLowerCase()));
  const behind = at >= 0 && !READERS.has(cmd.program) ? cmd.args.slice(at + 1) : null;
  const words = isGh(cmd.program) ? cmd.args : behind;
  if (words !== null) {
    ghRules(words, out);
    sentRule(words, env, out);
    lessonWriteRule(words, ghEnv(cmd, env), out);
  }
  if (cmd.program === 'alias' && cmd.args.some((w) => /\bgh\b/.test(w.t)))
    out.deny.push('an alias for gh hides it (#11)');
  const launcher = LAUNCHERS.has(cmd.program);
  // A named class holds letters that its name does not show.
  const hidden = cmd.args.find(
    (w, i) =>
      (w.dollar && launcher && i < 3) ||
      (w.glob && (launcher || !READERS.has(cmd.program)) && /[gh]|\[:[a-z]+:\]/.test(w.t) && globRegex(w.t).test('gh')),
  );
  if (hidden === undefined) return;
  const patterns = wayOut(hidden.glob ? [hidden.t] : []);
  out.deny.push(`a glob or variable that can be gh is refused as an argument (#11)${patterns}`);
}

/** @param {Word[]} body the words of a `find -exec` command @returns {boolean} */
function runsGitOrGh(body) {
  try {
    const p = commandOf({ words: body, outs: [], ins: [] }).program;
    return p === 'git' || isGh(p);
  } catch {
    return false; // an unreadable body is refused by `destructiveBody` / `checkInner`
  }
}

/** A word that bash still expands can hold an action of `find`, such as `-delete` or `-exec` (#18). @param {Word[]} args @param {Out} out */
function checkFindWords(args, out) {
  for (const word of args.filter(expands)) {
    if ((braceWords(word.t) ?? ['-']).some((part) => part.startsWith('-')))
      out.deny.push(`find: "${word.t}" can hold an action such as -delete: write the option literally (#18)`);
    else if (word.dollar && !TMP_WORD.test(word.t))
      out.ask.push(`find: "${word.t}" can hold an action such as -delete: confirm what it holds (#18)`);
  }
}

/** What a command runs through another program: xargs, `find -exec` (#12, #18). @param {Cmd} cmd @param {Env} env @param {Out} out */
function checkIndirect(cmd, env, out) {
  const fed = env.fed === true || cmd.wrappers.includes('xargs') || cmd.wrappers.includes('parallel');
  if (fed && (FED_WRITERS.has(cmd.program) || SHELLS.has(cmd.program) || cmd.program === 'git' || isGh(cmd.program)))
    out.deny.push(`${cmd.program} fed by xargs works on paths and arguments the guard cannot see (#18)`);
  if (cmd.program !== 'find') return;
  checkFindWords(cmd.args, out);
  // `-execdir` and `-okdir` run in the folder of each file that `find` meets.
  const moves = cmd.args.some((w) => /^-(execdir|okdir)$/.test(w.t));
  // The mark of its own: `unsureCwd` is set by a `cd` too.
  const inner = moves ? { ...env, unsureCwd: true, eachFolder: true } : env;
  for (const body of findExecs(cmd.args)) {
    if (runsGitOrGh(body))
      out.deny.push('git and gh under find -exec work on paths and arguments the guard cannot see (#12, #18)');
    // A destructive body is judged by `findReach` on the start paths (ask); any other body writes at every start path.
    const starts = destructiveBody(body) ? [literal('__found__')] : findStarts(cmd.args);
    for (const start of starts)
      checkInner(
        body.map((w) => withFound(w, start)),
        inner,
        out,
      );
  }
}

/** `{}` in a `find -exec` word stands for a file under the start path. @param {Word} w @param {Word} start @returns {Word} */
function withFound(w, start) {
  if (!w.t.includes('{}')) return w;
  const rest = w.t.split('{}');
  const under = start.t.endsWith('/') ? start.t : `${start.t}/`; // a file somewhere under the start directory
  return {
    t: rest.join(under),
    glob: start.glob || /[*?[{]/.test(rest.join('')),
    dollar: start.dollar || w.dollar,
    cont: false,
    under: true,
  };
}

/** Checks the command that a launcher or `find -exec` runs, as if it stood on its own. @param {Word[]} words @param {Env} env @param {Out} out */
function checkInner(words, env, out) {
  try {
    const cmd = commandOf({ words, outs: [], ins: [] });
    if (startsFed(cmd)) out.deny.push(XARGS_TEXT); // no list stands in front of it here
    checkCommand(cmd, env, out);
  } catch (error) {
    if (!(error instanceof Unparsable)) throw error;
    out.deny.push(`unparsable inner command, refused: ${error.message} (#12)`);
  }
}

// ---------------------------------------------------------------------------------------------------------------
// 6b. The allow-list: a command word that is not here asks the user.

const PLAIN = new Set(['echo', 'printf', 'cat', 'head', 'tail', 'wc', 'ls', 'grep', 'rg', 'diff', 'find', 'test', '[']);
const SMALL = new Set(['pwd', 'true', 'false', ':', 'basename', 'dirname', 'realpath', 'readlink', 'stat', 'which']);
// Dev tools run as themselves; an option outside the small table of its tool asks (round 4, B4), and options that name an
// output file or directory or another config always ask.
/** @type {Record<string, string[]>} */
const DEV_OPTIONS = {
  vitest: ['--run', '--reporter', '--project', '-t', '--testNamePattern', '--passWithNoTests', '--bail', '--silent'],
  playwright: ['--project', '--grep', '-g', '--grep-invert', '--reporter', '--workers', '-j', '--retries', '--headed'],
  tsc: ['--noEmit', '-p', '--project', '--pretty', '--skipLibCheck', '--listFiles', '--version', '-v', '--help'],
  eslint: ['--max-warnings', '--quiet', '--format', '-f', '--no-warn-ignored', '--color', '--no-color'],
  prettier: ['--check', '--list-different', '-l', '--ignore-unknown', '-u', '--no-color', '--log-level'],
  vite: ['--mode', '-m', '--base', '--port', '--strictPort', '--host', '--logLevel', '-l', '--clearScreen', '--help'],
};
for (const known of Object.values(DEV_OPTIONS)) known.push('--list', '--max-failures', '--no-color', '--color');
const DEV_TOOLS = new Set(Object.keys(DEV_OPTIONS));
const DEV_FILE_OPTION = /^(--outDir|--emptyOutDir|--outFile|--output|--config|-o|-c)/i;
const HANDLED = new Set(['cd', 'pushd', 'popd', 'git', 'gh', 'gh.exe', 'sleep', ...SETTERS]);
// Builtins that assign, run text later or change how the shell reads the line.
const OPAQUE = new Set(['trap', 'alias', 'unalias', 'let', 'mapfile', 'readarray', 'read', 'set', 'shopt', 'unset']);
for (const p of ['[[', 'hash', 'enable', 'ulimit', 'umask']) OPAQUE.add(p);
const LATER_TEXT = new Set(['trap', 'alias', 'mapfile', 'readarray', 'let']);
const RUNS_LATER = /\b(git|gh|rm|mv|cp|tee|dd|sed|chmod|ln|sh|bash|zsh|curl|node|pnpm|npx|xargs|find)\b/;
const SAFE_SCRIPT = /^(test|lint|typecheck|build|check|format:check|dev)(:[a-z0-9:-]+)?$/;
const REPO_SCRIPT = /^(\.\/)?scripts\/[\w./-]+\.(mjs|cjs|js|ts|sh)$/;
const NPX_FLAGS = new Set(['--no-install', '--no', '-y', '--yes', '-q', '--quiet']);

/** @param {Word[]} words @returns {{ inner?: Word[], ask?: string, ok?: boolean }} */
function execInner(words) {
  const rest = words[0]?.t === '--' ? words.slice(1) : words;
  if (rest.length === 0 || rest[0]?.t.startsWith('-') === true)
    return { ask: 'a launcher option the guard does not know' };
  return { inner: rest };
}

/** `npx [flags] cmd`: only the flags of the table are skipped. @param {Word[]} words */
function npxInner(words) {
  let i = 0;
  while (NPX_FLAGS.has(words[i]?.t ?? '')) i += 1;
  return execInner(words.slice(i));
}

/** `npx` surely runs a package of the app only for the name of a dev tool, as typed; `pnpx` can always fetch. @param {string} launcher @param {Word[]} args */
function fetchPlan(launcher, args) {
  const plan = npxInner(args);
  const name = plan.inner?.[0]?.t;
  if (name === undefined || (launcher === 'npx' && DEV_TOOLS.has(name))) return plan;
  return { ...plan, ask: `${launcher} can fetch ${printable(name)} as a package` };
}

// The tools of `mise exec` that the app has itself.
const APP_TOOL = /^(node|pnpm)(@[\w.-]+)?$/;

/** `mise exec|x [tool@version…] -- cmd`. @param {Word[]} args */
function miseInner(args) {
  const dashes = args.findIndex((w) => w.t === '--');
  const specs = args.slice(1, dashes);
  if (!['exec', 'x'].includes(args[0]?.t ?? '') || dashes < 0 || specs.some((w) => w.t.startsWith('-')))
    return { ask: 'mise only runs through `mise exec <tool> -- <command>`' };
  if (specs.some(expands))
    return { deny: 'a tool name of `mise exec` has $, a glob or a brace: write it literally (#12)' };
  const plan = execInner(args.slice(dashes));
  const other = specs.find((w) => !APP_TOOL.test(w.t));
  if (plan.inner === undefined || other === undefined) return plan;
  return { ...plan, ask: `mise exec can install ${printable(other.t)} first` };
}

/**
 * What a launcher starts, or what the guard says of it. `notFree`: it passes, but not in front of or next to a commit or
 * push (#35). @typedef {{ inner?: Word[], ask?: string, deny?: string, ok?: boolean, notFree?: boolean }} Plan
 */

/** Whether `xargs` can add words to the command. @param {Cmd} cmd @param {Env} env */
const isFed = (cmd, env) => env.fed === true || cmd.wrappers.includes('xargs');

/** Whether the word on the line is not the word the program gets. @param {Word} w */
const filledLater = (w) => expands(w) || w.under === true;

// What only prints a version or a list of tools: the words behind the program, written out.
const TELLS = new Map([
  ['node', /^(-v|--version)$/],
  ['pnpm', /^(-v|--version)$/],
  ['mise', /^(ls|which [A-Za-z0-9][\w.-]*)$/],
]);

/** Exactly such a command: by the bare name of its program, and nothing added or filled in. @param {Cmd} cmd @param {Env} env */
function onlyTells(cmd, env) {
  const { program, head, args } = cmd;
  if (head !== program || env.fetched === true || isFed(cmd, env) || args.some(filledLater)) return false;
  // A word with a space in it would read as two.
  if (args.some((w) => /\s/.test(w.t))) return false;
  return TELLS.get(program)?.test(args.map((w) => w.t).join(' ')) === true;
}

/** What a launcher program runs: the command behind it (checked on its own), a script by name, or a question. @param {Cmd} cmd @param {Env} env @returns {Plan} */
function launcherPlan(cmd, env) {
  const { program: p, args } = cmd;
  const first = args[0]?.t ?? '';
  if (onlyTells(cmd, env)) return { ok: true, notFree: true };
  if (p === 'mise') return miseInner(args);
  if (p === 'npx' || p === 'pnpx') return fetchPlan(p, args);
  if (p === 'pnpm' && first === 'exec') return execInner(args.slice(1));
  return showsKitPlan(env) ? { ok: true } : scriptPlan(cmd, env);
}

// `pnpm kit:update <tag>` shows what an update would do; with more it puts it on a new branch (spec kit-update-apply).
// What passes is written out: the whole line, in the root of the checkout. Every other form asks.
const KIT_PLAN = /^(pnpm kit:update|node scripts\/kit\/kit-update\.mjs) template-v(0|[1-9]\d*)(\.(0|[1-9]\d*)){2}$/;
const KIT_WRITER = /(^|\/)(kit-update|kit-plan-apply)\.mjs$/i;

/** @param {Env} env */
const showsKitPlan = (env) => KIT_PLAN.test(env.bareLine ?? '') && env.ownRoot?.() === true;

/** A script of `kit:update`, known by the file name of its real path, in any folder. @param {Cmd} cmd @param {Env} env @returns {string | null} */
function kitUpdateReason(cmd, env) {
  if (showsKitPlan(env)) return null;
  const script = cmd.args.map((w) => realResolve(resolve(env.cwd, w.t))).find((file) => KIT_WRITER.test(file));
  return script === undefined ? null : `${basename(script)} can put an update on a new branch`;
}

// Only the owner starts the script that writes the ruleset on GitHub (spec kit-update-text, "The ruleset"): by its file,
// or by its name in package.json.
const RULESET_FILE = /(^|\/)github-ruleset\.mjs$/i;
const RULESET_NAME = /^(--run=)?github:ruleset$/i;
const RULESET_RUNNERS = new Set(['node', 'bun', 'deno', 'tsx', 'ts-node', 'vite-node', ...SHELLS]);
const RULESET_MANAGERS = new Set(['pnpm', 'npm', 'yarn', 'bun', 'corepack', 'npx', 'pnpx', 'bunx']);

/** Whether a pattern of `pnpm` can fit a script. Only one of plain text is run: another can hang the guard, so it counts. */
const canFit = (/** @type {string} */ pattern, /** @type {string} */ name) =>
  !/^[\w:^$.-]*$/.test(pattern) || new RegExp(pattern, 'i').test(name);

/** What stands between the slashes of a pattern; a path with a slash inside is none. @param {Word | undefined} word */
const patternIn = (word) => /^\/((?:\\.|[^/\\])*)\/[a-z]*$/s.exec(word?.t ?? '')?.[1];

/** pnpm runs every script whose name a `/<pattern>/` matches, in the place of the script. @param {Cmd} cmd */
function patternNamesRuleset({ program, args }) {
  const byCorepack = program === 'corepack' && args[0]?.t === 'pnpm';
  if (program !== 'pnpm' && !byCorepack) return false;
  const pattern = patternIn(pnpmScript(byCorepack ? args.slice(1) : args));
  return pattern !== undefined && canFit(pattern, 'github:ruleset');
}

/** A package manager starts it: by name, or its file behind a runner or as what `exec` and `dlx` run. */
function managerStartsRuleset(/** @type {Cmd} */ cmd, /** @type {(text: string) => boolean} */ isFile) {
  const { program, args } = cmd;
  const words = args.map((w) => w.t);
  // What stands behind `pnpm exec` is judged as a command of its own.
  const behind = words[1] === '--' ? words[2] : words[1];
  if (program === 'pnpm' && words[0] === 'exec' && behind?.startsWith('-') === false) return false;
  if (words.some((word) => RULESET_NAME.test(word)) || patternNamesRuleset(cmd)) return true;
  const isRunner = (/** @type {string} */ w) => RULESET_RUNNERS.has(basename(w).toLowerCase().replace(/@.*$/, ''));
  if (words.some(isRunner)) return words.some(isFile);
  const [first = '', second = ''] = words.filter((word) => !word.startsWith('-'));
  if (['exec', 'dlx', 'x'].includes(first)) return isFile(second);
  return /^(npx|pnpx|bunx)$/.test(program) && isFile(first);
}

/** @param {Cmd} cmd @param {Env} env @param {Out} out */
function checkRulesetScript(cmd, env, out) {
  const { program, args, ins, head = '' } = cmd;
  const words = args.map((w) => w.t);
  // By the real path, so also through a link under another name.
  const isFile = (/** @type {string} */ text) =>
    RULESET_FILE.test(realResolve(resolve(env.cwd, text.replace(/^--[\w-]+=/, ''))));
  const byItself = RULESET_FILE.test(program) || (head.includes('/') && isFile(head));
  const byRunner = RULESET_RUNNERS.has(program) && (words.some(isFile) || ins.some((w) => isFile(w.t)));
  const byNode = program === 'node' && words.some((word) => RULESET_NAME.test(word));
  const byManager = RULESET_MANAGERS.has(program) && managerStartsRuleset(cmd, isFile);
  if (byItself || byRunner || byNode || byManager)
    out.deny.push('the owner runs github-ruleset.mjs in a terminal of their own: it changes what main demands');
}

const ROLE_LIST = /^[a-z][\w-]*(,[a-z][\w-]*)*$/i;
const ROLE_OPTION = /^--(roles|rollen)(=|$)/;

/** The words of `new:resource` that pass: the name first, then `--dry-run` and `--roles` or `--rollen` with a list. @param {Word[]} words */
function isResourceForm(words) {
  const [name, ...options] = words;
  if (name === undefined || name.t.startsWith('-') || words.some(filledLater)) return false;
  for (let i = 0; i < options.length; i += 1) {
    const t = options[i]?.t ?? '';
    if (t === '--dry-run') continue;
    if (!ROLE_OPTION.test(t)) return false;
    const list = t.includes('=') ? t.slice(t.indexOf('=') + 1) : (options[(i += 1)]?.t ?? '');
    if (!ROLE_LIST.test(list)) return false;
  }
  return true;
}

/** The two scripts by name that pass with words, or null. @param {Cmd} cmd @param {Env} env @param {{ script: string, extra: Word[] }} call @returns {Plan | null} */
function wordsPlan(cmd, env, { script, extra }) {
  if (cmd.program !== 'pnpm' || cmd.head !== 'pnpm' || isFed(cmd, env) || env.fetched === true) return null;
  // Judged as `vitest run` with the same words.
  if (script === 'test:unit' && extra.length > 0)
    return { inner: [literal('vitest'), literal('run'), ...extra], notFree: true };
  return script === 'new:resource' && isResourceForm(extra) ? { ok: true, notFree: true } : null;
}

/** `pnpm lint`, `pnpm run test:unit`: a script by name, without extra arguments but for two of them. @param {Cmd} cmd @param {Env} env @returns {Plan} */
function scriptPlan(cmd, env) {
  const { program: p, args } = cmd;
  const first = args[0]?.t ?? '';
  // Writes files and runs outside the sandbox: only this bare line in the root passes, because another folder or a
  // clone inside it has a package.json of its own. SAFE_SCRIPT would allow more forms.
  if (env.bareLine === 'pnpm schema:from-ci' && env.ownRoot?.() === true) return { ok: true };
  const script = first === 'run' ? (args[1]?.t ?? '') : first;
  const extra = args.slice(first === 'run' ? 2 : 1);
  const withWords = wordsPlan(cmd, env, { script, extra });
  if (withWords !== null) return withWords;
  if (!['pnpm', 'npm', 'yarn'].includes(p) || !SAFE_SCRIPT.test(script))
    return { ask: `${p} ${first} is not a script the guard knows by name` };
  const [word] = extra;
  return word === undefined ? { ok: true } : { ask: `${p} ${script} with extra arguments (${word.t})` };
}

/** `node`, `bash` and `sh` run a repo script by path (from the repo root); `-e`, options and other files ask. @param {Cmd} cmd @param {Env} env @returns {string | null} */
function scriptReason(cmd, env) {
  const first = cmd.args[0]?.t ?? '';
  const scripts = join(realResolve(env.root), 'scripts');
  const there =
    REPO_SCRIPT.test(first) &&
    !first.includes('..') &&
    resolved(first, env).real.every((path) => within(path, scripts));
  return there ? null : `${cmd.program} ${first} is not a repo script under the repo's scripts/`;
}

/** A dev tool with an option outside its table, or one that names another file. @param {string} p @param {Word[]} args @returns {string | null} */
function devToolReason(p, args) {
  const known = DEV_OPTIONS[p] ?? [];
  for (const w of args) {
    const name = w.t.split('=')[0] ?? '';
    if (!w.t.startsWith('-') || w.t === '--') continue;
    if (/^--(write|fix)$|^-w$/.test(w.t)) return `${p} would rewrite files`;
    if (DEV_FILE_OPTION.test(w.t)) return `${p} ${w.t} names another output or config file`;
    if (!known.includes(name)) return `${p} ${name} is not an option the guard knows`;
  }
  return null;
}

/** @param {Cmd} cmd */
const isAssigningPrintf = (cmd) => cmd.program === 'printf' && cmd.args.some((w) => w.t === '-v');

/** @param {string | null} why */
const confirmed = (why) => (why === null ? null : `${why}: confirm`);

// Filters that only read in every form. They are on no other list: no reader of `.git`, not free for #35.
const FILTERS_THAT_READ = new Set(['cut', 'tr']);
// `sort` and `uniq` can write a file: only these options pass.
/** @type {Map<string, ListSpec>} */
const READ_ONLY_FORMS = new Map([
  ['sort', { flags: '-b -d -f -g -i -M -h -n -R -r -V -c -C -m -u -s -z', values: '-k -t' }],
  ['uniq', { flags: '-c -d -D -i -u -z', values: '-f -s -w' }],
]);

/** The question for a `sort` or `uniq` that is not surely read-only. @param {Cmd} cmd @param {Env} env @param {ListSpec} spec */
function listQuestion(cmd, env, spec) {
  const { program, args } = cmd;
  const shown = !isFed(cmd, env) && !args.some((w) => unreadable(w) || w.under === true);
  const read = shown ? readList(args, spec) : null;
  // A second file of `uniq` is the one it writes, and some systems read an option behind the first file as one.
  const [file, second] = read?.others ?? [];
  const single = second === undefined && (file === undefined || file === args.at(-1));
  if (read !== null && (program !== 'uniq' || single)) return null;
  return `${program} in this form can write a file, start a program or is not known to the guard: confirm`;
}

/**
 * `cut`, `tr`, `sort`, `uniq` and what only prints a version: the question, or null when it passes. undefined: another
 * command. By the bare name, since `./sort` is a program of its own. @param {Cmd} cmd @param {Env} env
 */
function harmlessQuestion(cmd, env) {
  // `npx` and `pnpx` can fetch a package of that name.
  if (env.fetched === true) return undefined;
  const p = cmd.program;
  if (cmd.head === p && FILTERS_THAT_READ.has(p)) return null;
  const spec = cmd.head === p ? READ_ONLY_FORMS.get(p) : undefined;
  if (spec !== undefined) return listQuestion(cmd, env, spec);
  return onlyTells(cmd, env) ? null : undefined;
}

/** @param {Cmd} cmd @param {Env} env @returns {string | null} the question for a command word that is not on the allow-list */
function notAllowed(cmd, env) {
  const p = cmd.program;
  if (isAssigningPrintf(cmd)) return 'printf -v assigns a variable: confirm';
  if (p === '' || PLAIN.has(p) || SMALL.has(p) || HANDLED.has(p) || STRICT_WRITERS.has(p)) return null;
  const harmless = harmlessQuestion(cmd, env);
  if (harmless !== undefined) return harmless;
  if (DEV_TOOLS.has(p)) return confirmed(devToolReason(p, cmd.args));
  if (p === 'node' || SHELLS.has(p)) {
    const why = confirmed(kitUpdateReason(cmd, env) ?? scriptReason(cmd, env));
    // The plan has its own rule, the whole line; the name of its script would ask again.
    return why ?? (showsKitPlan(env) ? null : scriptNameRule(cmd, env));
  }
  return `${p} is not on the guard's allow-list: confirm`;
}

/** A file itself: no link and no folder. @param {string} path */
const isPlainFile = (path) => orNull(() => lstatSync(path).isFile()) === true;

/**
 * The files of a `prettier --write` that names each of them: the line shows all words and the folder, every option is
 * known and each file is there. Otherwise null. `prettier` reads any other word as a pattern.
 * @param {Cmd} cmd @param {Env} env @returns {string[] | null}
 */
function namedWrites(cmd, env) {
  const { program, head, args } = cmd;
  if (program !== 'prettier' || head !== program || env.pnpx === true) return null;
  if (isFed(cmd, env) || env.unsureCwd === true) return null;
  if (args.some((w) => unreadable(w) || w.under === true)) return null;
  const dashes = args.findIndex((w) => w.t === '--');
  const front = dashes < 0 ? args : args.slice(0, dashes);
  const writes = (/** @type {Word} */ w) => w.t === '--write' || w.t === '-w';
  const options = front.filter((w) => w.t.startsWith('-'));
  const others = options.filter((w) => !writes(w));
  if (others.length === options.length || devToolReason(program, others) !== null) return null;
  const files = [...front.filter((w) => !w.t.startsWith('-')), ...(dashes < 0 ? [] : args.slice(dashes + 1))];
  const there = files.length > 0 && files.every((w) => isPlainFile(resolved(w.t, env).typed));
  return there ? files.map((w) => w.t) : null;
}

// Edit asks about these beside the guard, so a rewrite asks too: names with a dot, and the two files of the packages.
const ASKED_BY_EDIT = /(^|[/\\])(\.|(package\.json|pnpm-lock\.yaml)$)/i;

/** The path from the root by which a file is not freely rewritten: outside the worktree, or one of those. @param {string} text @param {Env} env */
function askedPath(text, env) {
  const { typed, real } = resolved(text, env);
  const root = realResolve(env.root);
  const path = [typed, ...real].find((p) => !within(p, root) || ASKED_BY_EDIT.test(relative(root, p)));
  return path === undefined ? null : printable(relative(root, path));
}

/** Each file is judged as Edit judges it; one that Edit passes may still ask. @param {string[]} files @param {Env} env @param {Out} out */
function checkRewrites(files, env, out) {
  for (const path of files) {
    /** @type {Out} */
    const edit = { deny: [], ask: [] };
    checkFileTool({ path, role: '' }, env, edit);
    out.deny.push(...edit.deny);
    out.ask.push(...edit.ask);
    const asked = edit.deny.length + edit.ask.length > 0 ? null : askedPath(path, env);
    if (asked !== null) out.ask.push(`prettier --write changes ${asked}, which Edit asks about too: confirm`);
  }
}

/** @param {Cmd} cmd @param {Env} env @param {Out} out */
function checkAllowed(cmd, env, out) {
  if (cmd.wrappers.some((w) => ['sudo', 'doas', 'busybox'].includes(w)))
    out.ask.push(`${cmd.wrappers.join(' ')} runs with other rights: confirm`);
  if (LATER_TEXT.has(cmd.program) && cmd.args.some((w) => RUNS_LATER.test(w.t)))
    return void out.deny.push(
      `${cmd.program} keeps a text that runs git, gh, a writer or a shell later: refused (#12)`,
    );
  if (LAUNCHERS.has(cmd.program)) {
    const plan = launcherPlan(cmd, env);
    // A launcher under `xargs` counts as a wrapper: what it starts gets the names.
    const pnpx = env.pnpx === true || cmd.program === 'pnpx';
    const fetched = pnpx || env.fetched === true || cmd.program === 'npx';
    const under = { ...env, fed: isFed(cmd, env), pnpx, fetched };
    // A question of the launcher stands next to what the command behind it gives.
    if (plan.ask !== undefined) out.ask.push(`${plan.ask}: confirm`);
    if (plan.inner !== undefined) return checkInner(plan.inner, under, out);
    if (plan.deny !== undefined) out.deny.push(plan.deny);
    return;
  }
  const files = namedWrites(cmd, env);
  if (files !== null) return checkRewrites(files, env, out);
  const question = notAllowed(cmd, env);
  if (question !== null) out.ask.push(question);
}

const TAR_RUNS =
  /^--(to-command|use-compress-program|checkpoint-action|info-script|new-volume-script)(=|$)|^-[a-zA-Z]*[IF]/;
const RSYNC_RUNS = /^--(rsh|rsync-path)(=|$)|^-[a-zA-Z]*e/;

/** Options of sed, tar, rsync and rg that start another program: sed `e` is refused, the rest asks or is refused by tool. @param {Cmd} cmd @param {Out} out */
function checkRunsProgram(cmd, out) {
  const a = cmd.args.map((w) => w.t);
  if (cmd.program === 'rg' && a.some((x) => RG_EXEC.test(x))) out.deny.push('rg --pre and -z start a program (#12)');
  if ((cmd.program === 'tar' || cmd.program === 'bsdtar') && a.some((x) => TAR_RUNS.test(x)))
    out.ask.push('a tar option that runs a program: confirm');
  if (cmd.program === 'rsync' && a.some((x) => RSYNC_RUNS.test(x)))
    out.ask.push('rsync -e and --rsync-path run a program: confirm');
  if (cmd.program !== 'sed') return;
  const sed = sedInfo(cmd.args);
  if (sed.exec) out.deny.push('a sed e command or e flag runs a shell command (#12)');
  else if (sed.unsure) out.ask.push('a sed script the guard cannot read to the end: confirm');
}

// Known wrong forms that have a right one (#36, spec guard-fewer-questions): the refusal names the right one.

/** The `--dir` and `-C` of `pnpm` in front of its first other word. @param {Word[]} args */
function pnpmFolders(args) {
  /** @type {{ option: string, folder: Word }[]} */
  const found = [];
  for (let i = 0; i < args.length && args[i]?.t.startsWith('-') === true; i += 1) {
    const w = args[i] ?? literal('');
    const attached = /^(--dir)=(.*)$|^(-C)(.+)$/s.exec(w.t);
    if (attached !== null)
      found.push({ option: attached[1] ?? attached[3] ?? '', folder: { ...w, t: attached[2] ?? attached[4] ?? '' } });
    else if (w.t === '--dir' || w.t === '-C') found.push({ option: w.t, folder: args[(i += 1)] ?? literal('') });
  }
  return found;
}

/** `pnpm --dir` with the folder it runs in anyway. @param {Cmd} cmd @param {Env} env */
function folderRoute(cmd, env) {
  if (cmd.program !== 'pnpm' || env.unsureCwd === true) return null;
  const found = pnpmFolders(cmd.args);
  const here = realResolve(env.cwd);
  // An option without a value names no folder.
  const same = found.every(
    ({ folder }) => folder.t !== '' && !filledLater(folder) && realResolve(resolve(env.cwd, folder.t)) === here,
  );
  const first = found[0]?.option;
  return first === undefined || !same ? null : `leave ${first} out: pnpm finds the package itself (#36)`;
}

/** Whether a `sed` option is `-i` or `-I`, also in a bundle, or a start of `--in-place`. @param {string} x */
const sedsInPlace = (x) =>
  x.startsWith('--') ? sedWord(x).split('=')[0] === '--in-place' : /^[iI]$/.test(x[sedValueAt(x)] ?? '');

/** The words of switches in front of the first word without a `-`. @param {Word[]} args */
function switches(args) {
  const end = args.findIndex((w) => !w.t.startsWith('-') || w.t === '-' || w.t === '--');
  return (end < 0 ? args : args.slice(0, end)).map((w) => w.t);
}

/** `sed` and `perl` that change a file in place. @param {Cmd} cmd */
function inPlaceRoute({ program, args }) {
  const sed = program === 'sed' && sedParts(args).options.some(sedsInPlace);
  const perl = program === 'perl' && switches(args).some((x) => /^-[0-9acflnpsw]*i/.test(x));
  if (!sed && !perl) return null;
  return `${program} changes a file from the command line here: use Edit, or Write for the whole file (#36)`;
}

const PYTHON = /^python(\d+(\.\d+)*)?$/;
// The switches of `python` that take no value.
const PYTHON_SWITCH = /^-[bBdEhiIOPqRsStuvVx]+$/;
const PYTHON_TEXT_SWITCH = /^-[bBdEhiIOPqRsStuvVx]*c/;

/** `python -c`, and a script from a here-document. A launcher hands its input on. @param {Cmd} cmd @param {Env} env */
function pythonRoute(cmd, env) {
  const { program, args } = LAUNCHERS.has(cmd.program) ? behindLaunchers(cmd, env) : cmd;
  if (!PYTHON.test(program)) return null;
  const fedText = cmd.redirects.some(({ op }) => op.startsWith('<<'));
  const front = switches(args);
  const script = args[front.length]?.t ?? '-';
  const inCommand = front.some((x) => PYTHON_TEXT_SWITCH.test(x));
  if (!inCommand && !(fedText && script === '-' && front.every((x) => PYTHON_SWITCH.test(x)))) return null;
  return 'python with its script in the command: change a file with Edit or Write, read one with cat, sed -n or grep, compute with node and a script under scripts/ (#36)';
}

/** @param {Cmd} cmd @param {Env} env @param {Out} out */
function checkRoutes(cmd, env, out) {
  for (const why of [folderRoute(cmd, env), inPlaceRoute(cmd), pythonRoute(cmd, env)])
    if (why !== null) out.deny.push(why);
}

/** @param {Cmd} cmd @param {Env} env @param {Out} out */
function checkCommand(cmd, env, out) {
  if (cmd.bad !== null) return void out.deny.push(`unparsable command, refused: ${cmd.bad} (#12)`);
  checkRoutes(cmd, env, out);
  checkEnv(cmd, out);
  checkStrict(cmd, out);
  if (runsLesson(cmd)) out.deny.push(LESSON_TEXT);
  checkSecrets(cmd, out);
  checkLeaks(cmd, out);
  checkGhUse(cmd, env, out);
  checkIndirect(cmd, env, out);
  checkRunsProgram(cmd, out);
  checkAllowed(cmd, env, out);
  checkRulesetScript(cmd, env, out);
  const where = cmd.program === 'git' ? gitEnv(cmd, env, out) : env;
  if (cmd.program === 'git') checkGit(cmd, where, out);
  checkWrites(cmd, where, out);
  hookStartRule(cmd, { env, where }, out);
}

/** Why a command line counts as shell control flow or a builtin that hides what runs. @param {{ cmds: Cmd[], opaque: string[] }} parsed */
function opaqueMarks(parsed) {
  const marks = [...parsed.opaque];
  for (const c of parsed.cmds) {
    marks.push(...c.keywords);
    if (OPAQUE.has(c.program) || isAssigningPrintf(c)) marks.push(c.program);
  }
  return [...new Set(marks)];
}

/** @param {Cmd} c */
function isRisky(c) {
  const p = c.program;
  const programs = c.bad !== null || p === 'git' || isGh(p) || p === 'find' || LAUNCHERS.has(p) || SHELLS.has(p);
  return programs || STRICT_WRITERS.has(p) || c.wrappers.length + c.assigns.length + c.outs.length > 0;
}

const LOOPS = new Set(['for', 'while', 'until']);

/** Control flow and assigning builtins (`!`, `{`, `((`, `read`, `trap`, `set`) ask; next to git, gh or a writer they are refused, and a loop is refused anywhere. @param {{ cmds: Cmd[], opaque: string[] }} parsed @param {Out} out */
function checkOpaque(parsed, out) {
  const marks = opaqueMarks(parsed);
  if (marks.length === 0) return;
  if (parsed.cmds.some(isRisky))
    out.deny.push(
      `${marks.join(', ')} next to git, gh, a writer or a launcher is refused: one simple command per call (#12)`,
    );
  else if (parsed.cmds.some((c) => c.keywords.some((word) => LOOPS.has(word))))
    out.deny.push(
      'a loop hides what runs: write the commands out, name all files in one command, or wait with one sleep per call (#36)',
    );
  else out.ask.push(`${marks.join(', ')} hides what runs: confirm`);
}

// ---------------------------------------------------------------------------------------------------------------
// 6c. A lesson for the kit (#34, spec app-lessons): `pnpm issue:lesson` in exactly its three forms, from the main
// session, and no other write to an issue or a comment in the kit of the birth card.

const LESSON_TEXT =
  'a lesson goes only from the main session, alone in one call, as exactly `pnpm issue:lesson create .pr-text/<title> .pr-text/<body> --opens-app=no`, `… comment <nr> .pr-text/<body> --opens-app=no` or `… update <nr> .pr-text/<title> .pr-text/<body> --opens-app=no`. The last word answers: does this open a running app or its data? Then it is yes, and only the owner hears it (#34)';
const LESSON_FILE = String.raw`\.pr-text/[A-Za-z0-9][A-Za-z0-9._-]*`;
const LESSON_NUMBER = String.raw`[1-9]\d{0,9}`;
const LESSON_COMMAND = new RegExp(
  `^pnpm issue:(lesson|leerpunt) (?:create ${LESSON_FILE} ${LESSON_FILE}|comment ${LESSON_NUMBER} ${LESSON_FILE}|` +
    `update ${LESSON_NUMBER} ${LESSON_FILE} ${LESSON_FILE}) --opens-app=(?:no|yes)$`,
);
const LESSON_SCRIPT = 'app-lesson.mjs';
const LESSON_NAME = 'issue:lesson';
// The old name stays the lesson command until phase 9: a session that runs during an update has the old settings.
const LESSON_NAMES = [LESSON_NAME, 'issue:leerpunt'];
const PACKAGE_RUNNERS = new Set([...LAUNCHERS, 'corepack']);
// The options by which `node` loads a file next to its program: with the value attached, or in the next word.
const NODE_LOADS_WITH = /^--(?:import|require|loader|experimental-loader)=(.*)$/s;
const NODE_LOADS = /^(-r|--require|--import|--loader|--experimental-loader)$/;
// Options of `node` whose value is the next word and no file that it runs.
const NODE_VALUES = /^(-C|--conditions|--env-file|--env-file-if-exists|--watch-path|--title|--input-type)$/;
const SCRIPT_WORD = /^[^-].*\.([mc]?js|ts|sh)$/i;
// The options of `pnpm` whose value is the next word, and the words that can stand in front of a script name.
const PNPM_VALUES =
  /^(-C|-F|--dir|--filter|--filter-prod|--reporter|--loglevel|--workspace-concurrency|--resume-from)$/;
const PNPM_BEFORE = new Set(['run', 'run-script', 'recursive', 'multi', 'm']);
/** The name of the lesson script, without regard to case. @param {string} word */
const isLessonName = (word) => LESSON_NAMES.includes(word.toLowerCase());

/** The exact command: refused in a role, and asked when what it starts is not of the kit. @param {{ role: string, name: string | undefined }} by @param {Env} env @param {Out} out */
function lessonCommandRule({ role, name }, env, out) {
  if (role !== '') return void out.deny.push(LESSON_TEXT);
  // The kit has no script under the old name, so what it would start is never of the kit.
  if (`issue:${name ?? ''}` !== LESSON_NAME || env.lesson?.().unchanged !== true)
    out.ask.push(
      'pnpm issue:lesson runs outside the sandbox, and a file it starts is not that of origin/main: confirm (#34)',
    );
}

/** The files a `node` command loads, and its program: the first script that is not the value of a loading option. @param {string[]} words */
function nodeFiles(words) {
  /** @type {string[]} */
  const loaded = [];
  for (let i = 0; i < words.length; i += 1) {
    const word = words[i] ?? '';
    const attached = NODE_LOADS_WITH.exec(word)?.[1];
    if (attached !== undefined) loaded.push(attached);
    else if (NODE_LOADS.test(word)) {
      i += 1;
      loaded.push(words[i] ?? '');
    } else if (NODE_VALUES.test(word)) i += 1;
    else if (SCRIPT_WORD.test(word)) return { loaded, program: word };
  }
  return { loaded, program: undefined };
}

/** `node` or a shell that runs or loads the lesson command; a check of its syntax does not run the program. @param {Cmd} cmd */
function scriptsLesson(cmd) {
  const words = cmd.args.map((w) => w.t);
  const node = cmd.program === 'node';
  const runs = (/** @type {string} */ w, /** @type {number} */ i) =>
    (w.startsWith('--run=') && isLessonName(w.slice(6))) || (w === '--run' && isLessonName(words[i + 1] ?? ''));
  if (node && words.some(runs)) return true;
  const { loaded, program } = node ? nodeFiles(words) : { loaded: [], program: words.find((w) => SCRIPT_WORD.test(w)) };
  const checked = node && words.includes('--check');
  const files = [...loaded, ...(checked ? [] : [program ?? ''])];
  return files.some((file) => basename(file).toLowerCase() === LESSON_SCRIPT);
}

/** The script that a `pnpm` command names, behind its options. @param {Word[]} args */
function pnpmScript(args) {
  for (let i = 0; i < args.length; i += 1) {
    const word = args[i]?.t ?? '';
    if (PNPM_VALUES.test(word)) i += 1;
    else if (!word.startsWith('-') && !PNPM_BEFORE.has(word)) return args[i];
  }
  return undefined;
}

/** `pnpm run /…/` runs every script the pattern selects: whether that is the lesson command, or cannot be read. @param {Cmd} cmd */
function selectsLesson(cmd) {
  if (cmd.program !== 'pnpm') return false;
  const script = pnpmScript(cmd.args);
  const pattern = patternIn(script);
  if (script === undefined || pattern === undefined) return false;
  return Boolean(script.dollar) || Boolean(script.glob) || LESSON_NAMES.some((name) => canFit(pattern, name));
}

/** Whether a command runs the lesson script in any way. @param {Cmd} cmd */
function runsLesson(cmd) {
  if (cmd.program === LESSON_SCRIPT) return true;
  if (cmd.program === 'node' || SHELLS.has(cmd.program)) return scriptsLesson(cmd);
  return PACKAGE_RUNNERS.has(cmd.program) && (cmd.args.some((w) => isLessonName(w.t)) || selectsLesson(cmd));
}

/** Whether `owner/repo` is a kit; a placeholder of `gh api` on one side counts as that side. @param {string} repo @param {string[]} kits */
function isKit(repo, kits) {
  const [owner = '', name = ''] = repo.toLowerCase().split('/');
  const open = (/** @type {string} */ part) => FILLED_PART.test(part);
  if (open(owner) && open(name)) return false;
  return kits.some((kit) => {
    const [kitOwner, kitName] = kit.toLowerCase().split('/');
    return (open(owner) || owner === kitOwner) && (open(name) || name === kitName);
  });
}

// Under a repository: an issue, or a comment on anything.
const API_ISSUE = /^(?:(?:issues|comments)(?:\/|$)|(?:pulls|commits)\/(?:[^/]+\/)*(?:comments|replies)(?:\/|$))/;
// What `gh api` fills in from the repository it works on.
const FILLED_PART = /^(\{(owner|repo)\}|:(owner|repo))$/;

/**
 * Whether what `gh` picks for a command that names no repository can be a kit: `GH_REPO` of the line or of the session,
 * else every remote of the folder, which also counts when it cannot be read. `hit` says it of one `owner/repo`.
 * @param {Env} env @param {LessonEnv} lesson @param {(repo: string) => boolean} hit
 */
function defaultIsKit(env, lesson, hit) {
  const isHit = (/** @type {string} */ value) => /[$`]/.test(value) || reposIn(value).some(hit);
  if (env.line?.assigned.some(isHit) === true) return true;
  const named = env.noRepo === true ? '' : env.line?.exported || lesson.ghRepo;
  if (named) return isHit(named);
  if (env.unrooted === true || env.unsureCwd === true) return true;
  const remotes = lesson.remotes(env.cwd);
  return remotes.length === 0 || remotes.some((url) => reposIn(url).some(hit));
}

// In front of a path: a scheme and a user, then a host of GitHub with a port; `api.` puts `repos/` behind it.
const ADDRESS_START = /^(?:[a-z][a-z0-9+.-]*:\/\/)?(?:[^/@\s]*@)?/i;
const GITHUB_HOST = /^(?:(?:www|ssh)\.)?github\.com(?::\d+)?[/:]|^api\.github\.com(?::\d+)?\/(?:repos\/)?/i;
// A word that is an address on GitHub, in any of those forms.
const GITHUB_ADDRESS = /^(?:[a-z][a-z0-9+.-]*:\/\/)?(?:[^/@\s]*@)?(?:(?:www|ssh)\.)?github\.com(?::\d+)?[/:]/i;

/**
 * The `owner/repo` that a name or an address can mean, in every form that `gh` takes: the first two parts behind the
 * host, and the last two, whatever the host or a proxy path.
 * @param {string} address
 */
function reposIn(address) {
  const path = address
    .replace(ADDRESS_START, '')
    .replace(GITHUB_HOST, '')
    .replace(/[?#].*$/s, '');
  const parts = path
    .split(/[/:\\]/)
    .filter((part) => part !== '')
    .map((part) => part.replace(/\.git$/i, ''));
  return [`${parts[0] ?? ''}/${parts[1] ?? ''}`, `${parts.at(-2) ?? ''}/${parts.at(-1) ?? ''}`];
}

/** A writing `gh api` call to an issue or a comment in a kit; by the number of a repository it can be any. @param {Word[]} words `api` first @param {{ env: Env, lesson: LessonEnv }} at */
function apiWritesKit(words, { env, lesson }) {
  const { options, endpoint } = apiRead(words.slice(1));
  const method = options.findLast((o) => o.name === 'method')?.value;
  const writes = method === undefined ? options.some((o) => BODY_FIELDS.has(o.name)) : method.toUpperCase() !== 'GET';
  if (!writes || endpoint === undefined) return false;
  const parts = apiEndpoint(endpoint.t).split('/');
  if (parts[0] === 'repositories') return API_ISSUE.test(parts.slice(2).join('/'));
  if (parts[0] !== 'repos' || !API_ISSUE.test(parts.slice(3).join('/'))) return false;
  const [owner = '', name = ''] = parts.slice(1, 3);
  if (isKit(`${owner}/${name}`, lesson.kits)) return true;
  if (!FILLED_PART.test(owner) && !FILLED_PART.test(name)) return false;
  return defaultIsKit(env, lesson, (repo) => isKit(repo, lesson.kits));
}

const ISSUE_WRITES = new Set(
  'create new comment edit close reopen transfer delete lock unlock pin unpin develop'.split(' '),
);
// The options of `gh issue` whose value is a text of the user, not a repository.
const ISSUE_TEXTS = /^(--(body|body-file|title|comment|reason|assignee|milestone|project|template)|-[bFtcrampT])$/;

/** Whether the next word is the text of this option, also as the last letter of a bundle (`-dc`). @param {string} option */
const takesText = (option) =>
  ISSUE_TEXTS.test(option) ||
  (/^-[a-zA-Z]{2,}$/.test(option) &&
    shortFlags(option, 'bFtcrampTR').length === option.length - 2 &&
    !option.endsWith('R'));

/** The value of `-R` or `--repo` in this word, or null. @param {string} a @param {string} next */
function repoOption(a, next) {
  const long = /^--repo(?:=(.*))?$/.exec(a);
  if (long !== null) return long[1] ?? next;
  const at = shortFlags(a, 'RbFtcramp').length + 1;
  return a.startsWith('-') && a[at] === 'R' ? a.slice(at + 1).replace(/^=/, '') || next : null;
}

/** The words that name a repository: of `-R`, an address as argument and, for a transfer, the destination. @param {Word[]} words @param {boolean} transfer */
function namedRepositories(words, transfer) {
  /** @type {Word[]} */
  const named = [];
  for (const [i, word] of words.entries()) {
    const before = words[i - 1]?.t ?? '';
    const option = repoOption(word.t, words[i + 1]?.t ?? '');
    if (option !== null) named.push({ ...word, t: option, dollar: word.dollar || words[i + 1]?.dollar === true });
    else if (word.t.startsWith('-') || takesText(before) || repoOption(before, '') === '') continue;
    else if (GITHUB_ADDRESS.test(word.t) || (transfer && word.t.includes('/'))) named.push(word);
  }
  return named;
}

/** Whether `gh pr close` or `reopen` leaves a comment: `-c`, `--comment`, alone or bundled. @param {string[]} words */
const hasComment = (words) =>
  words.some((w) => /^--comment(=|$)/.test(w) || (/^-[^-]/.test(w) && w[shortFlags(w, 'Rc').length + 1] === 'c'));

/** What a `gh issue` or `gh pr` command writes to an issue or a comment: its action, or null. @param {Word[]} words words after `gh` */
function issueWrite(words) {
  const a = words.map((w) => w.t);
  const [group = '', action = ''] = ghCommandWords(a);
  const plain = a.filter((t) => !t.startsWith('-'));
  const groups = [group, plain[0]];
  const actions = [action, plain[1] ?? ''];
  const found = actions.find((x) => ISSUE_WRITES.has(x));
  if (groups.includes('issue') && found !== undefined) return actions.includes('transfer') ? 'transfer' : found;
  if (!groups.includes('pr')) return null;
  if (actions.includes('comment')) return 'comment';
  return (actions.includes('close') || actions.includes('reopen')) && hasComment(a) ? 'comment' : null;
}

/** Whether the command says which repository it writes to; the destination of a transfer does not. @param {Word[]} words @param {string} action */
function namesSource(words, action) {
  if (action !== 'transfer') return namedRepositories(words, false).some((w) => w.t !== '');
  const a = words.map((w) => w.t);
  const option = a.some((x, i) => (repoOption(x, a[i + 1] ?? '') ?? '') !== '');
  return option || GITHUB_ADDRESS.test(a[a.indexOf('transfer') + 1] ?? '');
}

/** A writing `gh issue` or commenting `gh pr` command on a kit; a repository in a variable can be it. @param {Word[]} words words after `gh` @param {{ env: Env, lesson: LessonEnv }} at */
function issueWritesKit(words, { env, lesson }) {
  const action = issueWrite(words);
  if (action === null) return false;
  const hit = (/** @type {string} */ repo) => isKit(repo, lesson.kits);
  const named = namedRepositories(words, action === 'transfer');
  if (named.some((w) => w.dollar || w.glob || reposIn(w.t).some(hit))) return true;
  return !namesSource(words, action) && defaultIsKit(env, lesson, hit);
}

/** #34 for `gh`, also behind a launcher. @param {Word[]} words words after `gh` @param {Env} env @param {Out} out */
function lessonWriteRule(words, env, out) {
  const a = words.map((w) => w.t);
  const api = a.indexOf('api');
  if (!a.some((x) => x === 'issue' || x === 'pr' || x === 'api')) return;
  const lesson = env.lesson?.();
  if (lesson === undefined || lesson.kits.length === 0) return;
  const at = { env, lesson };
  if (issueWritesKit(words, at) || (api >= 0 && apiWritesKit(words.slice(api), at))) out.deny.push(LESSON_TEXT);
}

// The options by which a launcher runs its command in another folder.
const FOLDER_OPTION = /^(-C|--dir|--cwd|--prefix|--chdir)(=|$)|^-C./;

/** The environment of one `gh` command: `GH_REPO` in front of it counts, and a launcher can change the folder. @param {Cmd} cmd @param {Env} env @returns {Env} */
function ghEnv(cmd, env) {
  const own = cmd.assigns.findLast((a) => a.name === 'GH_REPO')?.value;
  const line = own ? { exported: own, assigned: env.line?.assigned ?? [] } : env.line;
  const noRepo = !own && cmd.emptied === true;
  const moved = !isGh(cmd.program) && cmd.args.some((w) => FOLDER_OPTION.test(w.t));
  return { ...env, line, noRepo, unsureCwd: env.unsureCwd === true || moved };
}

/** `GH_REPO` after this command of the line. @param {LineRepo} line @param {Cmd} cmd @returns {LineRepo} */
function afterLine(line, cmd) {
  const set = SETTERS.includes(cmd.program)
    ? cmd.args.flatMap((w) => (w.t.startsWith('GH_REPO=') ? [w.t.slice('GH_REPO='.length)] : []))
    : [];
  const alone = cmd.program === '' ? cmd.assigns.filter((a) => a.name === 'GH_REPO').map((a) => a.value) : [];
  // In a subshell, a pipe or the background it does not reach a later command for certain.
  const stays = cmd.program === 'export' && cmd.depth === 0 && !['|', '&'].includes(cmd.sep);
  return {
    exported: stays ? (set.at(-1) ?? line.exported) : line.exported,
    assigned: [...line.assigned, ...alone, ...(stays ? [] : set)],
  };
}

// The fields of an MCP call that can name the repository; an `owner` next to them goes with a name without one.
const MCP_REPO_KEYS = ['repository', 'repo', 'repo_full_name', 'repository_full_name', 'full_name'];
MCP_REPO_KEYS.push('repository_url', 'url', 'issue_url');
/** @typedef {{ repos: string[], bare: string[] }} Named addresses with an owner, and names without one */

/** A field that holds a name: the text itself, or the `login` or `name` of an object. @param {unknown} value */
function nameIn(value) {
  if (typeof value === 'string') return value;
  const object = asRecord(value) ?? {};
  return str(object, 'login') || str(object, 'name');
}

/** @param {Named} found @param {string} owner @param {string} name */
function addName(found, owner, name) {
  if (name === '') return;
  if (name.includes('/')) found.repos.push(...reposIn(name));
  else if (owner === '') found.bare.push(name);
  else found.repos.push(`${owner}/${name}`);
}

/** What the fields of an MCP call say of the repository, also inside an object. @param {Record<string, unknown>} input */
function mcpRepositories(input) {
  /** @type {Named} */
  const found = { repos: [], bare: [] };
  const owner = nameIn(input['owner']);
  for (const key of MCP_REPO_KEYS) {
    const object = asRecord(input[key]);
    if (object === null) addName(found, owner, nameIn(input[key]));
    else {
      const inner = nameIn(object['owner']) || owner;
      addName(found, inner, str(object, 'name') || str(object, 'repo'));
      addName(found, inner, str(object, 'full_name') || str(object, 'nameWithOwner'));
    }
  }
  return found;
}

/**
 * An MCP tool that creates or changes an issue or a comment in a kit (#34). A server with `github` in its name writes
 * there, so a repository that cannot be read from its fields is refused too.
 * @param {{ tool: string, input: Record<string, unknown> }} call @param {Env} env @param {Out} out
 */
function lessonMcpRule({ tool, input }, env, out) {
  const words = mcpName(tool).split(/[_-]+/);
  const about = words.some((w) => /^(issues?|comments?|repl(y|ies))$/.test(w));
  const writes = words.some((w) => MCP_OTHER_WRITES.has(w) || MCP_ONLY_WRITES.has(w) || w === 'reply');
  if (!about || (!writes && words.some((w) => MCP_READ.has(w)))) return;
  const kits = env.lesson?.().kits ?? [];
  if (kits.length === 0) return;
  const { repos, bare } = mcpRepositories(input);
  const kitNames = kits.map((kit) => kit.split('/')[1]?.toLowerCase());
  const hit = repos.some((repo) => isKit(repo, kits)) || bare.some((name) => kitNames.includes(name.toLowerCase()));
  const unread = repos.length === 0 && /github/i.test(tool.split('__')[1] ?? '');
  if (hit || unread) out.deny.push(LESSON_TEXT);
}

// What `pnpm` or `mise` reads to start other code: the list of the kit's own script (MERGE_FILES), for an app.
const START_FILES = [
  ...['pnpm-workspace.yaml', '.npmrc', '.pnpmfile.cjs', '.pnpmfile.mjs', '.pnp.cjs'],
  ...['mise.toml', 'mise*.toml', '.mise*.toml', '.tool-versions', '.config/mise*.toml', 'mise/*.toml'],
  ...['mise/conf.d', '.mise/*.toml', '.mise/conf.d', '.config/mise/*.toml', '.config/mise/conf.d'],
];
// Programs that a file in `node_modules/.bin` would replace for everything that `pnpm` starts.
const BIN_PROGRAMS = ['gh', 'git', 'node', 'sh', 'bash'].map((name) => `node_modules/.bin/${name}`);
const LESSON_SCRIPTS = ['app-lesson.mjs', 'lesson-lint.mjs', 'kit-card.mjs'].map((name) => `scripts/kit/${name}`);

/** Whether a read failed only because there is nothing there. @param {unknown} error */
const isAbsent = (error) =>
  error instanceof Error && 'code' in error && ['ENOENT', 'ENOTDIR'].includes(String(error.code));

/** Every file at or under `path` of the root that exists; throws when it cannot be read. @param {string} root @param {string} path @returns {string[]} */
function filesUnder(root, path) {
  const full = join(root, path);
  try {
    if (!statSync(full).isDirectory()) return [path];
    return readdirSync(full).flatMap((name) => filesUnder(root, `${path}/${name}`));
  } catch (error) {
    if (isAbsent(error)) return [];
    throw error;
  }
}

/** Whether a path is one of the start files, or lies under one. @param {string} path */
function isStartFile(path) {
  const parts = path.split('/');
  return parts.some((_, i) => {
    const head = parts.slice(0, i + 1).join('/');
    return START_FILES.some((p) => posix.dirname(p) === posix.dirname(head) && globRegex(p).test(head));
  });
}

/** The names in a folder; none when there is no folder. @param {string} dir @returns {string[]} */
function namesIn(dir) {
  try {
    return readdirSync(dir);
  } catch (error) {
    if (isAbsent(error)) return [];
    throw error;
  }
}

/** The start files of the worktree, also those that git ignores. @param {string} root @param {string[]} [patterns] */
function startFilesOf(root, patterns = START_FILES) {
  return patterns.flatMap((pattern) => {
    const dir = posix.dirname(pattern);
    const name = globRegex(posix.basename(pattern));
    return namesIn(join(root, dir))
      .filter((entry) => name.test(entry))
      .flatMap((entry) => filesUnder(root, posix.join(dir, entry)));
  });
}

/** The bytes of a regular file that is no link, asked and read from one descriptor; otherwise null. @param {string} full */
function plainBytes(full) {
  const fd = openSync(full, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    return fstatSync(fd).isFile() ? readFileSync(fd) : null;
  } finally {
    closeSync(fd);
  }
}

/** A regular file, reached through no link, with the bytes of origin/main. @param {string} root @param {string} file @param {(args: string[]) => Buffer | null} git */
function asOnMain(root, file, git) {
  const full = join(root, file);
  const there = git(['cat-file', 'blob', `refs/remotes/origin/main:${file}`]);
  try {
    const here = plainBytes(full);
    return there !== null && here?.equals(there) === true && realpathSync(full) === join(realpathSync(root), file);
  } catch {
    return false;
  }
}

/** The only script of package.json that names the lesson command is that of the kit. @param {string} root */
function kitScriptOnly(root) {
  try {
    const manifest = asRecord(JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')));
    const scripts = asRecord(manifest?.['scripts']) ?? {};
    const named = Object.keys(scripts).filter((name) => LESSON_NAMES.some((lesson) => name.includes(lesson)));
    return named.join() === LESSON_NAME && scripts[LESSON_NAME] === 'node scripts/kit/app-lesson.mjs';
  } catch {
    return false;
  }
}

/** Whether `pnpm issue:lesson` from here starts only what origin/main has. @param {{ root: string, cwd: string }} at @param {(args: string[]) => Buffer | null} git */
function lessonUnchanged({ root, cwd }, git) {
  // From a folder below, `pnpm` and `mise` read other files than these.
  if (realResolve(cwd) !== realResolve(root)) return false;
  const listed = git(['ls-tree', '-r', '-z', '--full-tree', '--name-only', 'refs/remotes/origin/main']);
  if (listed === null || !kitScriptOnly(root)) return false;
  if (BIN_PROGRAMS.some((path) => existsSync(join(root, path)))) return false;
  const own = orNull(() => startFilesOf(root));
  if (own === null) return false;
  const start = [...listed.toString('utf8').split('\0').filter(isStartFile), ...own];
  return [...LESSON_SCRIPTS, ...new Set(start)].every((file) => asOnMain(root, file, git));
}

/** The kit repositories of the birth card, of the worktree and of origin/main. @param {string} root @param {(args: string[]) => Buffer | null} git */
function cardKits(root, git) {
  const texts = [git(['cat-file', 'blob', 'refs/remotes/origin/main:.kit/owned.json'])?.toString('utf8') ?? null];
  try {
    texts.push(readFileSync(join(root, '.kit/owned.json'), 'utf8'));
  } catch {
    // No card in the worktree: that of origin/main counts.
  }
  return texts.flatMap((text) => {
    try {
      const kit = asRecord(JSON.parse(text ?? 'null'))?.['kit'];
      return typeof kit === 'string' && /^[\w-]+\/[\w.-]+$/.test(kit) ? [kit] : [];
    } catch {
      return [];
    }
  });
}

/** Git in a folder, its output as bytes, or null; `input` goes to its standard input. @param {string} dir @param {NodeJS.ProcessEnv} env */
const bytesIn =
  (dir, env) =>
  (/** @type {string[]} */ args, /** @type {string} */ input = '') => {
    try {
      return execFileSync('git', ['-C', dir, '-c', 'core.fsmonitor=false', ...args], {
        env,
        input,
        stdio: ['pipe', 'pipe', 'ignore'],
        maxBuffer: 64 * 1024 * 1024,
      });
    } catch {
      return null;
    }
  };

/** The kits of the birth card of the checkout in which this guard stands, whatever folder the session is in. */
function guardKits() {
  const env = withoutGitVariables();
  const top = gitIn(dirname(fileURLToPath(import.meta.url)), ['rev-parse', '--show-toplevel'], env);
  return top === null ? [] : cardKits(top, bytesIn(top, env));
}

/**
 * The addresses of the remotes of a folder, as written and as git rewrites them, and the repository that
 * `gh repo set-default` noted. None means that they cannot be read.
 * @param {string} dir
 */
function remotesOf(dir) {
  const written = gitIn(dir, ['config', '--get-regexp', '^remote\\..*\\.(url|pushurl|gh-resolved)$']) ?? '';
  const used = gitIn(dir, ['remote', '-v']) ?? '';
  return [
    ...written.split('\n').map((line) => line.slice(line.indexOf(' ') + 1)),
    ...used.split('\n').map((line) => (line.split('\t')[1] ?? '').replace(/ \((fetch|push)\).*$/, '')),
  ].filter((url) => url.includes('/'));
}

/** Every answer is computed only when a rule asks. @param {{ root: string, cwd: string }} at @returns {LessonEnv} */
function realLesson(at) {
  const git = bytesIn(at.root, process.env);
  const kits = once(() => [...new Set([...cardKits(at.root, git), ...guardKits()])]);
  return {
    get unchanged() {
      return lessonUnchanged(at, git);
    },
    get kits() {
      return kits();
    },
    remotes: remotesOf,
    ghRepo: process.env['GH_REPO'],
  };
}

// ---------------------------------------------------------------------------------------------------------------
// 6d. What a commit or push starts (#35, spec starter-guard-commands): the files behind the git hooks of lefthook.yml.
// Both versions, in the worktree and in the index, have to be those of origin/main or those of the merge-base with it.

const HOOK_PLACES = [
  ...['lefthook.*', '.lefthook.*', 'lefthook-local.*', '.lefthook-local.*'],
  ...['.config/lefthook.*', '.config/lefthook-local.*', ...START_FILES],
  ...['commit-msg.mjs', 'main-achterstand.mjs', 'betterleaks.toml'].map((name) => `scripts/kit/${name}`),
  ...['rails/eslint/klassen-kit.mjs', 'rails/eslint/file-system-race.mjs', ...BIN_PROGRAMS],
];
// One pattern for all places and what lies under them: every path of the repository is tried.
const HOOK_PLACE = new RegExp(`^(?:${HOOK_PLACES.map((place) => globSource(place)).join('|')})(?:/|$)`, 'i');
// ESLint and Prettier look from the checked file upwards, so these names count in every folder.
const EVERY_FOLDER =
  /(?:^|\/)(?:eslint\.config\.[cm]?[jt]s|\.prettierrc(?:\.(?:json5?|ya?ml|toml|[cm]?[jt]s))?|prettier\.config\.[cm]?[jt]s|package\.(?:yaml|json))$/i;
const HOOK_SCRIPTS = ['lint', 'typecheck', 'test:unit'].flatMap((name) => [`pre${name}`, name, `post${name}`]);
/** @param {string} path */
const isHookFile = (path) => HOOK_PLACE.test(path) || EVERY_FOLDER.test(path);

/**
 * What one version of the list holds, by path or by path and part of `package.json`. null: no regular file, so equal to
 * nothing. @typedef {Map<string, string | null>} HookState
 */
/** @typedef {(args: string[], input?: string) => Buffer | null} GitBytes */

/** What a file of the list adds to its version: its bytes, or of a `package.json` only the values that the hooks use. @param {string} path @param {Buffer | null} bytes @returns {[string, string | null][]} */
function hookFacts(path, bytes) {
  if (bytes === null || BIN_PROGRAMS.includes(path.toLowerCase())) return [[path, null]];
  const manifest = !HOOK_PLACE.test(path) && /(^|\/)package\.json$/i.test(path) ? manifestOf(bytes) : null;
  if (manifest === null) return [[path, bytes.toString('latin1')]];
  const scripts = path.includes('/') ? {} : (asRecord(manifest['scripts']) ?? {});
  const kept = HOOK_SCRIPTS.filter((name) => Object.hasOwn(scripts, name));
  return [
    ...(Object.hasOwn(manifest, 'prettier') ? [part(path, 'prettier', manifest['prettier'])] : []),
    ...kept.map((name) => part(path, `script ${name}`, scripts[name])),
  ];
}

/** @param {string} path @param {string} name @param {unknown} value @returns {[string, string]} */
const part = (path, name, value) => [`${path}\0${name}`, JSON.stringify(value)];

/** A text as a JSON object, or null. @param {Buffer} bytes */
function manifestOf(bytes) {
  try {
    return asRecord(JSON.parse(bytes.toString('utf8')));
  } catch {
    return null;
  }
}

/** A file of the worktree: undefined when it is not there, null when it is no regular file or lies behind a link. @param {string} root @param {string} path */
function worktreeBytes(root, path) {
  const full = join(root, path);
  try {
    if (!lstatSync(full).isFile()) return null;
  } catch (error) {
    if (isAbsent(error)) return undefined;
    throw error;
  }
  return realpathSync(full) === join(realpathSync(root), path) ? plainBytes(full) : null;
}

/** What git lists, one text per entry. @param {GitBytes} git @param {string[]} args */
function listedBy(git, args) {
  const listed = git(args);
  if (listed === null) throw new Error(`git ${args[0]} gave no list`);
  return listed.toString('utf8').split('\0');
}

/** The paths of the list that git knows in the worktree: tracked, untracked and ignored. @param {GitBytes} git */
function listedHookFiles(git) {
  // Under node_modules only what git tracks counts.
  return listedBy(git, ['ls-files', '-z', '-c', '-o', '-x', 'node_modules']).filter(isHookFile);
}

// `<mode> blob <id>` of a tree or `<mode> <id> 0` of the index: a regular file, in the index a merged one.
const REGULAR = /^100\d{3} (?:blob )?([0-9a-f]+)(?: 0)?\t/;

/** The list in a tree or in the index: path and blob, null for what is no regular file or not merged. @param {GitBytes} git @param {string[]} args @returns {[string, string | null][]} */
function hookEntries(git, args) {
  return listedBy(git, args).flatMap((line) => {
    const path = line.slice(line.indexOf('\t') + 1);
    return isHookFile(path) ? [[path, REGULAR.exec(line)?.[1] ?? null]] : [];
  });
}

/** The blobs by id. Git gets ids only: a path can hold a line break. @param {GitBytes} git @param {string[]} ids */
function blobsOf(git, ids) {
  const out = git(['cat-file', '--batch'], ids.map((id) => `${id}\n`).join(''));
  if (out === null) throw new Error('git gave no blobs');
  /** @type {Map<string, Buffer>} */
  const blobs = new Map();
  let at = 0;
  for (const id of ids) {
    const start = out.indexOf('\n', at) + 1;
    const [name, type, size] = out.toString('latin1', at, start).trim().split(' ');
    at = start + Number(size) + 1;
    if (name !== id || type !== 'blob' || at > out.length) throw new Error(`git cannot read ${id}`);
    blobs.set(id, out.subarray(start, at - 1));
  }
  return blobs;
}

/** The keys in which two versions differ. A `package.json` that differs as a whole is named once, without its parts. @param {HookState} here @param {HookState} trusted */
function differing(here, trusted) {
  const keys = [...new Set([...here.keys(), ...trusted.keys()])].filter((key) => {
    const value = here.get(key);
    return value === null || value !== trusted.get(key);
  });
  return keys.filter((key) => !key.includes('\0') || !keys.includes(key.split('\0')[0] ?? ''));
}

/** A name of the repository as it can stand in a message. @param {string} text */
const printable = (text) =>
  text.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, (ch) => `\\u{${ch.codePointAt(0)?.toString(16)}}`);

/** The name in the question: `package.json (script lint)`. @param {string} key */
function hookName(key) {
  const [path = '', inside] = key.split('\0');
  return printable(path) + (inside === undefined ? '' : ` (${inside})`);
}

/** The names of what differs from the trusted state; throws when git or a file cannot be read. @param {string} root @param {GitBytes} git @param {string[]} files */
function hookDiffers(root, git, files) {
  const main = 'refs/remotes/origin/main';
  const tree = (/** @type {string} */ ref) => hookEntries(git, ['ls-tree', '-r', '-z', '--full-tree', ref]);
  const base = git(['merge-base', 'HEAD', main])?.toString('latin1').trim();
  const index = hookEntries(git, ['ls-files', '-s', '-z']);
  // The merge-base first: what differs from it is named.
  const trees = [...(base === undefined ? [] : [tree(base)]), tree(main)];
  const entries = [index, ...trees];
  const blobs = blobsOf(git, [...new Set(entries.flatMap((list) => list.flatMap(([, id]) => id ?? [])))]);
  const [staged = new Map(), ...trusted] = entries.map(
    (list) => new Map(list.flatMap(([path, id]) => hookFacts(path, id === null ? null : (blobs.get(id) ?? null)))),
  );
  const paths = new Set([...files, ...BIN_PROGRAMS, ...entries.flatMap((list) => list.map(([path]) => path))]);
  /** @type {HookState} */
  const here = new Map(
    [...paths].flatMap((path) => {
      const bytes = worktreeBytes(root, path);
      return bytes === undefined ? [] : hookFacts(path, bytes);
    }),
  );
  const found = trusted.map((state) => {
    const names = differing(here, state).map(hookName);
    const inIndex = differing(staged, state).map(hookName);
    return [...names, ...inIndex.filter((name) => !names.includes(name)).map((name) => `${name} (staged)`)];
  });
  return found.some((names) => names.length === 0) ? [] : (found[0] ?? []).sort();
}

/** Every answer is computed once, and only when a rule asks. @param {string} root @returns {HookFiles} */
function hookFilesOf(root) {
  // No network and no transport program for an object that a partial clone lacks, and no object in place of another.
  const git = bytesIn(root, { ...process.env, GIT_ALLOW_PROTOCOL: 'none', GIT_NO_REPLACE_OBJECTS: '1' });
  const listed = once(() => orNull(() => listedHookFiles(git)));
  // Those in a fixed place are looked up in the file system, so that one behind a link counts.
  const fixed = once(() => orNull(() => startFilesOf(root, HOOK_PLACES)));
  const files = () => [...new Set([...(listed() ?? []), ...(fixed() ?? [])])];
  return {
    root,
    files,
    differs: once(() => (listed() === null || fixed() === null ? null : orNull(() => hookDiffers(root, git, files())))),
  };
}

/** What `read` gives, or null when it fails: then the guard cannot compare, and asks. @template T @param {() => T} read @returns {T | null} */
function orNull(read) {
  try {
    return read();
  } catch {
    return null;
  }
}

/** The folder, or the nearest one above it that is there: a folder that the line still makes lies in its worktree. @param {string} dir */
function existingFolder(dir) {
  let at = dir;
  while (orNull(() => statSync(at).isDirectory()) !== true && dirname(at) !== at) at = dirname(at);
  return at;
}

/** The hook files per worktree. @param {string} cwd the folder of the session @param {string | null} top its worktree @returns {(dir: string) => HookFiles} */
function realHooks(cwd, top) {
  /** @type {Map<string, HookFiles>} */
  const known = new Map();
  return (dir) => {
    const at = existingFolder(dir);
    const root = at === cwd ? top : gitIn(at, ['rev-parse', '--show-toplevel']);
    if (root === null) return { root: dir, files: () => [], differs: () => null };
    const found = known.get(root) ?? hookFilesOf(root);
    known.set(root, found);
    return found;
  };
}

// The free list: what may run before a commit or push on the same line, or at the same time.
const FREE_GIT = new Set([
  ...['status', 'diff', 'log', 'show', 'rev-parse', 'ls-files', 'grep', 'blame', 'ls-tree', 'show-ref', 'rev-list'],
  ...['describe', 'merge-base', 'ls-remote', 'add', 'commit', 'push'],
]);
const ANY_OPTION_WRITERS = new Set(['rm', 'git rm', 'mkdir', 'touch', 'tee']);
/** @type {Map<string, ListSpec>} */
const COPY_WRITERS = new Map([
  ['cp', { flags: '-f -i -n -p -u -v', values: '-t --target-directory' }],
  ['mv', { flags: '-f -i -n -u -v', values: '-t --target-directory' }],
  ['git mv', { flags: '-f -k -n -v' }],
]);
const FIND_ACTIONS = /^-(delete|exec|execdir|ok|okdir|fprint|fprint0|fprintf|fls)$/;

/** A word that holds more than `$TMPDIR` of a variable. @param {Word} w */
const filledOther = (w) => w.dollar && !TMP_WORD.test(w.t);

/** Whether a `git` command that is no writer is on the free list. @param {string} sub @param {string[]} words */
function isFreeGit(sub, words) {
  if (FREE_GIT.has(sub)) return true;
  if (sub === 'remote') return words.join(' ') === '-v';
  if (sub === 'branch') return words.every((w) => /^(--show-current|-a|-r|-v|-vv)$/.test(w));
  if (sub === 'fetch') return !words.some((a) => isLong(a, '--update-head-ok', 10) || /^-[a-zA-Z]*u/.test(a));
  const makes = { switch: '-c', checkout: '-b' }[sub];
  return makes !== undefined && words.length === 2 && words[0] === makes && words[1]?.startsWith('-') === false;
}

/** Whether a source is a folder or a link, or cannot be read. @param {string} text @param {Env} env */
function isFolderOrLink(text, env) {
  const t = expandTmp(text, env);
  try {
    const found = lstatSync(join(systemPath(dirname(t), env.cwd), basename(t)));
    return found.isDirectory() || found.isSymbolicLink();
  } catch (error) {
    return !isAbsent(error);
  }
}

/**
 * The destination of `cp`, `mv` or `git mv` and where each source lands in it, whether or not it is a folder now; null
 * when an option or a source keeps the command from being free.
 * @param {Word[]} args @param {ListSpec} spec @param {Env} env @returns {string[] | null}
 */
function copyPaths(args, spec, env) {
  const read = readList(args, spec);
  if (read === null) return null;
  const named = read.names.some((name) => holds(spec.values, name));
  const destination = named ? targetDirOption(args)?.t : read.others.at(-1)?.t;
  const sources = named ? read.others : read.others.slice(0, -1);
  if (destination === undefined || sources.some((w) => isFolderOrLink(w.t, env))) return null;
  return [destination, ...sources.map((w) => `${destination}/${basename(w.t)}`)];
}

/** Whether `sed` keeps no backup of what it changes, and the guard reads its script to the end. @param {Word[]} args */
function isFreeSed(args) {
  const backsUp = (/** @type {string} */ x) => {
    if (x.startsWith('--')) return x.startsWith('--in-place=');
    const flags = shortFlags(x, 'efl');
    return flags.includes('I') || (flags.includes('i') && x.length > flags.indexOf('i') + 2);
  };
  // Some `sed` takes a next word such as `.bak` as the suffix of `-i`.
  const suffixNext = args.some((w, i) => /^\.[^/]*$/.test(w.t) && /^-[a-zA-Z]*i$/.test(args[i - 1]?.t ?? ''));
  const { exec, unsure } = sedInfo(args);
  return !exec && !unsure && !suffixNext && !sedParts(args).options.some(backsUp);
}

/** What a writer of the free list writes, or null when the command is no such writer. @param {Cmd} cmd @param {Env} env @returns {string[] | null} */
function writerPaths(cmd, env) {
  const git = cmd.program === 'git' ? parseGit(cmd) : null;
  const name = git === null ? cmd.program : `git ${git.sub}`;
  const args = git === null ? cmd.args : git.rest;
  // git expands a pathspec itself, so a quoted glob is one too.
  const patterns = git !== null && args.some((w) => !isOption(w) && PATTERN_CHARS.test(w.t));
  if (patterns || args.some(unreadable)) return null;
  const reached = () => writeReaches(cmd, env).map(({ word }) => word.t);
  if (ANY_OPTION_WRITERS.has(name)) return reached();
  if (name === 'sed') return isFreeSed(args) ? reached() : null;
  const spec = COPY_WRITERS.get(name);
  const copied = spec === undefined ? null : copyPaths(args, spec, env);
  return copied === null ? null : [...reached(), ...copied];
}

/** Whether `tsc` can write the compiled files: no `--noEmit`, one that is off, or options from a file. @param {Word[]} args */
function compiles(args) {
  const texts = args.map((w) => w.t);
  const off = texts.some((t, i) => t === '--noEmit' && texts[i + 1]?.toLowerCase() === 'false');
  return off || !texts.includes('--noEmit') || texts.some((t) => t.startsWith('@'));
}

/** Whether a reader or a check is free: no action of `find`, and no option or variable that can make it write; null for any other program. @param {Cmd} cmd @returns {boolean | null} */
function isFreeReader({ program: p, args }) {
  if (PLAIN.has(p) || SMALL.has(p) || p === 'sleep')
    return p !== 'find' || !args.some((w) => FIND_ACTIONS.test(w.t) || filledOther(w));
  if (!DEV_TOOLS.has(p)) return null;
  return !(p === 'tsc' && compiles(args)) && devToolReason(p, args) === null && !args.some(filledOther);
}

/** The paths a command of the free list writes besides its redirects, or null when it is not on the list. A launcher is judged by what it starts. @param {Cmd} cmd @param {Env} env @returns {string[] | null} */
function freePaths(cmd, env) {
  const p = cmd.program;
  if (p === '' || p === 'cd') return [];
  if (p === 'git') {
    const { sub, rest } = parseGit(cmd);
    const words = rest.map((w) => w.t);
    return isFreeGit(sub, words) ? [] : writerPaths(cmd, env);
  }
  if (LAUNCHERS.has(p)) {
    const plan = launcherPlan(cmd, env);
    return plan.notFree !== true && (plan.inner !== undefined || plan.ok === true) ? [] : null;
  }
  const reads = isFreeReader(cmd);
  if (reads !== null) return reads ? [] : null;
  return writerPaths(cmd, env);
}

/** Notes in the mark of the line whether a command is free, and what it writes: redirects from the folder of the shell. @param {Cmd} cmd @param {{ env: Env, where: Env }} at @param {Mark} mark */
function markFree(cmd, { env, where }, mark) {
  const written = freePaths(cmd, where);
  if (written === null || cmd.outs.some(unreadable)) mark.other = true;
  mark.detached ||= cmd.wrappers.includes('setsid');
  const note = (/** @type {string} */ text, /** @type {Env} */ from) => {
    const { typed, real } = resolved(text, from);
    mark.paths.push(typed, ...real);
  };
  for (const w of cmd.outs) note(w.t, env);
  for (const text of written ?? []) note(text, where);
}

/** Whether a write to `path` reaches the list: a path on it, or a folder above a fixed place or above a file that exists. @param {string} path @param {HookFiles} hooks */
function reachesHooks(path, { root, files }) {
  if (within(root, path)) return true;
  if (!within(path, root)) return false;
  const rel = relative(root, path);
  const under = `${rel.toLowerCase()}/`;
  return isHookFile(rel) || [...HOOK_PLACES, ...files()].some((file) => file.toLowerCase().startsWith(under));
}

/** #35: marks the command for the rule on its line, and a commit or push asks when a file behind the git hooks differs. @param {Cmd} cmd @param {{ env: Env, where: Env }} at @param {Out} out */
function hookStartRule(cmd, { env, where }, out) {
  if (env.hooks === undefined || env.mark === undefined) return;
  markFree(cmd, { env, where }, env.mark);
  const sub = cmd.program === 'git' ? parseGit(cmd).sub : '';
  if (sub !== 'commit' && sub !== 'push') return;
  const hooks = env.hooks(where.cwd);
  env.mark.starts.push({ sub, hooks });
  const names = hooks.differs();
  const starts = `git ${sub} starts the git hooks, and what they start`;
  if (names === null)
    return void out.ask.push(
      `${starts} cannot be compared with origin/main: run git fetch origin main, or confirm (#35)`,
    );
  if (names.length === 0) return;
  const more = names.length > 10 ? ` and ${names.length - 10} more` : '';
  out.ask.push(`${starts} is not that of origin/main: ${names.slice(0, 10).join(', ')}${more}. Confirm (#35)`);
}

/**
 * Whether the command at `later` starts only when that at `at` has ended: `&&`, `||`, `;` or a line break stands between
 * them, and no `&`, `(` or `)`.
 * @param {Cmd[]} cmds @param {number} at @param {number} later
 */
function startsAfter(cmds, at, later) {
  const seps = cmds.slice(at, later).map((c) => c.sep);
  return (
    later > at &&
    cmds.slice(at, later + 1).every((c) => c.depth === 0) &&
    seps.some((sep) => ['&&', '||', ';', '\n'].includes(sep)) &&
    !seps.some((sep) => ['&', '(', ')'].includes(sep))
  );
}

/**
 * #35: the guard compares before the line runs, so a commit or push is refused when a command that runs before it, or
 * possibly at the same time, is not on the free list.
 * @param {Cmd[]} cmds @param {Mark[]} marks @param {Out} out
 */
function lineRule(cmds, marks, out) {
  for (const [at, { starts }] of marks.entries()) {
    for (const { sub, hooks } of starts) {
      // Behind `setsid` no later command need wait.
      const after = (/** @type {number} */ i) =>
        startsAfter(cmds, at, i) && !marks.slice(at, i).some((mark) => mark.detached);
      const held = marks.some(
        (mark, i) => !after(i) && (mark.other || mark.paths.some((path) => reachesHooks(path, hooks))),
      );
      if (held)
        out.deny.push(
          `git ${sub} goes in a call of its own here: the guard compares what the git hooks start before the line runs (#35)`,
        );
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------
// 6e. What `xargs` gets (#1, #18, spec starter-guard-commands): a program under it passes only when the line shows that
// its names come from a list of files, or when they stand there literally.

const XARGS_TEXT =
  'xargs gets names or values that the command line does not show: name the files in the command itself, or take them from git ls-files, git diff --name-only, grep -l, rg -l or find (#1, #18)';

/**
 * The options that pass, divided by spaces. `needs`: one of these has to be there; `with`: the first ones only together
 * with the last; `values` take a value, `globs` one that may hold a glob; `whole`: no bundles and no value attached.
 * `pattern`: the first other word is a pattern; `paths`: what follows may hold a glob; `alone`: no word but the pattern;
 * `count`: `-<n>`, and a number as value.
 * @typedef {{ flags: string, needs?: string, with?: string, values?: string, globs?: string, whole?: boolean,
 *   pattern?: boolean, paths?: boolean, alone?: boolean, count?: boolean }} ListSpec
 */
/** @type {Record<string, ListSpec>} */
const SOURCE_OPTIONS = {
  'git ls-files': {
    flags: '-z -c --cached -m --modified --exclude-standard --full-name -o --others',
    with: '-o --others --exclude-standard',
  },
  'git diff': { needs: '--name-only', flags: '-z --cached --staged', values: '--diff-filter' },
  'git grep': { needs: '-l --files-with-matches', flags: '-i -w -v -n -E -F -P -z', values: '-e', pattern: true },
  grep: {
    needs: '-l --files-with-matches',
    flags: '-r -R -i -w -x -v -n -H -h -s -E -F -P -Z --null',
    ...{ values: '-e', globs: '--include --exclude --exclude-dir', pattern: true, paths: true },
  },
  rg: {
    needs: '-l --files-with-matches --files',
    flags: '-i -S -s -w -x -v -n -F -P -0 --null --hidden',
    ...{ values: '-e -t --type -T --type-not', globs: '-g --glob', pattern: true, paths: true },
  },
  ls: { flags: '-1 -a -A -d -t -r -S', paths: true },
  find: {
    flags: '-not ! -o -a -prune -print -print0 -empty ( ) --',
    values: '-name -iname -path -ipath -type -maxdepth -mindepth -newer -mtime -mmin -size',
    ...{ whole: true, paths: true },
  },
};
const XARGS_SOURCES = new Map(Object.entries(SOURCE_OPTIONS));
/** @type {ListSpec} */
const PATTERN_FILTER = { flags: '-v -i -w -x -E -F -P', values: '-e', pattern: true, alone: true };
/** @type {ListSpec} */
const COUNT_FILTER = { flags: '', values: '-n', count: true, alone: true };
const XARGS_FILTERS = new Map([
  ['grep', PATTERN_FILTER],
  ['rg', PATTERN_FILTER],
  ['head', COUNT_FILTER],
  ['tail', COUNT_FILTER],
]);

/** @param {string | undefined} names @param {string} name */
const holds = (names, name) => names !== undefined && names.split(' ').includes(name);

/** Whether bash fills in a variable: a `$` at the end of a text is only a `$`. @param {Word} w */
const isFilled = (w) => w.cont || (w.dollar && w.bare !== w.t);

/** One option word: the options in it, and the last of them with its value attached or null when that is the next word. null when the table does not name one. @param {string} t @param {ListSpec} spec @returns {{ names: string[], value?: string | null } | null} */
function readOption(t, spec) {
  const takes = (/** @type {string} */ name) => holds(spec.values, name) || holds(spec.globs, name);
  const passes = (/** @type {string} */ name) => holds(spec.flags, name) || holds(spec.needs, name);
  if (spec.count === true && /^-\d+$/.test(t)) return { names: [] };
  if (spec.whole === true || t.startsWith('--')) {
    const at = spec.whole === true ? -1 : t.indexOf('=');
    const name = at < 0 ? t : t.slice(0, at);
    if (takes(name)) return { names: [name], value: at < 0 ? null : t.slice(at + 1) };
    return at < 0 && passes(name) ? { names: [name] } : null;
  }
  const names = [];
  for (const [i, letter] of [...t].slice(1).entries()) {
    names.push(`-${letter}`);
    if (takes(`-${letter}`)) return { names, value: t.slice(i + 2) || null };
    if (!passes(`-${letter}`)) return null;
  }
  return { names };
}

/** The option at `i` with its value: the options in it and how many words it takes, or null when the table does not let it pass. @param {Word[]} args @param {number} i @param {ListSpec} spec @returns {{ names: string[], width: number } | null} */
function optionAt(args, i, spec) {
  const w = args[i];
  const option = w === undefined ? null : readOption(w.t, spec);
  if (w === undefined || option === null) return null;
  const { names, value } = option;
  if (value === undefined) return w.glob ? null : { names, width: 1 };
  const from = value === null ? args[i + 1] : w;
  if (from === undefined || (from.glob && !holds(spec.globs, names.at(-1) ?? ''))) return null;
  if (spec.count === true && !/^[+-]?\d+$/.test(value ?? from.t)) return null;
  return { names, width: value === null ? 2 : 1 };
}

/** The options and the other words of a command, or null when its table does not let one pass. @param {Word[]} args @param {ListSpec} spec @returns {{ names: string[], others: Word[] } | null} */
function readList(args, spec) {
  /** @type {string[]} */
  const names = [];
  /** @type {Word[]} */
  const others = [];
  const isOther = (/** @type {string} */ t) =>
    spec.whole === true ? !t.startsWith('-') && !holds(spec.flags, t) : !/^-./s.test(t);
  for (let i = 0; i < args.length;) {
    const w = args[i] ?? literal('');
    if (w.t === '--' && spec.whole !== true) return { names, others: [...others, ...args.slice(i + 1)] };
    const option = isOther(w.t) ? { names: [], width: 1 } : optionAt(args, i, spec);
    if (option === null) return null;
    if (isOther(w.t)) others.push(w);
    names.push(...option.names);
    i += option.width;
  }
  return { names, others };
}

/** Whether the options that a table asks for are there. @param {string[]} names @param {ListSpec} spec */
function hasNeeds(names, spec) {
  const parts = spec.with?.split(' ') ?? [];
  const together = !names.some((name) => parts.slice(0, -1).includes(name)) || names.includes(parts.at(-1) ?? '');
  return together && (spec.needs === undefined || names.some((name) => holds(spec.needs, name)));
}

/** Whether the words of a source or filter pass its table. @param {Word[]} args @param {ListSpec} spec */
function passesList(args, spec) {
  const read = args.some(isFilled) ? null : readList(args, spec);
  if (read === null || !hasNeeds(read.names, spec)) return false;
  const { names, others } = read;
  const patterns = spec.pattern === true && !names.includes('-e') && !names.includes('--files') ? 1 : 0;
  if (spec.alone === true && others.length !== patterns) return false;
  return !others.slice(0, spec.paths === true ? patterns : others.length).some((w) => w.glob);
}

/** The table and the words of a source; `git` only with `-C <dir>` and `--no-pager` before its subcommand. @param {Cmd} cmd @returns {{ spec: ListSpec | undefined, words: Word[] }} */
function sourceOf(cmd) {
  if (cmd.program !== 'git') return { spec: XARGS_SOURCES.get(cmd.program), words: cmd.args };
  const { sub, rest, configs, flags, unknown } = parseGit(cmd);
  const plain = configs.length + unknown.length === 0 && flags.every((flag) => flag === '--no-pager');
  return { spec: plain ? XARGS_SOURCES.get(`git ${sub}`) : undefined, words: rest };
}

/** Whether the command at `i` stands before a plain `|` and gives names from a list, or literal ones. @param {Cmd[]} cmds @param {number} i @returns {boolean} */
function givesList(cmds, i) {
  const cmd = cmds[i];
  if (cmd === undefined || cmd.sep !== '|' || cmd.depth !== 0 || cmd.assigns.length + cmd.keywords.length > 0)
    return false;
  if (cmd.redirects.some(({ op, word }) => op.includes('<') || word.t !== '/dev/null')) return false;
  const { program, args, wrappers } = cmd;
  const { spec, words } = sourceOf(cmd);
  const isSource = spec !== undefined && passesList(words, spec);
  // Under `xargs` its own input is judged at its own place.
  if (wrappers.length > 0) return wrappers.join() === 'xargs' && ['grep', 'rg', 'ls'].includes(program) && isSource;
  if (program === 'echo')
    return args.length > 0 && args.every((w) => !expands(w) && /^[\w./@+,:][\w./@+,:-]*$/.test(w.t));
  const filter = XARGS_FILTERS.get(program);
  return isSource || (filter !== undefined && passesList(args, filter) && givesList(cmds, i - 1));
}

/** Whether `xargs` starts a program: any word behind its options. @param {Cmd} cmd */
const startsFed = (cmd) => cmd.fed !== undefined && cmd.fed.words.length > 0;

/** The words that `-I` replaces, or null when an option takes the names from elsewhere or changes how they are read. @param {Word[]} options */
function replacedWords(options) {
  const replaced = [];
  for (let i = 0; i < options.length; i += optionWidth('xargs', options[i]?.t ?? '')) {
    const t = options[i]?.t ?? '';
    if (t === '--') break;
    if (/^-[ad]|^--(arg-file|delimiter|replace)(=|$)/.test(t)) return null;
    if (t.startsWith('-I')) replaced.push(t.slice(2) || (options[i + 1]?.t ?? ''));
  }
  return replaced;
}

/** The command that `xargs` really starts: a launcher counts as a wrapper. @param {Cmd} cmd @param {Env} env */
function behindLaunchers(cmd, env) {
  let inner = cmd;
  while (LAUNCHERS.has(inner.program)) {
    const words = launcherPlan(inner, env).inner;
    const next = words === undefined ? null : orNull(() => commandOf({ words, outs: [], ins: [] }));
    if (next === null) break;
    inner = next;
  }
  return inner;
}

/** Whether the `xargs` at `i`, with a program, gets a list that the line shows. @param {Cmd[]} cmds @param {number} i @param {Env} env */
function fedByList(cmds, i, env) {
  const cmd = cmds[i];
  if (cmd?.fed === undefined || cmd.depth !== 0 || !givesList(cmds, i - 1)) return false;
  const started = behindLaunchers(cmd, env);
  // Without a program behind a wrapper (`xargs env`) the first name is the program; a second `xargs` has its own input.
  if (started.program === '' || cmd.wrappers.filter((name) => name === 'xargs').length > 1) return false;
  if (cmd.redirects.some(({ op }) => op.includes('<'))) return false;
  // `exec` without a program moves the input of the shell.
  if (cmds.some((c) => c.program === '' && c.wrappers.includes('exec'))) return false;
  // The program and the words of a launcher are no place for the word of `-I`.
  const lead = cmd.fed.words.slice(0, cmd.fed.words.length - started.args.length);
  // The whole word, or its last part and nowhere before that.
  const lastPart = (/** @type {string} */ t, /** @type {string} */ name) =>
    t === name || (t.endsWith(`/${name}`) && !t.slice(0, -1).includes(name));
  return (
    replacedWords(cmd.fed.options)?.every(
      (name) =>
        !lead.some((w) => w.t.includes(name)) && started.args.every((w) => !w.t.includes(name) || lastPart(w.t, name)),
    ) === true
  );
}

// ---------------------------------------------------------------------------------------------------------------
// 6f. A repo script by its path goes by its name in package.json (spec starter-guard-commands): the same question as for
// `pnpm <name>`.

/** The scripts of package.json, or null when it cannot be read as an object. @param {string} root @returns {Record<string, string> | null} */
function scriptsOf(root) {
  const manifest = orNull(() => manifestOf(readFileSync(join(root, 'package.json'))));
  if (manifest === null) return null;
  const entries = Object.entries(asRecord(manifest['scripts']) ?? {});
  return Object.fromEntries(entries.flatMap(([name, text]) => (typeof text === 'string' ? [[name, text]] : [])));
}

/** A question when a script of package.json starts this file under a name that asks. @param {Cmd} cmd @param {Env} env @returns {string | null} */
function scriptNameRule(cmd, env) {
  if (env.scripts === undefined) return null;
  const typed = cmd.args[0]?.t ?? '';
  const scripts = env.scripts();
  if (scripts === null) return `package.json cannot be read, so the guard does not know the name of ${typed}: confirm`;
  // Without regard to case, and by the real path: the file decides, not how it is written.
  const fileOf = (/** @type {string} */ path, /** @type {string} */ from) => systemPath(path, from).toLowerCase();
  const file = fileOf(typed, env.cwd);
  const names = Object.keys(scripts).filter((name) =>
    (scripts[name] ?? '')
      .split(/[^\p{L}\p{N}_./-]+/u)
      .some((word) => REPO_SCRIPT.test(word) && fileOf(word, env.root) === file),
  );
  // `node` with the words of `new:resource` passes under that name; another name of the same file still asks.
  const own = cmd.program === 'node' && cmd.head === 'node' && !isFed(cmd, env) && env.fetched !== true;
  const form = own && isResourceForm(cmd.args.slice(1));
  const asks = names.find((name) => !SAFE_SCRIPT.test(name) && !(form && name === 'new:resource'));
  if (asks === undefined) return null;
  const safe = names.find((name) => SAFE_SCRIPT.test(name));
  const text = `${cmd.program} ${typed} is what pnpm ${printable(asks)} starts, and that is not a script the guard knows by name: confirm`;
  return safe === undefined ? text : `${text}, or use pnpm ${safe}`;
}

// ---------------------------------------------------------------------------------------------------------------
// 7. Role checks: the tester writes only tests (#17), the reviewer's Bash is read-only (#20).

const TEST_PATH = /(^|\/)[^/]+\.(test|spec)\.[^/]+$|^(e2e|db\/tests|test)\//;
// A file named like a test is no test under these: CI workflows, the agent setup, migrations and .git.
const NOT_TESTS = /(^|\/)(\.github|\.claude|\.git|db\/migrations)\//i;
const READ_PROGRAMS = new Set(['cat', 'head', 'tail', 'wc', 'ls', 'grep', 'rg']);
const GIT_READ = new Set(['log', 'diff', 'show', 'status', 'grep', 'ls-files', 'blame']);
const RG_EXEC = /^--(pre|pre-glob|hostname-bin|search-zip)(=|$)|^-[a-zA-Z]*z/;
const GIT_EXEC_LONG = ['--output', '--ext-diff', '--textconv', '--open-files-in-pager'];
const COMMIT_VALUE_OPTIONS = [
  '--message',
  '--file',
  '--author',
  '--date',
  '--cleanup',
  '--template',
  '--fixup',
  '--squash',
  '--trailer',
  '--reuse-message',
  '--reedit-message',
];

/** @param {string} rel */
export function inTestPath(rel) {
  return !rel.startsWith('..') && !isAbsolute(rel) && TEST_PATH.test(rel) && !NOT_TESTS.test(rel);
}

/** A long option that writes a file or starts a program or converter. @param {string} w @param {string} sub */
function isGitExecLong(w, sub) {
  return GIT_EXEC_LONG.some((n) => isLong(w, n, DIFFS.has(sub) ? 3 : 4));
}

/** A git option that writes a file or starts a program, also abbreviated or inside a short bundle (`-iO'cmd'`). @param {string} w @param {string} sub */
function gitExecOption(w, sub) {
  return isGitExecLong(w, sub) || /^-[a-zA-Z]*O/.test(w);
}

/** Why this command is not on the read list, or null. @param {Cmd} cmd @returns {string | null} */
function readViolation(cmd) {
  const a = cmd.args.map((w) => w.t);
  if (cmd.program === 'git') {
    const g = parseGit(cmd);
    if (!GIT_READ.has(g.sub)) return `git ${g.sub} is not on the read list`;
    if (
      g.configs.length > 0 ||
      g.flags.some((f) => !['--no-pager', '-p', '-P', '--no-optional-locks', '--literal-pathspecs'].includes(f))
    )
      return 'git global option that changes config or starts a program';
    return g.rest.some((w) => gitExecOption(w.t, g.sub)) ? 'git option that writes a file or starts a program' : null;
  }
  if (!READ_PROGRAMS.has(cmd.program)) return `${cmd.program || 'this command'} is not on the read list`;
  return cmd.program === 'rg' && a.some((x) => RG_EXEC.test(x)) ? 'rg option that starts a program' : null;
}

/** @param {Cmd} cmd */
function isTestRunner(cmd) {
  const a = cmd.args.map((w) => w.t);
  if (cmd.program !== 'pnpm' || a.some((x) => /^--output-?file/i.test(x))) return false;
  return (
    (a[0] === 'exec' && a[1] === 'vitest' && a[2] === 'run') ||
    (a[0] === 'exec' && a[1] === 'playwright' && a[2] === 'test') ||
    a[0] === 'test:unit' ||
    a[0] === 'test:db'
  );
}

/** Whether `eslint` gets a path as its formatter: it loads that file. It takes no shortened option name. @param {string[]} words */
function loadsFormatter(words) {
  return words.some((word, i) => {
    const attached = /^(?:--format|-f)=(.*)$/s.exec(word)?.[1];
    const next = word === '--format' || word === '-f' ? words[i + 1] : '';
    return /[/\\]/.test(attached ?? next ?? '');
  });
}

/** The checks of its own files: `pnpm typecheck`, and `eslint` and `prettier --check` through `pnpm exec`. @param {Cmd} cmd */
function isTesterCheck({ head, args }) {
  if (head !== 'pnpm' || args.some(expands)) return false;
  const [first, tool = '', ...rest] = args.map((w) => w.t);
  if (first === 'typecheck') return args.length === 1;
  if (first !== 'exec' || !['eslint', 'prettier'].includes(tool)) return false;
  if (devToolReason(tool, args.slice(2)) !== null || (tool === 'eslint' && loadsFormatter(rest))) return false;
  const dashes = rest.indexOf('--');
  return tool === 'eslint' || rest.slice(0, dashes < 0 ? rest.length : dashes).includes('--check');
}

/** Whether every place a path leads to is in the test paths. @param {string} text @param {Env} env */
const isTestFile = (text, env) => fromRoot(resolved(text, env).real, env).every(inTestPath);

/** @param {Word[]} words @param {Env} env */
function inTests(words, env) {
  return words.every((w) => !outside(w.t, env) && isTestFile(w.t, env));
}

/** The path arguments of `git add` or `git commit`, without option values; everything after `--` is a path. @param {string[]} words @param {string[]} valueOptions */
function gitPaths(words, valueOptions) {
  /** @type {string[]} */
  const paths = [];
  let dashes = false;
  for (let i = 0; i < words.length; i += 1) {
    const a = words[i] ?? '';
    if (dashes || !a.startsWith('-')) paths.push(a);
    else if (a === '--') dashes = true;
    else if (a.startsWith('--')) i += !a.includes('=') && valueOptions.some((o) => isLong(a, o)) ? 1 : 0;
    else {
      // Only a value letter at the end takes the next word; `-S` and `-u` take an attached value only.
      const at = shortFlags(a, 'mFCcutS').length + 1;
      i += at === a.length - 1 && /[mFCct]/.test(a[at] ?? '') ? 1 : 0;
    }
  }
  return paths;
}

/** The tester stages and commits explicit test paths only. @param {Cmd} cmd @param {Env} base @returns {string | null} */
function testerGit(cmd, base) {
  const dir = gitWorkDir(cmd, base);
  if (dir.bad !== null) return dir.bad;
  const env = dir.env;
  const { sub, rest } = parseGit(cmd);
  if (sub !== 'add' && sub !== 'commit') return `git ${sub} is not on the tester allow-list`;
  const words = rest.map((w) => w.t);
  const broad = [
    '--all',
    '--update',
    '--patch',
    '--interactive',
    '--edit',
    '--include',
    '--pathspec-from-file',
    '--pathspec-file-nul',
  ];
  const bundle = (/** @type {string} */ a) => /[Auaipe]/.test(shortFlags(a, sub === 'commit' ? 'mFCcutS' : ''));
  if (words.some((a) => broad.some((n) => isLong(a, n, 3)) || bundle(a)))
    return `git ${sub} with a broad or interactive option: name the test files`;
  const paths = gitPaths(words, sub === 'commit' ? COMMIT_VALUE_OPTIONS : []);
  if (sub === 'add' && paths.length === 0) return 'git add without explicit test paths';
  return inTests(paths.map(literal), env) ? null : `git ${sub} only on paths inside the test paths`;
}

/** @param {Cmd} cmd @param {Env} env @returns {string | null} */
function testerViolation(cmd, env) {
  if (cmd.assigns.length > 0 || cmd.wrappers.length > 0) return 'env assignments and wrappers are not allowed';
  if (cmd.outs.some((w) => !SAFE_TARGETS.has(w.t)) && !inTests(cmd.outs, env))
    return 'output redirects only go to a test path';
  if (readViolation(cmd) === null || isTestRunner(cmd) || isTesterCheck(cmd)) return null;
  if (['mkdir', 'cp', 'mv', 'rm'].includes(cmd.program)) {
    const words = [...cmd.args.filter((w) => !w.t.startsWith('-')), ...writeTargets(cmd).targets];
    return inTests(words, env) ? null : `${cmd.program} only on paths inside the test paths`;
  }
  return cmd.program === 'git' ? testerGit(cmd, env) : `${cmd.program} is not on the tester allow-list`;
}

/** `cd` stays allowed for both roles: the directory is tracked per command. @param {{ role: string, cmd: Cmd, env: Env }} check @param {Out} out */
function checkRoleBash({ role, cmd, env }, out) {
  if (cmd.program === 'cd' && cmd.assigns.length === 0 && cmd.wrappers.length === 0 && cmd.outs.length === 0) return;
  const why = role === 'tester' ? testerViolation(cmd, env) : reviewerViolation(cmd);
  if (why !== null) out.deny.push(`${role}: ${why} (${role === 'tester' ? '#17' : '#20'})`);
}

/** @param {Cmd} cmd @returns {string | null} */
function reviewerViolation(cmd) {
  if (cmd.assigns.length > 0 || cmd.wrappers.length > 0) return 'env assignments and wrappers are not on the read list';
  if (cmd.outs.some((w) => !SAFE_TARGETS.has(w.t))) return 'output redirects are refused: Bash is read-only';
  return readViolation(cmd);
}

// ---------------------------------------------------------------------------------------------------------------
// 8. Tools and entry point.

// MCP tools by name (a camelCase name is split into words first). File writes are refused (#19): a verb of
// MCP_FILE_VERBS next to a file word, or a verb that only ever writes. Any other write verb asks, except the PR and
// issue tools that make a PR or comment (owner decision: PR create and comments pass).
const MCP_FILE_WORDS = new Set(['file', 'files', 'content', 'contents', 'blob', 'directory', 'directories', 'dir']);
const MCP_FILE_VERBS = new Set([
  'create',
  'update',
  'delete',
  'remove',
  'move',
  'rename',
  'copy',
  'put',
  'set',
  'edit',
]);
const MCP_ONLY_WRITES = new Set(['write', 'edit', 'push', 'upload', 'patch', 'overwrite', 'save', 'append', 'apply']);
const MCP_OTHER_WRITES = new Set(['create', 'update', 'delete', 'add', 'remove', 'set', 'submit', 'close', 'assign']);
for (const w of ['fork', 'rename', 'archive', 'move', 'copy', 'put']) MCP_OTHER_WRITES.add(w);
// A tool name with one of these words is a read; any other name that is not a pass asks (`execute_command`, `run_workflow`, ...).
const MCP_READ = new Set(['get', 'list', 'search', 'read', 'view', 'fetch', 'find', 'describe', 'show']);
// A name that also says it runs something asks, whatever else it says (`query` is no read verb: it can run SQL).
const MCP_RUNS = new Set(['execute', 'exec', 'run', 'trigger', 'dispatch']);
const MCP_PASSES = /^(create|update)_(pull_request|issue)$|^add_(issue|pull_request)_comment$|^add_comment_to_issue$/;
// GitHub MCP tools that review, comment on a review, set a status or change labels (#9, #10), as `gh` is refused.
const MCP_REVIEW =
  /review[_-]?write|(create|submit|add|update|delete|dismiss|resolve)[_-](\w+[_-])?(review|review[_-]comment|status)|issue[_-]write|label|commit[_-]status/i;
const EDIT_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);
const READ_TOOLS = new Set(['Read', 'Grep', 'Glob']);
// Harness tools that neither write files nor run commands (a subagent is guarded by its own hook). They pass; any
// other unknown non-mcp tool asks, so a new harness tool never bricks a session but a human sees it.
const HARNESS_TOOLS = new Set([
  'ReadNotifications',
  'AskUserQuestion',
  'TaskCreate',
  'TaskUpdate',
  'TaskGet',
  'TaskList',
  'TaskStop',
  'TodoWrite',
  'ToolSearch',
  'Skill',
  'WebFetch',
  'WebSearch',
  'SendMessage',
  'ListAgents',
  'WrapUp',
  'MarkChapter',
  'ExitPlanMode',
  'EnterPlanMode',
  'Monitor',
  'PushNotification',
  'SendUserFile',
  'ScheduleWakeup',
  'CronCreate',
  'CronDelete',
  'CronList',
  'ReportFindings',
  'Agent',
  'EnterWorktree',
  'ExitWorktree',
]);
// Session-management tools of the cloud harness server: they message sessions or subscribe to PR events, no file or command.
const HARNESS_MCP =
  /^mcp__claude-code-remote__(send_message|send_later|subscribe_pr_activity|unsubscribe_pr_activity)$/;

/** @param {unknown} v @returns {Record<string, unknown> | null} */
function asRecord(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v)) : null;
}

/** @param {Record<string, unknown>} input @param {string} key */
function str(input, key) {
  const v = input[key];
  return typeof v === 'string' ? v : '';
}

/** @template T @param {() => T} fn @returns {() => T} */
function once(fn) {
  /** @type {{ value: T } | null} */
  let cache = null;
  return () => {
    cache ??= { value: fn() };
    return cache.value;
  };
}

/** @param {{ path: string, role: string }} target @param {Env} env @param {Out} out */
function checkFileTool({ path, role }, env, out) {
  if (path === '') return void out.deny.push('a file tool without a path: refused');
  if (isSecretPath(path)) out.deny.push('secrets and .env files are not read or written (#1)');
  if (hasGitSegment(path)) out.deny.push(`${path} is inside a .git directory: hooks and config are not edited (#5)`);
  const why = protectedReason({ text: path, glob: false, destructive: false }, env);
  if (why !== null) out.deny.push(why);
  if (outside(path, env)) out.deny.push(`${path} is outside the worktree: file tools stay inside it (#18)`);
  const sensitive = sensitiveReason(path, false, env);
  if (sensitive !== null) out.ask.push(sensitive);
  if (role === 'reviewer') out.deny.push('reviewer: read-only, no file writes (#20)');
  if (role === 'tester' && (outside(path, env) || !isTestFile(path, env)))
    out.deny.push(`tester: ${path} is outside the test paths (#17)`);
}

/** Read, Grep and Glob: the path, the glob parameter and the Glob pattern are tried against the secret names. @param {string} tool @param {Record<string, unknown>} input @param {Out} out */
function checkReadTool(tool, input, out) {
  /** @type {[string, Mode][]} */
  const texts = [
    [str(input, 'file_path'), 'text'],
    [str(input, 'path'), 'text'],
    [str(input, 'glob'), 'shell'],
    [tool === 'Glob' ? str(input, 'pattern') : '', 'shell'],
  ];
  const given = texts.filter(([t]) => t !== '');
  // As in `checkSecrets`: exact names first, then patterns up to the first hit.
  const exact = given.some(([t]) => secretWord(t, false));
  const pattern = exact ? undefined : given.find(([t, mode]) => secretWord(t, true, mode));
  if (exact || pattern !== undefined)
    out.deny.push(`secrets and .env files are not read (#1)${wayOut(pattern ? [pattern[0]] : [])}`);
}

/** The directory after `cd` or `pushd`; unknown targets count as the root, outside the worktree. @param {Cmd} cmd @param {Env} env */
function nextCwd(cmd, env) {
  if (cmd.program === 'popd') return '/';
  if (cmd.program !== 'cd' && cmd.program !== 'pushd') return env.cwd;
  const target = cmd.args.find((w) => !w.t.startsWith('-') || w.t === '-');
  const t = target === undefined ? '' : expandTmp(target.t, env);
  if (target === undefined || target.glob || t === '-' || /[$`]/.test(t)) return '/';
  return resolve(env.cwd, t);
}

/** @param {Cmd} cmd */
function isWriting(cmd) {
  const sub = cmd.program === 'git' ? parseGit(cmd).sub : '';
  return (
    writeTargets(cmd).targets.length > 0 ||
    reachTargets(cmd).length > 0 ||
    FED_WRITERS.has(cmd.program) ||
    DESTRUCTIVE.has(cmd.program) ||
    (cmd.program === 'git' && !GIT_READ.has(sub))
  );
}

/** @param {Cmd} cmd @param {Env} env */
function isPlainCd(cmd, env) {
  const target = cmd.args[0];
  const t = target === undefined ? '' : expandTmp(target.t, env);
  return (
    cmd.program === 'cd' &&
    cmd.args.length === 1 &&
    !target?.glob &&
    !/[$`]/.test(t) &&
    !t.startsWith('-') &&
    t !== '' &&
    cmd.wrappers.length === 0 &&
    cmd.assigns.length === 0 &&
    cmd.outs.length === 0
  );
}

/** Whether every folder change of a command line is a plain `cd` in a top-level chain of `&&`, without CDPATH. @param {Cmd[]} cmds @param {Env} env */
function followsCd(cmds, env) {
  const moves = cmds.filter((c) => ['cd', 'pushd', 'popd'].includes(c.program));
  if (moves.length === 0) return true;
  const chained = cmds.every((c) => c.depth === 0 && (c.sep === '&&' || c.sep === ''));
  return chained && (env.cdpath ?? '') === '' && moves.every((c) => isPlainCd(c, env));
}

/**
 * A cd next to a write is only followed when it is a plain `cd <dir>` in a top-level chain of `&&` (a failing cd stops
 * the chain) and CDPATH is not set; a subshell, `;`, `|`, `&`, `||`, pushd, popd or any other form is refused.
 * @param {Cmd[]} cmds @param {Env} env @returns {string | null}
 */
function cdCompoundReason(cmds, env) {
  if (followsCd(cmds, env) || !cmds.some(isWriting)) return null;
  return 'a directory change next to a write is refused unless it is a plain `cd <dir> &&` chain: use paths from the worktree root (#18)';
}

// Programs that only print or compare their words: `${X:-none}` is ordinary there.
const PRINTS = new Set(['echo', 'printf', 'test', '[', '[[']);
// `${X:-a}`, `${X/a/b}`, `${!X}`: more than the value of one variable. `${X}`, `${#X}` and `${A[0]}` are plain.
const COMPUTED = /\$\{(?!#?(\w+(\[(\d+|[@*])\])?|[@*#?!$-])\})/;
// Every form but a default, an alternative and a part cut off: a subscript or an offset can assign too.
const SETS = /\$\{(?!#?(\w+(\[(\d+|[@*])\])?(\}|:?[-+]|[%#])|[@*#?!$-]\}))/;

/** `${X:=a}` sets X, and the text behind an operator can name a secret file. @param {string} t */
function printsUnsafe(t) {
  if (SETS.test(t)) return true;
  const inside = [...t.matchAll(/\$\{([^}]*)/g)].flatMap((m) => (m[1] ?? '').split(/[-+?:=\s{$]/));
  return inside.some((part) => secretWord(part, true));
}

/** The variables a command line sets itself, and `$_`, the last word of the command before. @param {Cmd[]} cmds */
function namesSet(cmds) {
  const words = cmds.filter((c) => SETTERS.includes(c.program)).flatMap((c) => c.args.map((w) => w.t));
  return new Set(['_', ...cmds.flatMap((c) => c.assigns.map((a) => a.name)), ...words.map((t) => t.split(/\+?=/)[0])]);
}

// The hook knows the value of `$TMPDIR`; no other variable may follow in the word.
const UNDER_TMP = /^\$(\{TMPDIR\}|TMPDIR)(\/[^$]*)?$/;

/** The command as it runs when every variable in its words is empty; null when no word has one. @param {Cmd} cmd @returns {Cmd | null} */
function withoutVariables(cmd) {
  const has = (/** @type {Word} */ w) => w.dollar && w.bare !== undefined && !UNDER_TMP.test(w.t);
  if (![...cmd.args, ...cmd.ins].some(has)) return null;
  const strip = (/** @type {Word[]} */ words) =>
    words.map((w) => (has(w) ? { ...w, t: w.bare ?? w.t, dollar: false } : w)).filter((w) => w.t !== '');
  return { ...cmd, args: strip(cmd.args), ins: strip(cmd.ins) };
}

/**
 * What bash puts in place of a variable is not in the text, so the rules for files and options do not see it: a computed
 * value is refused, and a variable that the same command sets asks (#1, #12).
 * @param {Cmd} cmd @param {Set<string | undefined>} set @param {Out} out
 */
function checkVariables(cmd, set, out) {
  for (const { t } of [...cmd.args, ...cmd.ins].filter((w) => w.dollar)) {
    if (COMPUTED.test(t) && (!PRINTS.has(cmd.program) || printsUnsafe(t)))
      out.deny.push(`${cmd.program}: "${t}" computes a value the guard does not read: write the value out (#1, #12)`);
    if ([...t.matchAll(/\$\{?[#!]?(\w+)/g)].some((m) => set.has(m[1])))
      out.ask.push(`${cmd.program}: "${t}" gets its value in the same command: confirm what it holds`);
  }
}

/** @param {{ input: Record<string, unknown>, role: string }} call @param {Env} base @param {Out} out */
function decideBash({ input, role }, base, out) {
  const command = input['command'];
  if (typeof command !== 'string') return void out.deny.push('Bash without a command text: refused');
  // Before every rule on commands, also the exact lesson command.
  if (readExactly === null) return void out.deny.push(NO_READER);
  const lesson = LESSON_COMMAND.exec(command);
  if (lesson !== null) return lessonCommandRule({ role, name: lesson[1] }, base, out);
  const env = { ...base, bareLine: command.replace(/^[ \t\n]+|[ \t\n]+$/g, '') };
  const parsed = parseBash(command);
  ghRawNet(command, out);
  if (parsed.unparsable !== null) out.deny.push(`unparsable command, refused: ${parsed.unparsable} (#12)`);
  checkOpaque(parsed, out);
  const unsafeCd = cdCompoundReason(parsed.cmds, env);
  if (unsafeCd !== null) out.deny.push(unsafeCd);
  let cwd = env.cwd;
  /** @type {LineRepo} */
  let line = { assigned: [] };
  const unsureCwd = !followsCd(parsed.cmds, env);
  const set = namesSet(parsed.cmds);
  /** @type {Mark[]} */
  const marks = [];
  for (const [i, cmd] of parsed.cmds.entries()) {
    /** @type {Mark} */
    const mark = { other: false, detached: false, paths: [], starts: [] };
    marks.push(mark);
    const here = { ...env, cwd, line, unsureCwd, mark };
    checkCommand(cmd, here, out);
    checkVariables(cmd, set, out);
    if (startsFed(cmd) && !fedByList(parsed.cmds, i, here)) out.deny.push(XARGS_TEXT);
    const bare = withoutVariables(cmd);
    if (bare !== null) checkCommand(bare, here, out);
    if (role === 'tester' || role === 'reviewer') checkRoleBash({ role, cmd, env: here }, out);
    cwd = nextCwd(cmd, here);
    line = afterLine(line, cmd);
  }
  lineRule(parsed.cmds, marks, out);
}

/** @param {unknown} v */
const filled = (v) => v !== undefined && v !== '' && !(Array.isArray(v) && v.length === 0);

/** Every string inside a tool input, to a limited depth. @param {unknown} v @param {number} depth @returns {string[]} */
function inputStrings(v, depth) {
  if (typeof v === 'string') return [v];
  if (depth > 4 || v === null || typeof v !== 'object') return [];
  return Object.values(v).flatMap((x) => inputStrings(x, depth + 1));
}

/** The tool name without `mcp__server__`, camelCase split, lower case, with `_` between the words. @param {string} tool */
function mcpName(tool) {
  return tool
    .split('__')
    .slice(2)
    .join('_')
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .toLowerCase();
}

/** MCP tools: file writes, review, status and label tools and merges are refused; other writes ask; a path-like input is checked for secrets (#1, #9, #10, #19). @param {string} tool @param {Record<string, unknown>} input @param {Out} out */
function checkMcp(tool, input, out) {
  const name = mcpName(tool);
  const words = name.split(/[_-]+/);
  const passes = MCP_PASSES.test(name) || HARNESS_MCP.test(tool);
  if (MCP_REVIEW.test(name))
    out.deny.push('MCP review, status and label tools are refused: the agent does not review or label (#9, #10)');
  const fileWrite =
    words.some((w) => MCP_ONLY_WRITES.has(w)) ||
    (words.some((w) => MCP_FILE_WORDS.has(w)) && words.some((w) => MCP_FILE_VERBS.has(w)));
  if (fileWrite) out.deny.push('MCP file writes skip the git hooks: use Edit or Write (#19)');
  else if (words.includes('merge'))
    out.deny.push('MCP merge tools are refused: the merge goes through the merge script (#8)');
  else if (!passes && words.some((w) => MCP_OTHER_WRITES.has(w))) out.ask.push(`MCP tool ${name} writes: confirm`);
  else if (!passes && (!words.some((w) => MCP_READ.has(w)) || words.some((w) => MCP_RUNS.has(w))))
    out.ask.push(`MCP tool ${name} is not a read tool the guard knows: confirm`);
  if (['labels', 'label'].some((k) => filled(input[k]))) out.deny.push('MCP tools do not set labels (#10)');
  // A path-like string (no spaces) in any input: reading `.env` through another server is still reading it (#1).
  const paths = inputStrings(input, 0).filter((s) => s.length < 1024 && !/\s/.test(s));
  // As in `checkSecrets`: exact names first.
  if (paths.some((s) => secretWord(s, false)) || paths.some((s) => secretWord(s, true, 'text')))
    out.deny.push('secrets and .env files are not read or written (#1)');
}

/**
 * @param {unknown} payload @param {Env} base
 * @returns {Out}
 */
export function decide(payload, base) {
  /** @type {Out} */
  const out = { deny: [], ask: [] };
  const p = asRecord(payload) ?? {};
  const tool = str(p, 'tool_name');
  const input = asRecord(p['tool_input']) ?? {};
  const role = str(p, 'agent_type');
  const env = { ...base, migrations: once(base.migrations), askedFiles: once(base.askedFiles ?? (() => [])) };
  if (tool.startsWith('mcp__')) {
    checkMcp(tool, input, out);
    lessonMcpRule({ tool, input }, env, out);
  } else if (tool === 'Bash') decideBash({ input, role }, env, out);
  else if (EDIT_TOOLS.has(tool))
    checkFileTool({ path: str(input, 'file_path') || str(input, 'notebook_path'), role }, env, out);
  else if (READ_TOOLS.has(tool)) checkReadTool(tool, input, out);
  else if (HARNESS_TOOLS.has(tool)) return out;
  else if (tool === '') out.deny.push('tool call without a tool name: refused');
  else out.ask.push(`unknown tool ${tool}: confirm`);
  return out;
}

/** What git prints in a folder, or null. @param {string} dir @param {string[]} args @param {NodeJS.ProcessEnv} [env] */
function gitIn(dir, args, env = process.env) {
  try {
    return execFileSync('git', ['-C', dir, ...args], {
      env,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return null;
  }
}

const withoutGitVariables = () =>
  Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')));

/**
 * Whether the session stands in the root of the checkout of this guard, or of a linked worktree of it. Asked from the place
 * of this file and without the GIT_ variables, so neither the session folder nor a `.git` file in it decides.
 * @param {string} cwd
 */
function inOwnRoot(cwd) {
  const env = withoutGitVariables();
  const listed = gitIn(dirname(fileURLToPath(import.meta.url)), ['worktree', 'list', '--porcelain'], env) ?? '';
  const roots = listed.split('\n').flatMap((line) => (line.startsWith('worktree ') ? [line.slice(9)] : []));
  return roots.some((root) => realResolve(root) === realResolve(cwd));
}

/** The files under `root` that git tracks and Edit asks about; none when git fails. @param {string} root */
function trackedAsked(root) {
  const specs = [':(icase).github', ':(glob,icase)**/package.json', ':(glob,icase)**/pnpm-lock.yaml'];
  const listed = gitIn(root, ['ls-files', '-z', '--', ...specs]) ?? '';
  return listed.split('\0').filter((file) => file !== '');
}

/** @param {string} cwd @returns {Env} */
function realEnv(cwd) {
  const git = (/** @type {string[]} */ args) => gitIn(cwd, args);
  const top = git(['rev-parse', '--show-toplevel']);
  const root = top ?? cwd;
  const migrations = () => {
    const listed = git(['ls-tree', '-r', '--full-tree', '--name-only', 'origin/main', '--', 'db/migrations']);
    if (listed !== null) return listed.split('\n').filter((l) => l !== '');
    // Fail closed without origin/main: every existing migration counts as committed (run `git fetch origin`).
    const dir = resolve(root, 'db/migrations');
    return existsSync(dir) ? readdirSync(dir).map((f) => `db/migrations/${f}`) : [];
  };
  return {
    root,
    cwd,
    // rev-parse fails inside .git (and outside a repository): then writes are refused, the root is unknown.
    unrooted: top === null || git(['rev-parse', '--is-inside-git-dir']) === 'true',
    tmp: process.env['TMPDIR'] ?? tmpdir(),
    cdpath: process.env['CDPATH'] ?? '',
    migrations,
    askedFiles: () => trackedAsked(root),
    branch: () => git(['symbolic-ref', '--short', '-q', 'HEAD']) ?? '',
    lesson: () => realLesson({ root, cwd }),
    ownRoot: () => inOwnRoot(cwd),
    hooks: realHooks(cwd, top),
    scripts: once(() => scriptsOf(root)),
  };
}

/** @param {Out} out @returns {{ code: number, stdout: string, stderr: string }} */
export function render(out) {
  if (out.deny.length > 0)
    return { code: 2, stdout: '', stderr: `guard: ${[...new Set(out.deny)].join('\nguard: ')}\n` };
  if (out.ask.length === 0) return { code: 0, stdout: '', stderr: '' };
  const reason = [...new Set(out.ask)].join('; ');
  return {
    code: 0,
    stdout: JSON.stringify({
      hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'ask', permissionDecisionReason: reason },
    }),
    stderr: '',
  };
}

function main() {
  const payload = JSON.parse(readFileSync(0, 'utf8'));
  const cwd = typeof payload?.cwd === 'string' ? payload.cwd : process.cwd();
  const result = render(decide(payload, realEnv(cwd)));
  process.stderr.write(result.stderr);
  process.stdout.write(result.stdout);
  if (result.code !== 0) process.exit(result.code);
}

if (AS_HOOK) {
  try {
    main();
  } catch (error) {
    process.stderr.write(
      `guard: internal error, so refused: ${error instanceof Error ? error.message : String(error)}\n`,
    );
    process.exit(2);
  }
}

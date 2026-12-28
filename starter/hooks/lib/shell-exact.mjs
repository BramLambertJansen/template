// The exact reader of the role gate (spec gate-launchers/AC-29 to AC-32): follows quotes, substitutions, here-documents
// and comments nested in each other, as bash does, and finds where each really ends. `parseCommands` adds its reading to
// the others, so it only ever shows more. A text it cannot follow for sure is refused as a whole (`unsure`), never guessed.
// The guard of an app takes the borders of words, operators and here-documents from it (spec guard-one-reader): this file
// ships byte for byte as starter/hooks/lib/shell-exact.mjs, so it imports nothing, also no type.

/** `sure`: the shell around it fills in nothing. @typedef {{ text: string, sure: boolean }} HereText */
/**
 * `body`: on the delimiter of a here-document, what a shell reads from it. `at`, `end`: the place of the token in the text
 * of `readExactly` (spec guard-one-reader).
 * @typedef {{ kind: 'word' | 'op', value: string, expands?: boolean, pattern?: string, raw?: string, body?: HereText, at?: number, end?: number }} Token
 */
/** `inner`: the texts that bash runs as a command of their own, one level deep. @typedef {{ tokens: Token[], inner: string[], unsure: string | null }} Exact */
/** `token`: the delimiter, which gets the body. @typedef {{ delimiter: string, strip: boolean, quoted: boolean, token: Token }} Heredoc */
/**
 * `closes`: the text runs up to the `)` that closes it. `text`: inside double quotes or a here-document, where `'` is an
 * ordinary character; in a here-document `"` too. `list`: inside `name=( … )`. `test`: inside `[[ ]]`. `open`: how
 * many brackets are open, `pattern`: how many of a pattern; `patternEnd`: where the last one closed. `wordEnd`:
 * where the last `<( )` closed. `depth`: how deep the nesting is. `lone`: the `(` that
 * arithmetic found to close without a second `)` behind it, so a `((` that opens there is a group in a group.
 * @typedef {{ s: string, at: number, tokens: Token[], heredocs: Heredoc[], inner: string[], closes: boolean, depth: number, lone: Set<number>,
 *   list?: boolean, test?: boolean, open?: number, pattern?: number, patternEnd?: number, wordEnd?: number }} State
 * @typedef {'' | 'double' | 'heredoc'} Text
 */

// Stands in `Command.patterns` for a quoted glob, brace or tilde character: itself no glob character and no letter of `gh`.
export const QUOTED = '\u0000';
export const SEPARATORS = new Set([';', '&&', '||', '|', '&', '|&', '\n', '(', ')']);
export const OPERATORS = ['&>>', '>>', '>|', '&>', '>&', '<<-', '<<<', '<<', '<&', '<>', '&&', '||', '|&', '<', '>', ';', '|', '&', '(', ')', '\n'];
// `EOF`, `\EOF`, `'EOF'`, `"EOF"` or `E"O"F`: with another form bash can end the body at another line than this reader.
export const PLAIN_DELIMITER = /^(?:\\?[\w.-]|'[\w .-]*'|"[\w .-]*")+$/;

class Unsure extends Error {}

const OPEN = 'a quote or bracket that does not close';
export const DEEP = 'more than 20 substitutions in each other';
const IN_PATTERN = '`#` or `<<` in a pattern with brackets';
const ESCAPE = "a control character, a zero or `\\x{` in `$'…'`";
/** @type {Readonly<Record<string, number>>} */
const BRACKET = { '[': 1, ']': -1 };
const MAX_DEPTH = 20;
const BREAK = /[ \t\n;&|<>()]/;
// After these words a command still has to start: `case` opens a `case` command there, and `name[` an assignment.
const BEFORE_COMMAND = /^(?:[{!]|if|then|elif|else|do|while|until|time|-p|coproc|[A-Za-z_]\w*(?:\[.*\])?\+?=.*)$/s;
// Quoted text inside `"${…}"` that is as long for bash with and without its quotes.
const HARMLESS_QUOTED = /^\$?'(?:[^'"`$\\{}\n]|\\[A-Za-z0-9])*'/;
/** @type {Readonly<Record<string, string>>} */
const ANSI_C = { n: '\n', t: '\t', r: '\r', a: '\x07', b: '\b', e: '\x1b', E: '\x1b', f: '\f', v: '\v' };

/** @param {string} s @param {string[]} [inner] @param {number} [depth] @returns {State} */
const newState = (s, inner = [], depth = 0) => ({ s, at: 0, tokens: [], heredocs: [], inner, closes: false, depth, lone: new Set() });

/** The commands from `at` to their `)`, in the same text. @param {State} state @param {number} at @param {string[]} inner @returns {State} */
const nestedState = ({ s, depth, lone }, at, inner) => ({ ...newState(s, inner, depth), at, closes: true, lone });

/**
 * @param {string} script
 * @returns {Exact}
 */
export function readExactly(script) {
  const state = newState(script);
  try {
    readCommands(state);
    return { tokens: state.tokens, inner: state.inner, unsure: null };
  } catch (error) {
    if (!(error instanceof Unsure)) throw error;
    return { tokens: [], inner: [], unsure: error.message };
  }
}

/** Reads commands up to the end, or up to and including the `)` that closes them. @param {State} state */
function readCommands(state) {
  const { s } = state;
  if (state.depth > MAX_DEPTH) throw new Unsure(DEEP);
  while (state.at < s.length) {
    if (skipBlank(state)) continue;
    if (s[state.at] === ')' && state.closes && (state.open ?? 0) === 0) return closeCommands(state);
    const from = state.at;
    if (s.startsWith('((', from) && skipArithmetic(state, 1)) {
      const to = state.at;
      state.tokens.push(operator('(', from), operator('(', from + 1), operator(')', to - 2), operator(')', to - 1));
    } else if (/^[<>]\(/.test(s.slice(state.at, state.at + 2))) processSubstitution(state);
    else {
      const op = operatorAt(s, state.at, state.tokens.at(-1));
      if (op === null) readWord(state);
      else readOperator(state, op);
    }
  }
  if (state.closes) throw new Unsure(OPEN);
}

/** Skips one space, tab, line continuation or comment. @param {State} state @returns {boolean} whether there was one */
function skipBlank(state) {
  const { s, at } = state;
  // Behind `<( )` a word goes on, so there `#` is no comment.
  if (s[at] === '#' && at !== state.wordEnd) skipComment(state);
  else state.at += s[at] === ' ' || s[at] === '\t' ? 1 : s.startsWith('\\\n', at) ? 2 : 0;
  if (state.at === at + 2 && state.patternEnd === at) state.patternEnd = state.at;
  if (state.at === at + 2 && state.wordEnd === at) state.wordEnd = state.at;
  return state.at > at;
}

/** @param {string} s @param {number} from */
function lineEnd(s, from) {
  const end = s.indexOf('\n', from);
  return end === -1 ? s.length : end;
}

/** The text without its line continuations: bash drops them before it looks for a keyword or a bracket. @param {string} text */
const joined = (text) => text.replaceAll('\\\n', '');

/** The character before `at`, over line continuations. @param {string} s @param {number} at */
function charBefore(s, at) {
  let from = at;
  while (from > 1 && s.startsWith('\\\n', from - 2)) from -= 2;
  return s[from - 1] ?? '';
}

/** @param {State} state */
function skipComment(state) {
  const { s, at, test = false, pattern = 0, patternEnd } = state;
  if (pattern > 0 || at === patternEnd || (test && !/\s/.test(charBefore(s, at)))) throw new Unsure(IN_PATTERN);
  state.at = lineEnd(s, at);
}

/** @param {State} state */
function closeCommands(state) {
  if (state.heredocs.length > 0) throw new Unsure('a here-document that starts on the last line of `$( )`');
  state.at += 1;
}

/** An operator of one or more characters at `at`, without a descriptor. @param {string} value @param {number} at @returns {Token} */
const operator = (value, at) => ({ kind: 'op', value, at, end: at + value.length });

/**
 * Behind the operator `>&` or `<&` a number is the target, also with a `<` or `>` right behind it.
 * @param {string} s @param {number} at @param {Token | undefined} previous @returns {{ value: string, length: number } | null}
 */
function operatorAt(s, at, previous) {
  const target = previous?.kind === 'op' && (previous.value === '>&' || previous.value === '<&');
  const descriptor = target ? 0 : (/^\d+(?=[<>])/.exec(s.slice(at, at + 12))?.[0].length ?? 0);
  const value = OPERATORS.find((candidate) => s.startsWith(candidate, at + descriptor));
  return value === undefined ? null : { value, length: descriptor + value.length };
}

/** @param {State} state @param {{ value: string, length: number }} op */
function readOperator(state, { value, length }) {
  const previous = state.tokens.at(-1);
  if (value === '(') state.list = previous?.kind === 'word' && previous.value.endsWith('=') && charBefore(state.s, state.at) === '=';
  if (value === ')') state.list = false;
  if (state.list === true && /[<>]/.test(value)) throw new Unsure('a redirect inside `name=( )`');
  if (/^<<-?$/.test(value) && (state.test === true || (state.pattern ?? 0) > 0)) throw new Unsure(IN_PATTERN);
  state.tokens.push({ kind: 'op', value, at: state.at, end: state.at + length });
  state.at += length;
  countBrackets(state, value);
  if (value === '\n') for (const heredoc of state.heredocs.splice(0)) skipBody(state, heredoc);
}

/** The brackets that are open. Those in `[[ ]]` and after `@`, `?`, `*`, `+` or `!` hold a pattern, in which `#` and `<<` are text. @param {State} state @param {string} value */
function countBrackets(state, value) {
  if (value === '(' || value === ')') state.open = (state.open ?? 0) + (value === '(' ? 1 : -1);
  const { s, at, test = false, pattern = 0 } = state;
  if (value === '(' && (test || pattern > 0 || /[@?*+!]/.test(charBefore(s, at - 1)))) state.pattern = pattern + 1;
  if (value !== ')' || pattern === 0) return;
  state.pattern = pattern - 1;
  state.patternEnd = at;
}

/** `<(b)` and `>(b)`: the commands in it stand between brackets in the tokens, as after a `(`. @param {State} state */
function processSubstitution(state) {
  const { s, at, tokens } = state;
  const nested = nestedState({ ...state, depth: state.depth + 1 }, at + 2, state.inner);
  readCommands(nested);
  tokens.push(operator(s[at] ?? '', at), operator('(', at + 1), ...nested.tokens, operator(')', nested.at - 1));
  state.at = nested.at;
  state.wordEnd = nested.at;
}

/** The commands from here to their `)`, as a text of their own in `inner`. @param {State} state */
function readNested(state) {
  const nested = nestedState(state, state.at, []);
  readCommands(nested);
  state.inner.push(state.s.slice(state.at, nested.at - 1));
  state.at = nested.at;
}

/**
 * Moves past one character of arithmetic and returns what it adds to the depth. `open`: where the open `(` stand.
 * @param {State} state @param {string} char @param {number[]} open
 */
function countBracket(state, char, open) {
  if (char === '(') open.push(state.at);
  state.at += 1;
  if (char === '(') return 1;
  if (char !== ')') return 0;
  const closed = open.pop();
  if (closed !== undefined && state.s[state.at] !== ')') state.lone.add(closed);
  return -1;
}

/**
 * `(( … ))` or `$(( … ))`. When its brackets do not close together it is a group in a group: then false, and nothing is
 * read. `before`: the length of the opener up to its second bracket.
 * @param {State} state @param {number} before
 */
function skipArithmetic(state, before) {
  const { s, at, inner, lone } = state;
  if (lone.has(at + before) || (before === 1 && (state.test === true || (state.pattern ?? 0) > 0))) return false;
  const found = inner.length;
  // The `(` that are open behind the first one; each that closes alone is remembered, so no `((` is read to its end twice.
  const open = [at + before];
  state.at += before + 1;
  for (let depth = 2; depth > 0;) {
    const char = s[state.at];
    if (char === undefined) throw new Unsure(OPEN);
    if (/['"\\`]/.test(char)) throw new Unsure('a quote, backslash or backtick inside `((`');
    if (char === '$') readDollar(state, 'double');
    else {
      depth += countBracket(state, char, open);
      if (depth === 1 && s[state.at] !== ')') {
        state.at = at;
        inner.length = found;
        return false;
      }
    }
  }
  return true;
}

/** Skips the lines up to the delimiter; without quotes around it bash still runs the substitutions in them. @param {State} state @param {Heredoc} heredoc */
function skipBody(state, { delimiter, strip, quoted, token }) {
  const { s } = state;
  const start = state.at;
  let end = s.length;
  while (state.at < s.length) {
    const from = state.at;
    const to = lineEnd(s, from);
    const line = strip ? s.slice(from, to).replace(/^\t+/, '') : s.slice(from, to);
    state.at = Math.min(to + 1, s.length);
    if (line === delimiter) {
      end = from;
      break;
    }
    // Bash also ends the body at `EOF)` when that `)` closes the substitution around it.
    if (state.closes && line.startsWith(delimiter) && line.includes(')')) throw new Unsure('a here-document that ends on the line of the `)`');
  }
  const body = s.slice(start, end);
  token.body = hereBody(body, { strip, quoted });
  if (quoted) return;
  if (body.includes('\\\n')) throw new Unsure('a line continuation in a here-document without quotes around its delimiter');
  readText(newState(body, state.inner, state.depth), 'heredoc');
}

/**
 * What a shell reads from a here-document: without quotes around the delimiter the shell around it still fills in `$`
 * and backticks and takes `\` away, so the body is then not what stands in the line.
 * @param {string} body @param {{ strip: boolean, quoted: boolean }} heredoc
 * @returns {{ text: string, sure: boolean }}
 */
export function hereBody(body, { strip, quoted }) {
  return { text: strip ? body.replace(/^\t+/gm, '') : body, sure: quoted || !/[$`\\]/.test(body) };
}

/**
 * Text in which only `\`, `$` and backticks count: up to the closing `"`, or a whole here-document.
 * @param {State} state @param {'double' | 'heredoc'} text
 */
function readText(state, text) {
  const { s } = state;
  while (state.at < s.length) {
    const char = s[state.at];
    if (char === '"' && text === 'double') return void (state.at += 1);
    if (char === '\\') state.at += 2;
    else if (char === '$') readDollar(state, text);
    else if (char === '`') readBackticks(state, text);
    else state.at += 1;
  }
  if (text === 'double') throw new Unsure(OPEN);
}

/** @param {State} state @param {Text} text */
function readBackticks(state, text) {
  const start = state.at + 1;
  let end = start;
  while (end < state.s.length && state.s[end] !== '`') end += state.s[end] === '\\' ? 2 : 1;
  if (end >= state.s.length) throw new Unsure(OPEN);
  const inner = state.s.slice(start, end).replace(text === 'double' ? /\\([`\\$"])/g : /\\([`\\$])/g, '$1');
  readCommands(newState(inner, [], state.depth + 1));
  state.inner.push(inner);
  state.at = end + 1;
}

/** What a `$` starts, up to its end; `$'…'` and `$"…"` are for `readWord`. @param {State} state @param {Text} text */
function readDollar(state, text) {
  if (state.depth > MAX_DEPTH) throw new Unsure(DEEP);
  state.depth += 1;
  if (!state.s.startsWith('$((', state.at) || !skipArithmetic(state, 2)) readExpansion(state, text);
  state.depth -= 1;
}

/** @param {State} state @param {Text} text */
function readExpansion(state, text) {
  const { s, at } = state;
  // `$$` is one expansion: what follows it stands on its own (`$$'a'`, `"$$(a"`).
  state.at += s.startsWith('$$', at) || s.startsWith('$(', at) || s.startsWith('${', at) || s.startsWith('$[', at) ? 2 : 1;
  if (s[at + 1] === '(') readNested(state);
  else if (s[at + 1] === '{') readParameter(state, text);
  else if (s[at + 1] === '[') skipOldArithmetic(state);
}

/** `$[ … ]` @param {State} state */
function skipOldArithmetic(state) {
  const inside = /^[^\]['"\\`$(){}\n]*\]/.exec(state.s.slice(state.at));
  if (inside === null) throw new Unsure('`$[ ]` with more than numbers and names; write `$(( ))`');
  state.at += inside[0].length;
}

/** `${ … }` @param {State} state @param {Text} text */
function readParameter(state, text) {
  const { s } = state;
  if (/^(?:\\\n)*[\s|]/.test(s.slice(state.at))) throw new Unsure('`${` that runs a command');
  while (state.at < s.length) {
    const char = s[state.at] ?? '';
    if (char === '}') return void (state.at += 1);
    if (char === '{') throw new Unsure('`{` inside `${ }`');
    if (text === '' && /^[<>]\(/.test(s.slice(state.at, state.at + 2))) throw new Unsure('`<( )` or `>( )` inside `${ }`');
    if (char === '\\') state.at += 2;
    else if (char === '`') readBackticks(state, text);
    else if (/^\$?['"]/.test(s.slice(state.at, state.at + 2))) quotedInParameter(state, text);
    else if (char === '$') readDollar(state, text);
    else state.at += 1;
  }
  throw new Unsure(OPEN);
}

/** @param {State} state @param {Text} text */
function quotedInParameter(state, text) {
  const { s, at } = state;
  if (text === '') return void readQuoted(state);
  if (s[at] === '"' && text === 'double') {
    state.at += 1;
    return readText(state, 'double');
  }
  const harmless = HARMLESS_QUOTED.exec(s.slice(at))?.[0];
  if (harmless === undefined) throw new Unsure('a quote inside `${ }` in a quoted text');
  state.at += harmless.length;
}

/**
 * The quoted part at `at`: `'…'`, `"…"`, `$'…'` or `$"…"`, and what the program gets for it.
 * @param {State} state
 */
function readQuoted(state) {
  const { s } = state;
  const dollar = s[state.at] === '$';
  state.at += dollar ? 2 : 1;
  const start = state.at;
  if (s[start - 1] === '"') {
    readText(state, 'double');
    return s.slice(start, state.at - 1).replace(/\\(["\\$`\n])/g, (_, char) => (char === '\n' ? '' : char));
  }
  while (state.at < s.length && s[state.at] !== "'") state.at += dollar && s[state.at] === '\\' ? 2 : 1;
  if (state.at >= s.length) throw new Unsure(OPEN);
  state.at += 1;
  const text = s.slice(start, state.at - 1);
  return dollar ? ansiC(text) : text;
}

/** @param {string} text */
function ansiC(text) {
  return text.replace(/\\(x[0-9a-fA-F]{1,2}|u[0-9a-fA-F]{1,4}|U[0-9a-fA-F]{1,8}|[0-7]{1,3}|x\{|[^])/g, (_, /** @type {string} */ escape) => {
    if (!/^(?:[0-7c]|[xuU].)/.test(escape)) return ANSI_C[escape] ?? (/["'?\\]/.test(escape) ? escape : `\\${escape}`);
    const code = /^[0-7]/.test(escape) ? parseInt(escape, 8) & 0xff : parseInt(escape.slice(1), 16);
    // A zero ends the text, and bash reads `\c` and `\x{` in more than one way.
    if (Number.isNaN(code) || code === 0) throw new Unsure(ESCAPE);
    return String.fromCodePoint(Math.min(code, 0x10ffff));
  });
}

/**
 * One part of a word: its value and whether quotes keep glob characters in it plain.
 * @param {State} state @returns {{ value: string, quoted: boolean }}
 */
function readPart(state) {
  const { s, at } = state;
  const char = s[at] ?? '';
  if (/^(?:\$?['"])/.test(s.slice(at, at + 2))) return { value: readQuoted(state), quoted: true };
  if (char === '\\') {
    state.at += 2;
    return { value: s[at + 1] === '\n' ? '' : (s[at + 1] ?? ''), quoted: false };
  }
  if (char === '$') readDollar(state, '');
  else if (char === '`') readBackticks(state, '');
  else state.at += 1;
  return { value: s.slice(at, state.at), quoted: false };
}

/** @param {State} state */
function readWord(state) {
  const { s } = state;
  const start = state.at;
  let value = '';
  let pattern = '';
  let expands = false;
  let subscript = 0;
  /** @type {Before} */
  let before = 'nothing';
  const assigns = startsCommand(state.tokens);
  while (state.at < s.length && !BREAK.test(s[state.at] ?? '')) {
    const from = state.at;
    // In `name[…]=` bash reads on over spaces and `#`, up to the `]`.
    const bracket = BRACKET[s[from] ?? ''] ?? 0;
    if (bracket !== 0 && (subscript > 0 || opensSubscript(state, before, assigns))) subscript = Math.max(0, subscript + bracket);
    const part = readPart(state);
    before = grown(before, joined(s.slice(from, state.at)));
    expands ||= isExpanded(s.slice(from, state.at));
    value += part.value;
    pattern += part.quoted ? part.value.replace(/[*?[{,~]/g, QUOTED) : part.value;
  }
  if (subscript > 0) throw new Unsure('`name[` without its `]` in the same word');
  addWord(state, { kind: 'word', value, expands, pattern, raw: s.slice(start, state.at), at: start, end: Math.min(state.at, s.length) });
}

/** What the text of a word so far is, without line continuations. Kept per part: reading it again each time takes long. @typedef {'nothing' | 'name' | 'other'} Before */

/** @param {Before} before @param {string} part @returns {Before} */
function grown(before, part) {
  if (part === '' || before === 'other') return before;
  return (before === 'name' ? /^\w+$/ : /^[A-Za-z_]\w*$/).test(part) ? 'name' : 'other';
}

/** Whether a `[` behind this part of a word opens a subscript. @param {State} state @param {Before} before @param {boolean} assigns */
const opensSubscript = (state, before, assigns) => (assigns && before === 'name') || (state.list === true && before === 'nothing');

/** Whether bash fills in something in this part of a word. @param {string} part */
const isExpanded = (part) => /^[$`]/.test(part) || (part.startsWith('"') && /[$`]/.test(part.replace(/\\./g, '')));

/** @param {State} state @param {Token & { raw: string }} word */
function addWord(state, word) {
  const { tokens, closes } = state;
  const starts = startsCommand(tokens);
  const plain = joined(word.raw);
  checkReadTwice(tokens.at(-1), word.value, plain);
  addHeredoc(state, word);
  // The `)` of a `case` pattern or of a regular expression has no partner, so it looks like the end of `$( )`.
  if (closes && plain === 'case' && starts) throw new Unsure('`case` inside `$( )`');
  if (closes && plain === '=~') throw new Unsure('`=~` inside `$( )`');
  if (plain === '[[' && starts) state.test = true;
  if (plain === ']]' && (state.pattern ?? 0) === 0) state.test = false;
  tokens.push(word);
}

/**
 * Behind `>&` bash 5.2 takes the quotes away and then expands the word once more, 5.3 not: only plain characters are sure.
 * @param {Token | undefined} previous @param {string} value the word without its quotes @param {string} raw as typed
 */
function checkReadTwice(previous, value, raw) {
  if (previous?.kind === 'op' && previous.value === '>&' && /['"\\]/.test(raw) && !/^[\w./:@%+=,-]*$/.test(value))
    throw new Unsure('a target of `>&` that bash reads twice');
}

/** After `<<` and `<<-` the word is the delimiter of a here-document. @param {State} state @param {Token & { raw: string }} word */
function addHeredoc({ tokens, heredocs }, word) {
  const { value, raw } = word;
  const previous = tokens.at(-1);
  if (previous?.kind !== 'op' || !/^<<-?$/.test(previous.value)) return;
  if (!PLAIN_DELIMITER.test(raw)) throw new Unsure('a here-document delimiter that is no plain name');
  heredocs.push({ delimiter: value, strip: previous.value === '<<-', quoted: /['"\\]/.test(raw), token: word });
}

/** Whether bash can still read a keyword or an assignment after these tokens. @param {readonly Token[]} tokens */
function startsCommand(tokens) {
  const [before, previous] = [tokens.at(-2), tokens.at(-1)];
  if (previous === undefined) return true;
  if (previous.kind === 'op') return SEPARATORS.has(previous.value);
  if (before?.kind === 'word' && (previous.value === '--' ? /^(?:time|-p)$/ : /^(?:function|coproc)$/).test(before.value)) return true;
  return BEFORE_COMMAND.test(previous.value) || (before?.kind === 'op' && !SEPARATORS.has(before.value));
}

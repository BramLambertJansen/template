// Literal text spans of the file types that are not JS or TS (spec english-conversion-strings, part A, Check rules 1
// and 6). Two modes: `units` (rule 6) is every text the language check reads as a `string` unit; `strings` (rule 1) is
// the narrower set a `strings` commit may change, an allowlist: no here-document body, no empty gap beside an
// expansion, and in YAML a plain or block value only where it is prose by its path: in an issue form
// (`.github/ISSUE_TEMPLATE/`) under FORM_TEXT_KEYS or as an item under `options`; elsewhere a step `name` (a `name` of
// an item under `steps`) or a `description`. A job, artifact or input name stays code: a job name is a check name. All
// else is code. Spans of one quoted value, one `echo`/`printf` argument list or one here-document share a `group`, which
// is one unit. A construct the scanner cannot place ends the scan, so the rest of the file is code (fail closed).
//   shell  quoted values ('…', "…" without its expansions, $'…'), the argument text of `echo` and `printf` (leading
//          options excluded) and here-document bodies (without expansions unless the delimiter is quoted)
//   yaml   scalar values (plain, quoted, block); a `run:` value is read as shell; keys, flow collections, booleans,
//          numbers and the values of the keys in CODE_KEYS stay code
//   toml   string values; a quoted key stays code
//   sql    '…' and E'…' literals; names and dollar-quoted bodies stay code
//   json   string values; keys stay code
//   line, dockerfile  no spans
import {
  closeDouble,
  closeGroup,
  closeQuote,
  commentRanges,
  heredocAt,
  indentOf,
  lineEnd,
  nestedBlockEnd,
  ownerColumn,
  sqlQuoteEnd,
  tomlStringEnd,
  wordStart,
} from './invariance-scan.mjs';

/** @typedef {{ start: number, end: number, group: number }} Span */
/** @typedef {'units' | 'strings'} Mode */
/** @typedef {{ text: string, spans: Span[], groups: number, command: boolean, echo: number, leading: boolean, run: Span | null, strict: boolean }} ShellState */

const OPERATORS = ';&|()<>';
const WORD_END = /[\s;&|()<>'"$`\\]/;
const COMMAND_WORDS = new Set(['then', 'do', 'else', 'elif', 'if', 'while', 'until', '!', 'time', '{', 'exec']);
const ECHO = new Set(['echo', 'printf']);
/** YAML keys whose plain value is code: actions, runners, conditions, ids, types and settings. */
const CODE_KEYS = new Set([
  'uses',
  'runs-on',
  'shell',
  'if',
  'needs',
  'id',
  'type',
  'on',
  'image',
  'container',
  'cron',
  'working-directory',
  'timeout-minutes',
  'group',
  'cancel-in-progress',
  'ref',
  'fetch-depth',
  'node-version',
  'version',
  'cache',
  'path',
  'key',
  'labels',
  'assignees',
  'environment',
  'continue-on-error',
  'permissions',
  'if-no-files-found',
]);
/** Issue-form keys whose plain or block value is prose a `strings` commit may change. */
const FORM_TEXT_KEYS = new Set(['name', 'description', 'label', 'placeholder', 'title', 'about', 'value']);
/** Issue-form keys whose plain list items are prose (dropdown options). */
const FORM_LIST_KEYS = new Set(['options']);
const FORM = /^\.github\/ISSUE_TEMPLATE\//;
const YAML_CODE_VALUE = /^(?:true|false|yes|no|on|off|null|~|[-+]?\d[\d._:]*)$/i;
const YAML_KEY = /^(?:"(?:[^"\\]|\\.)*"|'(?:[^']|'')*'|[^\s#'"{}[\],&*!|>%@`-][^#]*?|-[^\s#][^#]*?)\s*:(?=\s|$)/;

// --- shell --------------------------------------------------------------------------------------------------------------

/**
 * The offset after an expansion at `j` (`$(…)`, `${…}`, `$name`, `$1`, `` `…` ``), `j` when none starts there, -1 when
 * it does not close.
 * @param {string} text
 * @param {number} j
 */
function expansionEnd(text, j) {
  const c = text.charAt(j);
  if (c === '`') {
    const end = text.indexOf('`', j + 1);
    return end === -1 ? -1 : end + 1;
  }
  if (c !== '$') return j;
  const next = text.charAt(j + 1);
  if (next === '(') return closeGroup(text, { start: j + 2, open: '(', close: ')' });
  if (next === '{') return closeGroup(text, { start: j + 2, open: '{', close: '}' });
  const name = /^\$(?:[A-Za-z_]\w*|[0-9@*#?$!-])/.exec(text.slice(j));
  return name === null ? j : j + name[0].length;
}

/**
 * The text gaps between the expansions of `[start, stop)`, each a span; null when an expansion does not close. With
 * `strict` (mode `strings`) an empty gap is no span, so no text can be added beside an expansion.
 * @param {string} text
 * @param {{ start: number, stop: number, group: number, strict: boolean }} range
 * @returns {Span[] | null}
 */
function gaps(text, { start, stop, group, strict }) {
  /** @type {Span[]} */
  const spans = [];
  let from = start;
  for (let j = start; j < stop;) {
    const end = text.charAt(j) === '\\' ? j : expansionEnd(text, j);
    if (end === -1) return null;
    if (end === j) {
      j += text.charAt(j) === '\\' ? 2 : 1;
      continue;
    }
    spans.push({ start: from, end: j, group });
    from = end;
    j = end;
  }
  spans.push({ start: from, end: stop, group });
  return strict ? spans.filter((span) => span.end > span.start) : spans;
}

/** The group of a quoted value: the echo's group inside an echo, else a new one. @param {ShellState} s */
function quoteGroup(s) {
  s.run = null;
  s.leading = false;
  s.command = false;
  return s.echo >= 0 ? s.echo : s.groups++;
}

/** A single-quoted value whose quote is at `i`; `escape` for `$'…'`. @param {ShellState} s @param {number} i @param {boolean} escape */
function singleQuoted(s, i, escape) {
  const end = closeQuote(s.text, i + 1, { close: "'", escape, doubled: false });
  if (end === -1) return -1;
  s.spans.push({ start: i + 1, end: end - 1, group: quoteGroup(s) });
  return end;
}

/** A double-quoted value at `i`. @param {ShellState} s @param {number} i */
function doubleQuoted(s, i) {
  const end = closeDouble(s.text, i + 1);
  if (end === -1) return -1;
  const spans = gaps(s.text, { start: i + 1, stop: end - 1, group: quoteGroup(s), strict: s.strict });
  if (spans === null) return -1;
  s.spans.push(...spans);
  return end;
}

/** The end of an echo: its run and group close. @param {ShellState} s */
function endEcho(s) {
  s.echo = -1;
  s.run = null;
  s.leading = false;
}

/**
 * An unquoted word at `i`: an echo argument joins the echo's text run, a command word may open an echo.
 * @param {ShellState} s
 * @param {number} i
 */
function word(s, i) {
  let end = i;
  while (end < s.text.length && !WORD_END.test(s.text.charAt(end))) end += 1;
  const value = s.text.slice(i, end);
  if (s.echo >= 0) {
    if (s.leading && /^-[a-zA-Z]+$/.test(value)) return end;
    s.leading = false;
    const run = s.run;
    if (run !== null && /^[ \t]*$/.test(s.text.slice(run.end, i))) run.end = end;
    else s.spans.push((s.run = { start: i, end, group: s.echo }));
    return end;
  }
  if (s.command) commandWord(s, value);
  return end;
}

/** A word in command position: `echo` and `printf` open an echo, the others decide whether a command word follows. @param {ShellState} s @param {string} value */
function commandWord(s, value) {
  if (ECHO.has(value)) Object.assign(s, { echo: s.groups++, leading: true, command: false });
  else s.command = COMMAND_WORDS.has(value) || /^[A-Za-z_]\w*=/.test(value);
}

/** A quoted plain word in command position (`"echo"`) is the command, not a literal; its end, or null. @param {ShellState} s @param {number} i */
function quotedCommand(s, i) {
  const c = s.text.charAt(i);
  if (!s.command || (c !== "'" && c !== '"')) return null;
  const end = closeQuote(s.text, i + 1, { close: c, escape: false, doubled: false });
  if (end === -1 || !/^[A-Za-z_][\w.-]*$/.test(s.text.slice(i + 1, end - 1))) return null;
  commandWord(s, s.text.slice(i + 1, end - 1));
  return end;
}

/**
 * The here-document bodies that start after the `\n` at `i`; returns the offset after them, -1 when one is unterminated.
 * @param {ShellState} s
 * @param {number} i
 * @param {readonly { strip: boolean, word: string, quoted: boolean }[]} pending
 */
function heredocBodies(s, i, pending) {
  let at = i + 1;
  for (const { strip, word: delimiter, quoted } of pending) {
    const start = at;
    const line = delimiterLine(s.text, at, { strip, delimiter });
    if (line === -1) return -1;
    const stop = Math.max(start, line - 1);
    const group = s.groups++;
    const spans = quoted ? [{ start, end: stop, group }] : gaps(s.text, { start, stop, group, strict: false });
    if (spans === null) return -1;
    // A here-document body may feed bash, psql or an API: a unit, never free text of a `strings` commit.
    if (!s.strict) s.spans.push(...spans);
    at = lineEnd(s.text, line) + 1;
  }
  return at;
}

/**
 * The start of the delimiter line of a here-document whose body starts at `at`, -1 when it is missing.
 * @param {string} text
 * @param {number} at
 * @param {{ strip: boolean, delimiter: string }} heredoc
 */
function delimiterLine(text, at, { strip, delimiter }) {
  for (let line = at; line < text.length; line = lineEnd(text, line) + 1) {
    const body = text.slice(line, lineEnd(text, line));
    if ((strip ? body.replace(/^\t+/, '') : body) === delimiter) return line;
  }
  return -1;
}

/**
 * A quote at `i`: the offset after it, -1 to stop, or null when no quote starts there.
 * @param {ShellState} s
 * @param {number} i
 */
function quotedStep(s, i) {
  const c = s.text.charAt(i);
  const command = quotedCommand(s, i);
  if (command !== null) return command;
  if (c === "'") return singleQuoted(s, i, false);
  if (c === '$' && s.text.charAt(i + 1) === "'") return singleQuoted(s, i + 1, true);
  if (c === '"') return doubleQuoted(s, i);
  return null;
}

/**
 * One step of the shell scan at `i`: the offset after the construct there, -1 to stop.
 * @param {ShellState} s
 * @param {number} i
 * @param {{ strip: boolean, word: string, quoted: boolean }[]} pending
 */
function shellStep(s, i, pending) {
  const { text } = s;
  const c = text.charAt(i);
  const heredoc = heredocAt(text, i);
  if (heredoc === 'stop') return -1;
  if (heredoc !== null) {
    s.run = null;
    pending.push({ ...heredoc.pending, quoted: /^<<-?[ \t]*['"\\]/.test(text.slice(i)) });
    return i + heredoc.length;
  }
  if (c === '\n') {
    endEcho(s);
    s.command = true;
    return pending.length > 0 ? heredocBodies(s, i, pending.splice(0)) : i + 1;
  }
  if (c === '#' && wordStart(text, i)) return lineEnd(text, i);
  const quoted = quotedStep(s, i);
  if (quoted !== null) return quoted;
  if (c === '\\') return i + 2;
  if (c === '$' || c === '`') {
    s.run = null;
    const end = expansionEnd(text, i);
    return end === i ? i + 1 : end;
  }
  if (OPERATORS.includes(c)) {
    endEcho(s);
    s.command = !'<>'.includes(c);
    return i + 1;
  }
  return /\s/.test(c) ? i + 1 : word(s, i);
}

/**
 * The literal spans of a shell text.
 * @param {string} text
 * @param {Mode} [mode]
 * @returns {Span[]}
 */
export function shellSpans(text, mode = 'units') {
  /** @type {ShellState} */
  const s = {
    text,
    spans: [],
    groups: 0,
    command: true,
    echo: -1,
    leading: false,
    run: null,
    strict: mode === 'strings',
  };
  /** @type {{ strip: boolean, word: string, quoted: boolean }[]} */
  const pending = [];
  for (let i = 0; i < text.length && i !== -1;) i = shellStep(s, i, pending);
  return s.spans;
}

// --- YAML ---------------------------------------------------------------------------------------------------------------

/** @typedef {{ mode?: Mode, file?: string }} SpanOptions */
/** @typedef {{ spans: Span[], groups: number, mode: Mode, form: boolean, keys: { indent: number, key: string }[], items: { col: number, parent: string }[] }} Collect */

/**
 * The path of one YAML line, and the key and list-item stacks updated by it: `parent` is the key a list item sits under,
 * `container` the parent of the list item a key belongs to (else the key above it).
 * @param {Collect} out
 * @param {{ col: number, dash: number, key: string | null }} line `col` of the key or value, `dash` of the first `-`
 */
function placeOf(out, { col, dash, key }) {
  const item = col > dash;
  const parent = out.keys.findLast((entry) => entry.indent <= dash)?.key ?? '';
  out.items = out.items.filter((entry) => entry.col < col || (!item && entry.col === col));
  if (item) out.items.push({ col, parent });
  const container =
    out.items.findLast((entry) => entry.col === col)?.parent ?? out.keys.findLast((e) => e.indent < col)?.key ?? '';
  if (key !== null) {
    out.keys = out.keys.filter((entry) => entry.indent < col);
    out.keys.push({ indent: col, key });
  }
  return { key: key ?? '', item, parent, container };
}

/**
 * Whether a plain or block YAML value is prose a `strings` commit may change, by its path (Check rule 1).
 * @param {Collect} out
 * @param {{ key: string, item: boolean, parent: string, container: string }} place
 */
function textual(out, { key, item, parent, container }) {
  if (out.form) return key === '' ? item && FORM_LIST_KEYS.has(parent) : FORM_TEXT_KEYS.has(key);
  return key === 'description' || (key === 'name' && container === 'steps');
}

/** Shell spans of `[start, end)` of `text`, shifted and regrouped into `out`. @param {string} text @param {{ start: number, end: number }} range @param {Collect} out */
function shellInto(text, { start, end }, out) {
  /** @type {Map<number, number>} */
  const groups = new Map();
  for (const span of shellSpans(text.slice(start, end), out.mode)) {
    if (!groups.has(span.group)) groups.set(span.group, out.groups++);
    out.spans.push({ start: span.start + start, end: span.end + start, group: groups.get(span.group) ?? 0 });
  }
}

/** The end of the last non-blank line of `[start, end)`. @param {string} text @param {number} start @param {number} end */
function trimmedEnd(text, start, end) {
  let stop = end;
  while (stop > start && /\s/.test(text.charAt(stop - 1))) stop -= 1;
  return stop;
}

/**
 * A quoted YAML value at `at`: a span when `free` (in mode strings by the same path rule as a plain value, because a
 * quoted job name is a check name too); returns the end of the line it closes on, -1 when it does not close.
 * @param {string} text
 * @param {{ at: number, free: boolean, run: boolean }} value
 * @param {Collect} out
 */
function yamlQuoted(text, { at, free, run }, out) {
  const c = text.charAt(at);
  const close = closeQuote(text, at + 1, { close: c, escape: c === '"', doubled: c === "'" });
  if (close === -1) return -1;
  if (run) shellInto(text, { start: at + 1, end: close - 1 }, out);
  else if (free) out.spans.push({ start: at + 1, end: close - 1, group: out.groups++ });
  return lineEnd(text, close);
}

/**
 * The value of one YAML line from `at` (after its key or list markers): pushes its spans and returns the offset where
 * the scan goes on, a block scalar to open, or -1 to stop.
 * @param {string} text
 * @param {{ at: number, end: number, key: string, line: string, textual: boolean }} value
 * @param {Collect} out
 * @returns {number | { owner: number, run: boolean, free: boolean }}
 */
function yamlValue(text, { at, end, key, line, textual }, out) {
  const c = text.charAt(at);
  // A plain or block value is free text in mode units unless its key is code; in mode strings only under a text key.
  const free = out.mode === 'strings' ? textual : !CODE_KEYS.has(key);
  if (at >= end || c === '#') return end;
  // A block scalar may carry an anchor (`run: &x |`), and a `run:` script stays shell then.
  if (/^(?:&[\w-]+[ \t]+)?[|>]/.test(text.slice(at, end)))
    return { owner: ownerColumn(line), run: key === 'run', free };
  if (c === '"' || c === "'") return yamlQuoted(text, { at, free, run: key === 'run' }, out);
  if ('[{&*!%@`'.includes(c)) return end;
  const comment = /\s#/.exec(text.slice(at, end));
  const stop = trimmedEnd(text, at, comment === null ? end : at + comment.index);
  if (key === 'run') shellInto(text, { start: at, end: stop }, out);
  else if (free && !YAML_CODE_VALUE.test(text.slice(at, stop)))
    out.spans.push({ start: at, end: stop, group: out.groups++ });
  return end;
}

/**
 * One YAML line outside a block scalar.
 * @param {string} text
 * @param {{ start: number, end: number }} line
 * @param {Collect} out
 */
function yamlLine(text, { start, end }, out) {
  const raw = text.slice(start, end);
  const trimmed = raw.trim();
  if (trimmed === '' || trimmed.startsWith('#') || /^(?:---|\.\.\.)(?:\s|$)/.test(trimmed)) return end;
  const dash = indentOf(raw);
  let at = start + dash;
  while (text.charAt(at) === '-' && /[ \t]/.test(text.charAt(at + 1))) {
    at += 1;
    while (/[ \t]/.test(text.charAt(at))) at += 1;
  }
  const keyMatch = YAML_KEY.exec(text.slice(at, end));
  const key = keyMatch === null ? '' : keyMatch[0].replace(/\s*:$/, '').replace(/^["']|["']$/g, '');
  const free = textual(out, placeOf(out, { col: at - start, dash, key: keyMatch === null ? null : key }));
  let value = keyMatch === null ? at : at + keyMatch[0].length;
  while (/[ \t]/.test(text.charAt(value))) value += 1;
  return yamlValue(text, { at: value, end, key, line: raw, textual: free }, out);
}

/**
 * The literal spans of a YAML text.
 * @param {string} text
 * @param {SpanOptions} [options]
 * @returns {Span[]}
 */
export function yamlSpans(text, { mode = 'units', file = '' } = {}) {
  /** @type {Collect} */
  const out = { spans: [], groups: 0, mode, form: FORM.test(file), keys: [], items: [] };
  /** @type {{ owner: number, run: boolean, free: boolean, start: number } | null} */
  let block = null;
  let start = 0;
  while (start <= text.length) {
    const end = lineEnd(text, start);
    const line = text.slice(start, end);
    if (block !== null && (line.trim() === '' || indentOf(line) > block.owner)) {
      start = end + 1;
      continue;
    }
    if (block !== null) closeYamlBlock(text, { ...block, end: start }, out);
    block = null;
    const next = yamlLine(text, { start, end }, out);
    if (next === -1) return out.spans;
    if (typeof next === 'object') block = { ...next, start: end + 1 };
    start = typeof next === 'number' ? next + 1 : end + 1;
  }
  if (block !== null) closeYamlBlock(text, { ...block, end: text.length }, out);
  return out.spans;
}

/** A block scalar body: shell for `run:`, else one span when free. @param {string} text @param {{ run: boolean, free: boolean, start: number, end: number }} block @param {Collect} out */
function closeYamlBlock(text, { run, free, start, end }, out) {
  const stop = trimmedEnd(text, start, end);
  if (stop <= start) return;
  if (run) shellInto(text, { start, end: stop }, out);
  else if (free) out.spans.push({ start, end: stop, group: out.groups++ });
}

// --- TOML, SQL, JSON ----------------------------------------------------------------------------------------------------

/** A TOML table header line holds keys only: `["a"."b"]`, `[[x]]`. @param {string} line */
// A line that opens with `[` is read as a table header, whatever its quoted keys hold (`["a=b"]`): a nested array
// element that opens a line is then code too, which fails closed.
const TOML_HEADER = /^[ \t]*\[/;

/** Whether the string at `[start, end)` is a TOML key: before `=` or `.`, or anywhere in a table header line. @param {string} text @param {number} start @param {number} end */
function isTomlKey(text, start, end) {
  if (/^[ \t]*[=.]/.test(text.slice(end))) return true;
  const from = text.lastIndexOf('\n', start - 1) + 1;
  return TOML_HEADER.test(text.slice(from, lineEnd(text, end)));
}

/**
 * The literal spans of a TOML text: string values, not quoted keys.
 * @param {string} text
 * @returns {Span[]}
 */
export function tomlSpans(text) {
  /** @type {Span[]} */
  const spans = [];
  let i = 0;
  while (i < text.length) {
    if (text.charAt(i) === '#') {
      i = lineEnd(text, i);
      continue;
    }
    const end = tomlStringEnd(text, i);
    if (end === -1) return spans;
    if (end === i) {
      i += 1;
      continue;
    }
    const quote = /^(?:"""|''')/.test(text.slice(i)) ? 3 : 1;
    if (!isTomlKey(text, i, end)) spans.push({ start: i + quote, end: end - quote, group: spans.length });
    i = end;
  }
  return spans;
}

/**
 * The literal spans of a SQL text: '…' and E'…' literals outside comments, names and dollar-quoted bodies.
 * @param {string} text
 * @returns {Span[]}
 */
export function sqlSpans(text) {
  /** @type {Span[]} */
  const spans = [];
  let i = 0;
  while (i < text.length) {
    const c = text.charAt(i);
    const end = text.startsWith('--', i)
      ? lineEnd(text, i)
      : text.startsWith('/*', i)
        ? nestedBlockEnd(text, i)
        : sqlQuoteEnd(text, i);
    if (end === -1) return spans;
    const open = c === "'" ? i + 1 : (c === 'E' || c === 'e') && text.charAt(i + 1) === "'" ? i + 2 : -1;
    if (end !== i && open !== -1) spans.push({ start: open, end: end - 1, group: spans.length });
    i = end === i ? i + 1 : end;
  }
  return spans;
}

/**
 * A SQL text with every dollar-quoted body replaced by its code without comments, trailing whitespace or blank lines, so
 * a comment translated inside a body is no change (Check rule 1).
 * @param {string} text
 */
export function sqlWithoutBodyComments(text) {
  return text.replace(/(\$(?:[A-Za-z_][\w]*)?\$)([\s\S]*?)\1/g, (_, tag, body) => {
    let code = '';
    let at = 0;
    for (const range of commentRanges('sql', String(body), 'body.sql')) {
      // A space keeps the tokens on both sides of the comment apart (`foo/* x */bar` is two tokens).
      code += `${String(body).slice(at, range.start)} `;
      at = range.end;
    }
    code += String(body).slice(at);
    const lines = code.split('\n').map((line) => line.trimEnd());
    return `${String(tag)}${lines.filter((line) => line !== '').join('\n')}${String(tag)}`;
  });
}

/**
 * The literal spans of a JSON text: string values, not keys.
 * @param {string} text
 * @returns {Span[]}
 */
export function jsonSpans(text) {
  return [...text.matchAll(/"(?:[^"\\\n]|\\.)*"/g)]
    .filter((match) => !/^\s*:/.test(text.slice(match.index + match[0].length)))
    .map((match, group) => ({ start: match.index + 1, end: match.index + match[0].length - 1, group }));
}

/**
 * The literal spans of a file of a scanned type; null for a type without a strings check.
 * @param {string} type `json`, or a type of commentFileType
 * @param {string} text
 * @param {SpanOptions} [options] `mode`: `units` (rule 6, the default) or `strings` (rule 1); `file`: the repo path
 * @returns {Span[] | null}
 */
export function literalSpans(type, text, options = {}) {
  if (type === 'shell') return shellSpans(text, options.mode ?? 'units');
  if (type === 'yaml') return yamlSpans(text, options);
  if (type === 'toml') return tomlSpans(text);
  if (type === 'sql') return sqlSpans(text);
  if (type === 'json') return jsonSpans(text);
  if (type === 'line' || type === 'dockerfile') return [];
  return null;
}

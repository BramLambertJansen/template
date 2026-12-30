// Shrink check on norms (ADR 0067, spec krimp-op-normen): every R-id that disappears from the rulebook is on the fixed list
// `docs/normen-vervallen.md`; the byte threshold stays for norms without an R-id. Pure: the git side is in `reading-budget.mjs`.
//  - Definition (AC-1): a line outside a code block and HTML comment that starts exactly with `- **R-<GROUP>-<n>[letter]**`.
//    When a line looks like a definition but does not comply, an R-id is there twice, or an indented continuation line
//    follows, that is red.
//  - List (AC-2, AC-4): explanation before the first `## ` heading, then only `## <path>`, `- <old> → <target>` and empty lines; it
//    never shrinks. A target is a defined R-id, `dropped: <reason of at least three words>`, or an R-id that ends up at one
//    via the list.
//  - Bytes (AC-3): a binding document that shrinks by more than 20 % and at least 1 KB asks for a new line under `## <path>`.

/** @typedef {{ key: string, message: string }} Violation */
/** @typedef {{ old: string, target: string }} Line */
/** @typedef {{ intro: string[], sections: Map<string, Line[]>, errors: string[] }} List */

export const LIST = 'docs/normen-vervallen.md';
export const RULEBOOK = 'docs/framework.md';
const KB = 1024;

/** The only pattern of a definition (krimp-op-normen/AC-1). */
export const DEFINITION = /^- \*\*(R-[A-Z]+-\d+[a-z]?)\*\*(?=\s|$)/;
// Also without a bullet, numbered or with `+`: anything a reader can take for a definition.
const LOOKS_LIKE_DEFINITION = /^\s*(?:[-*+]|\d+[.)])?\s*(?:\*\*|__)?\s*R-[A-Z]+-\d/;
const R_ID = /^R-[A-Z]+-\d+[a-z]?$/;
const ARROW = ' → ';
const DROPPED = /^dropped:\s*(.*)$/;
// The keyword of the rows from before the English conversion. History is not rewritten, so it holds only on a row that the
// merge-base has as well (spec english-conversion-contract, D8).
const OLD_KEYWORD = /^geschrapt:/;

/**
 * The lines outside code blocks (```` ``` ````, `~~~`; a block closes with the same character and at least as long) and outside
 * HTML comments, with their line number. A comment inside a line drops out, the rest of the line stays.
 * @param {string} text @returns {{ lines: { line: string, nr: number }[], hidden: boolean }}
 */
export function visibleLines(text) {
  /** @type {{ line: string, nr: number }[]} */
  const lines = [];
  const state = { block: '', comment: false, hidden: false };
  text.split('\n').forEach((line, index) => {
    const fence = /^\s*(`{3,}|~{3,})/.exec(line)?.[1] ?? '';
    // A closing fence has nothing but whitespace after the characters; ```` ```voorbeeld ```` inside a block does not close it.
    const closing = /^\s*(?:`{3,}|~{3,})\s*$/.test(line);
    if (!state.comment && fence !== '' && (state.block === '' || (closing && close(state.block, fence)))) {
      state.block = state.block === '' ? fence : '';
      state.hidden = true;
    } else if (state.block !== '') state.hidden = true;
    else {
      const rest = withoutComment(line, state);
      if (rest !== null) lines.push({ line: rest, nr: index + 1 });
    }
  });
  return { lines, hidden: state.hidden };
}

/** Whether `fence` closes the block that began with `open`. @param {string} open @param {string} fence */
const close = (open, fence) => fence[0] === open[0] && fence.length >= open.length;

/**
 * The line without HTML comments, or null when nothing of it is left; tracks whether a comment continues.
 * @param {string} line @param {{ comment: boolean, hidden: boolean }} state
 */
function withoutComment(line, state) {
  let rest = line;
  if (state.comment) {
    const end = rest.indexOf('-->');
    if (end === -1) return null;
    rest = rest.slice(end + 3);
    state.comment = false;
  }
  // From left to right, without replacing: what is left after a `-->` is read again (no `<!<!---->--` trick).
  let visible = '';
  for (let open = rest.indexOf('<!--'); open !== -1; open = rest.indexOf('<!--')) {
    state.hidden = true;
    visible += rest.slice(0, open);
    const end = rest.indexOf('-->', open + 4);
    if (end === -1) {
      state.comment = true;
      rest = '';
      break;
    }
    rest = rest.slice(end + 3);
  }
  rest = visible + rest;
  return rest.trim() === '' && line.trim() !== '' ? null : rest;
}

/**
 * The R-ids that the rulebook defines (with their line) and the errors of AC-1.
 * @param {string} text @returns {{ ids: Map<string, string>, errors: string[] }}
 */
export function definitions(text) {
  /** @type {Map<string, string>} */
  const ids = new Map();
  /** @type {string[]} */
  const errors = [];
  const raw = text.split('\n');
  for (const { line, nr } of visibleLines(text).lines) {
    const id = DEFINITION.exec(line)?.[1];
    // The raw next line: an indented code block or comment directly under a definition also counts as a continuation.
    if (id !== undefined && /^\s+\S/.test(raw[nr] ?? ''))
      errors.push(`line ${String(nr + 1)}: continuation line under a definition; a definition spans one line`);
    if (id === undefined) {
      if (LOOKS_LIKE_DEFINITION.test(line))
        errors.push(`line ${String(nr)}: looks like a definition but does not match \`- **R-<GROUP>-<n>**\``);
      continue;
    }
    if (ids.has(id)) errors.push(`${id} is defined more than once`);
    ids.set(id, line);
  }
  return { ids, errors };
}

/**
 * Reads the list (AC-4): explanation up to the first `## ` heading, then headings, list lines and empty lines.
 * @param {string} text @returns {List}
 */
export function readList(text) {
  /** @type {List} */
  const list = { intro: [], sections: new Map(), errors: [] };
  const { lines: visible, hidden } = visibleLines(text);
  if (hidden) list.errors.push('holds a code block or HTML comment');
  /** @type {Line[] | null} */
  let section = null;
  for (const { line, nr } of visible) {
    const heading = /^## (\S.*?)\s*$/.exec(line)?.[1];
    if (heading !== undefined)
      section = list.sections.get(heading) ?? list.sections.set(heading, []).get(heading) ?? [];
    else if (section === null) list.intro.push(line);
    else sectionLine(line, { section, nr, errors: list.errors });
  }
  if (list.intro.some((line) => /^\s*[-*]\s/.test(line)))
    list.errors.push('the explanation before the first heading holds list lines');
  return list;
}

/** @param {string} line @param {{ section: Line[], nr: number, errors: string[] }} where */
function sectionLine(line, { section, nr, errors }) {
  if (line.trim() === '') return;
  const content = /^- (.+)$/.exec(line)?.[1];
  const arrow = content?.indexOf(ARROW) ?? -1;
  if (content === undefined || arrow <= 0) {
    errors.push(`line ${String(nr)}: only \`## <path>\` and \`- <old> → <target>\` belong after the explanation`);
    return;
  }
  const old = content.slice(0, arrow).trim();
  if (old === '') {
    errors.push(`line ${String(nr)}: the old norm before \`${ARROW}\` is empty`);
    return;
  }
  section.push({ old, target: content.slice(arrow + ARROW.length).trim() });
}

/** A row as one text: its identity. @param {Line} row */
const keyOf = ({ old, target }) => `${old}${ARROW}${target}`;

/**
 * Why a target is invalid, or null (AC-2). An R-id target follows the chain in the rulebook section. `history` has the rows
 * of the merge-base: only such a row may end with the old keyword.
 * @param {string} target of the row whose left side is `old`
 * @param {{ defined: ReadonlySet<string>, chain: ReadonlyMap<string, string>, old?: string, history?: ReadonlySet<string> }} stand
 */
export function targetProblem(target, { defined, chain, old = '', history = new Set() }) {
  /** @type {Set<string>} */
  const seen = new Set();
  let row = { old, target };
  while (R_ID.test(row.target)) {
    if (defined.has(row.target)) return null;
    if (seen.has(row.target)) return `circular reference via ${row.target}`;
    seen.add(row.target);
    const next = chain.get(row.target);
    if (next === undefined) return `${row.target} is not defined and is not on the list`;
    row = { old: row.target, target: next };
  }
  const text = history.has(keyOf(row)) ? row.target.replace(OLD_KEYWORD, 'dropped:') : row.target;
  const dropped = DROPPED.exec(text);
  if (dropped === null) return `"${row.target}" is no R-id and no "dropped: <reason>"`;
  return (dropped[1] ?? '').split(/\s+/).filter((word) => /\p{L}/u.test(word)).length >= 3
    ? null
    : 'the reason for dropping has fewer than three words';
}

/** @param {string} detail @param {string} message @returns {Violation} */
const error = (detail, message) => ({
  key: `docs:norms:${detail}`,
  message: `${message} (ADR 0067, spec krimp-op-normen)`,
});

/**
 * The list itself (AC-2, AC-4): shape, targets, duplicate and still defined R-ids, and shrink against the base.
 * @param {{ list: List, base: List | null, defined: ReadonlySet<string> }} stand
 * @returns {Violation[]}
 */
export function listViolations({ list, base, defined }) {
  const book = list.sections.get(RULEBOOK) ?? [];
  const chain = new Map(book.map(({ old, target }) => [old, target]));
  // Under the rulebook a norm without an R-id may also stand (AC-3); only R-ids on the left count for chain and duplicate.
  const history = new Set([...(base?.sections.values() ?? [])].flat().map(keyOf));
  const links = book.map(({ old }) => old).filter((old) => R_ID.test(old));
  return [
    ...list.errors.map((text) => error(`form:${text}`, `${LIST}: ${text}`)),
    ...[...new Set(links.filter((id, i) => links.indexOf(id) !== i))].map((id) =>
      error(`duplicate:${id}`, `${LIST}: ${id} is there twice`),
    ),
    ...links
      .filter((id) => defined.has(id))
      .map((id) => error(`exists:${id}`, `${LIST}: ${id} is still defined in ${RULEBOOK}`)),
    ...[...list.sections].flatMap(([path, lines]) =>
      lines.flatMap(({ old, target }) => {
        const problem = targetProblem(target, { defined, chain, old, history });
        return problem === null ? [] : [error(`target:${path}:${old}`, `${LIST}: ${old} (${path}): ${problem}`)];
      }),
    ),
    ...shrinkOfList(list, base),
  ];
}

/** Every heading and line of the base is still there, under the same heading (AC-4). @param {List} list @param {List | null} base */
function shrinkOfList(list, base) {
  if (base === null) return [];
  return [...base.sections].flatMap(([path, lines]) => {
    const now = list.sections.get(path);
    if (now === undefined)
      return [error(`gone:${path}`, `${LIST}: the heading "## ${path}" disappeared; the list never shrinks`)];
    // What the base had and is missing now (as a multiset): gone or changed.
    return newLines(now, lines).map((r) =>
      error(
        `gone:${path}:${r.old}`,
        `${LIST}: the line "${r.old} → ${r.target}" disappeared or changed; the list never shrinks`,
      ),
    );
  });
}

/**
 * Lines of `after` that are not in `before` (as a multiset): what this PR adds.
 * @param {readonly Line[]} before @param {readonly Line[]} after
 */
export function newLines(before, after) {
  /** @type {Map<string, number>} */
  const tel = new Map();
  for (const r of before) tel.set(keyOf(r), (tel.get(keyOf(r)) ?? 0) + 1);
  return after.filter((r) => {
    const key = keyOf(r);
    const over = tel.get(key) ?? 0;
    if (over > 0) tel.set(key, over - 1);
    return over === 0;
  });
}

/** A binding document (ADR 0067 point 3). @param {string} file */
export function binding(file) {
  return [RULEBOOK, 'AGENTS.md', 'CLAUDE.md', 'docs/dod.md'].includes(file) || file.startsWith('.claude/rules/');
}

/**
 * Binding documents that shrank by more than 20 % and at least 1 KB without a new line under their heading (AC-3).
 * @param {{ old: Record<string, number>, fresh: Record<string, number> }} bytes @param {{ list: List, base: List | null }} lists
 * @returns {Violation[]}
 */
export function byteViolations({ old, fresh }, { list, base }) {
  return Object.entries(old)
    .filter(
      ([file, before]) =>
        binding(file) && (before - (fresh[file] ?? 0)) * 5 > before && before - (fresh[file] ?? 0) >= KB,
    )
    .filter(([file]) => newLines(base?.sections.get(file) ?? [], list.sections.get(file) ?? []).length === 0)
    .map(([file, before]) =>
      error(
        `shrink:${file}`,
        `${file}: shrinks from ${String(before)} to ${String(fresh[file] ?? 0)} bytes (more than 20 % and 1 KB) without a new line under "## ${file}" in ${LIST}`,
      ),
    );
}

/**
 * All violations of AC-1 up to and including AC-4, pure. `book` and `list` are the texts (null: the file is missing).
 * @param {{ book: { old: string | null, fresh: string | null }, list: { old: string | null, fresh: string | null }, bytes: { old: Record<string, number>, fresh: Record<string, number> } }} input
 * @returns {Violation[]}
 */
export function normViolations({ book, list, bytes }) {
  const now = definitions(book.fresh ?? '');
  const previous = definitions(book.old ?? '');
  const listNow = readList(list.fresh ?? '');
  const base = list.old === null ? null : readList(list.old);
  const defined = new Set(now.ids.keys());
  const onList = new Set((listNow.sections.get(RULEBOOK) ?? []).map(({ old }) => old));
  return [
    ...now.errors.map((text) => error(`definition:${text}`, `${RULEBOOK}: ${text}`)),
    ...[...previous.ids.keys()]
      .filter((id) => !defined.has(id) && !onList.has(id))
      .map((id) =>
        error(
          `dropped:${id}`,
          `${RULEBOOK}: ${id} disappeared without a line "${id} → <R-id>" or "${id} → dropped: <reason>" under "## ${RULEBOOK}" in ${LIST}`,
        ),
      ),
    ...listViolations({ list: listNow, base, defined }),
    ...byteViolations(bytes, { list: listNow, base }),
  ];
}

/**
 * Notices (AC-6): every R-id whose definition line changed; never a violation.
 * @param {{ old: string | null, fresh: string | null }} book @returns {string[]}
 */
export function normMessages(book) {
  if (book.old === null || book.fresh === null) return [];
  const now = definitions(book.fresh).ids;
  return [...definitions(book.old).ids]
    .filter(([id, line]) => now.has(id) && now.get(id) !== line)
    .map(
      ([id]) =>
        `note: the text of ${id} changed; the reviewer checks that the norm was not hollowed out (krimp-op-normen/AC-6)`,
    );
}

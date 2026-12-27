// Small shell reader for the role gate (framework §8, ADR 0045): splits a Bash command into separate commands (`;`,
// `&&`, `||`, `|`, `&`, line end), removes quotes, skips heredoc texts and collects redirect targets. Deliberately no
// full shell: what text heuristics do not catch (`node -e`, a script file), the approval from
// CODEOWNERS catches (ADR 0089, ADR 0091). A command that stands in the line as text for a shell is read
// (`handedTexts`, spec guard-text-commands).
import path from 'node:path';
import { DEEP, hereBody, OPERATORS, PLAIN_DELIMITER, QUOTED, readExactly, SEPARATORS } from './shell-exact.mjs';

/** `sure`: the shell around it fills in nothing. @typedef {{ text: string, sure: boolean }} HereText */
/**
 * @typedef {{ words: string[], redirects: string[], expanded?: string[], patterns?: string[], raws?: string[], ruim?: boolean,
 *   inputs?: string[], kopieen?: string[], scheiding?: string, here?: HereText[], group?: HereText[] }} Command
 * `here`: the here-strings and the bodies of the here-documents of the segment; `group`: those behind the groups around it.
 * `redirects`: output targets (`>`, `>>`, `>|`, `&>`, `&>>`, `>&<bestand>`, `<>`, also with an fd number).
 * `inputs`: input targets (`<`, `<<<`, `<&`, and the delimiter of a heredoc after `<<`); spec rolhek-lezen/AC-12.
 * `kopieen`: copies of a descriptor (`2>&1`, `>&-`); they write no file.
 * `scheiding`: the operator after the segment (`;`, `&&`, `||`, `|`, `|&`, `&`, `(`, `)`, newline), empty at the end.
 * `raws`: per word of `words` (same index) the raw text as in the command, with quotes and escapes.
 * `expanded`: words in which the shell still expands (`$` or a backtick outside single quotes, also `$'…'`); so their
 * value here is not what the program gets.
 * `patterns`: per word of `words` (same index) the form in which glob, brace and tilde characters between quotes or
 * after a backslash are `QUOTED`; bash does not expand them there (spec rolhek-vooraf AC-2 (b)).
 * `ruim`: the command (or the substitution around it) contains a `\`, `'` or `"`; a glob class in a word or redirect
 * then reads broadly (`globTekstRegex`; review B3, #622, spec rolhek-vooraf AC-3, owner decision 7 November 2026).
 */
/**
 * `body`: on the delimiter of a here-document, what a shell reads from it.
 * @typedef {{ kind: 'word' | 'op', value: string, expands?: boolean, pattern?: string, raw?: string, body?: HereText }} Token
 */
/**
 * A heredoc body: `start` to `end` (the closing line is outside it). `letterlijk`: bash runs nothing in it, because the
 * delimiter is quoted, the body is closed and no `((` or `[[` stands before the operator (ADR 0086). `unsure`: why bash
 * can end the body elsewhere (`hiddenLines`).
 * @typedef {{ start: number, end: number, letterlijk: boolean, unsure?: string | undefined }} HeredocBody
 */
/** @typedef {{ delimiter: string, strip: boolean, quoted: boolean, letterlijk: boolean, unsure?: string | undefined, token: Token }} Heredoc */

// Bash joins the lines before it reads `$(`, an operator or a here-document: a continuation there hides what follows.
const SPLIT_OPERATOR = /[$<>]\\\n|<<-?[ \t]+\\\n|[&|;()](?:\\\n)+[&|;()<>]/;

/**
 * Why this reader can end a here-document or an operator elsewhere than bash does, so that a command in it stays out of
 * view; null when it cannot (spec gate-launchers/AC-28).
 * @param {string} script
 * @returns {string | null}
 */
export function hiddenLines(script) {
  if (SPLIT_OPERATOR.test(script)) return 'a line continuation inside an operator';
  /** @type {HeredocBody[]} */
  const bodies = [];
  tokenize(script, bodies);
  return bodies.find(({ unsure }) => unsure !== undefined)?.unsure ?? null;
}

export { DEEP, QUOTED, readExactly };

// Allowlist (owner decision 6 November 2026, spec rolhek-vooraf AC-2 (b)): `patterns` neutralizes only what this reader
// reads for sure, plain single and double quotes. Every construct that can shift the quote boundaries and that the
// reader does not fully know makes the whole command uncertain: `#` (comment), `${`, `$'` (ANSI-C), `$(`, `((`
// (arithmetic, review R4-1), backtick, `\` and a newline (heredoc, several lines). A wrong quote boundary would read
// real unquoted text as quoted (reviews B1, R2-B1); then `patterns` neutralizes nothing, also not in a substitution
// inside it (`onzeker` of the caller). A quote without a closing character need not be included: bash does not run
// such a command.
export const ONZEKERE_TEKST = /[#`\\\n]|\$[{'(]|\(\(/;
// Review B3 (#622, owner decision 7 November 2026): the tokenizer removes escapes and quotes before the glob conversion;
// with one of these characters in the command the class boundary in a word value is no longer certain (`Command.ruim`).
const KLASSE_ONZEKER = /[\\'"]/;
// A command substitution `$(`, not an arithmetic `$((`.
const SUBSTITUTIE = /\$\((?!\()/;
// Characters where the reading of spec rolhek-herstel and the old reading can differ (`parseCommands`).
const VERSCHIL = /[#`]|\$[{[]|\(\(/;

/**
 * @param {string} script
 * @param {boolean} [onzeker] true: `patterns` equal to `words`, also when `script` itself has no `ONZEKERE_TEKST`
 * @returns {Command[]}
 */
export function parseCommands(script, onzeker = false) {
  const segmenten = parseLezing(script, { onzeker, oud: false });
  // Spec gate-launchers/AC-29: the reading that follows nested quotes as bash does; equal to the first for most commands.
  const exact = parseLezing(script, { onzeker, oud: false, tokens: readExactly(script).tokens });
  // Spec rolhek-herstel/AC-4: where the readings can differ, the union of the segments (rather too many). The comment
  // boundary and the word groups of `${…}`, `$[…]`, backticks and `((…))` follow bash as well as possible; the old
  // reading (`#` only after whitespace, no word groups) is added, so that an error in those new states never shows less
  // than before (review B1, B2).
  if (!VERSCHIL.test(script)) return uniekeLezingen([segmenten, exact]).flat();
  const lezingen = [segmenten, exact, parseLezing(script, { onzeker: true, oud: true })];
  // With `#` inside `$(…)` bash can close the substitution differently from `findParen` (a comment swallows the `)`),
  // and inside backticks bash runs the content as a command (differential against bash, AC-5): then also the reading
  // with the content as a subshell. `$((` is arithmetic: in it `#` is no comment.
  if (script.includes('#') && (SUBSTITUTIE.test(script) || script.includes('`'))) {
    const subshell = script.replace(new RegExp(SUBSTITUTIE.source, 'g'), ' (').replace(/`([^`]*)`?/g, ' ($1) ');
    lezingen.push(parseLezing(subshell, { onzeker: true, oud: false }));
  }
  return uniekeLezingen(lezingen).flat();
}

/**
 * The tokens of every reading one after the other (spec rolhek-herstel/AC-4, gate-launchers/AC-35), for a caller that only asks whether a
 * token of a kind is anywhere (`.some`): so it never sees less than with the reader from before that spec (review N1).
 * @param {string} script
 * @returns {Token[]}
 */
export function tokensBeide(script) {
  const tokens = [...tokenize(script), ...readExactly(script).tokens];
  return VERSCHIL.test(script) ? [...tokens, ...tokenize(script, [], true)] : tokens;
}

/**
 * The body ranges of the heredocs per reading: `[nieuw, oud]`; without a difference character the old reading is equal.
 * @param {string} script
 * @returns {[HeredocBody[], HeredocBody[]]}
 */
export function heredocsBeide(script) {
  /** @type {HeredocBody[]} */
  const nieuw = [];
  tokenize(script, nieuw);
  if (!VERSCHIL.test(script)) return [nieuw, nieuw];
  /** @type {HeredocBody[]} */
  const oud = [];
  tokenize(script, oud, true);
  return [nieuw, oud];
}

/**
 * The readings without repetition: a reading that is equal as a whole to an earlier one drops out. Within a reading
 * every segment stays, also a repeated one (`cd .. && cd ..`): the working-directory state follows the segments in
 * order (PR review P1). Every reading ends with an empty separator, so the next starts in every directory the command
 * could have had up to then.
 * @param {Command[][]} lezingen
 */
function uniekeLezingen(lezingen) {
  /** @param {Command} segment */
  const sleutel = ({ words, redirects, inputs = [], kopieen = [], patterns = [], here = [], scheiding }) => [words, redirects, inputs, kopieen, patterns, here, scheiding];
  const gezien = new Set();
  return lezingen.filter((lezing) => {
    const tekst = JSON.stringify(lezing.map(sleutel));
    if (gezien.has(tekst)) return false;
    gezien.add(tekst);
    return true;
  });
}

/**
 * One reading of `script` (see `parseCommands`).
 * @param {string} script
 * @param {{ onzeker: boolean, oud: boolean, tokens?: Token[] }} opties `oud`: the reader from before spec rolhek-herstel
 *   (see `tokenize`); `tokens`: of another reader
 * @returns {Command[]}
 */
function parseLezing(script, { onzeker, oud, tokens = tokenize(script, [], oud) }) {
  const neutraal = onzeker || ONZEKERE_TEKST.test(script);
  const ruim = onzeker || KLASSE_ONZEKER.test(script);
  /** @type {Command[]} */
  const commands = [];
  /** @returns {Command} */
  const leeg = () => ({ words: [],redirects: [], expanded: [], patterns: [], raws: [], ruim, inputs: [], kopieen: [], here: [], scheiding: '' });
  /** @type {Command} */
  let current = leeg();
  /** @type {'redirect' | 'dup' | 'invoer' | null} */
  let expect = null;
  let operator = '';
  for (const token of tokens) {
    if (token.kind === 'op' && SEPARATORS.has(token.value)) {
      if (heeftInhoud(current)) commands.push({ ...current, scheiding: token.value });
      current = leeg();
      expect = null;
    } else if (token.kind === 'op') {
      operator = token.value;
      expect = redirectSoort(operator);
    } else {
      voegWoordToe(current, { token, expect, neutraal, operator });
      expect = null;
    }
  }
  if (heeftInhoud(current)) commands.push(current);
  return metGroep(commands);
}

// A segment that starts with one of these ends a group; behind `)`, a separator, only redirects are left (no word).
const GROUP_END = new Set([undefined, '}', 'fi', 'done', 'esac']);

/**
 * A here-text behind the end of a group is the input of the segments in it. Where the group starts is not read, so every
 * segment in front gets it (rather too many).
 * @param {Command[]} commands
 */
function metGroep(commands) {
  /** @type {HereText[]} */
  let group = [];
  for (const command of commands.toReversed()) {
    command.group = group;
    if (GROUP_END.has(command.words[0]) && command.here?.length) group = [...group, ...command.here];
  }
  return commands;
}

/** @param {Command} command */
function heeftInhoud({ words, redirects, inputs = [], kopieen = [] }) {
  return words.length + redirects.length + inputs.length + kopieen.length > 0;
}

/**
 * What the word after a redirect operator is: `<>` and every `>` form write a file; `>&` is a copy of a descriptor or
 * (with a file name) a write target; `<`, `<<`, `<<<` and `<&` read (spec rolhek-lezen/AC-12 and AC-17).
 * @param {string} op @returns {'redirect' | 'dup' | 'invoer'}
 */
function redirectSoort(op) {
  if (op === '>&') return 'dup';
  return op.startsWith('<') && op !== '<>' ? 'invoer' : 'redirect';
}

/**
 * The here-string, or the body that hangs on the delimiter of a here-document.
 * @param {Command} current @param {Token} token @param {string} operator
 */
function voegHereToe(current, token, operator) {
  if (operator === '<<<') current.here?.push({ text: token.value, sure: token.expands !== true });
  else if (token.body) current.here?.push(token.body);
}

/**
 * Adds one word to the command: as a redirect, copy or input target after an operator, otherwise as a word.
 * @param {Command} current
 * @param {{ token: Token, expect: 'redirect' | 'dup' | 'invoer' | null, neutraal: boolean, operator: string }} woord
 */
function voegWoordToe(current, { token, expect, neutraal, operator }) {
  if (expect === 'invoer') voegHereToe(current, token, operator);
  const soort = expect === 'dup' ? (/^(?:\d+|-)$/.test(token.value) ? 'kopie' : 'redirect') : expect;
  const doelen = { redirect: current.redirects, kopie: current.kopieen, invoer: current.inputs };
  if (soort !== null) doelen[soort]?.push(token.value);
  else {
    current.words.push(token.value);
    current.patterns?.push(neutraal ? token.value : (token.pattern ?? token.value));
    current.raws?.push(token.raw ?? token.value);
  }
  if (token.expands === true) current.expanded?.push(token.value);
}

// `$TMPDIR/`, `"$TMPDIR/` or `"$TMPDIR"/` at the start of a word (spec rolhek-vooraf AC-2 (d)), or a word that is
// exactly `$TMPDIR`, `${TMPDIR}` or `"$TMPDIR"` (spec rolhek-vooraf AC-2 (a), owner decision 6 November 2026).
const TMPDIR_VOORAAN = /(?<=^|[ \t\n;&|()<>])(?:"?\$TMPDIR"?\/|(?:\$TMPDIR|\$\{TMPDIR\}|"\$TMPDIR")(?=$|[ \t\n;&|()<>]))/g;

/**
 * Whether `$TMPDIR` (bare or with `/…`) counts literally in this command: only when the command names `TMPDIR` nowhere
 * else (no `TMPDIR=…`, `export TMPDIR`, `${TMPDIR:-…}`, `$TMPDIRX`). Pass the whole command, also for a substitution.
 * Fail closed on a name that is `TMPDIR` only after removing quotes or escapes (`declare T\MPDIR=x`), and on every
 * builtin that takes a variable name (`NAAM_BUILTINS`, `printf -v`): it can set TMPDIR without naming it literally
 * (review B2).
 * @param {string} script
 */
export function tmpdirLetterlijk(script) {
  const genoemd = script.match(/TMPDIR/g)?.length ?? 0;
  if (genoemd === 0 || genoemd !== (script.match(TMPDIR_VOORAAN)?.length ?? 0)) return false;
  const woorden = tokensBeide(script).filter((token) => token.kind === 'word').map((token) => token.value);
  if (woorden.some((woord) => woord.includes('TMPDIR') && !tmpdirWoord(woord))) return false;
  return !parseCommands(script).some(({ words }) => zetVariabele(splitCommand(words).argv));
}

// Builtins that take a variable name as a word or run text as shell, and so can set or unset TMPDIR; `builtin` and
// `source`/`.` because they can start such a builtin or a script.
const NAAM_BUILTINS = new Set(['declare', 'typeset', 'local', 'export', 'readonly', 'read', 'unset', 'mapfile', 'readarray',
  'getopts', 'eval', 'builtin', 'source', '.']);

/** Whether this command can set or unset a variable (`NAAM_BUILTINS`, `printf -v`). @param {readonly string[]} argv */
export function zetVariabele(argv) {
  const [woord = '', ...args] = argv;
  return NAAM_BUILTINS.has(woord) || (woord === 'printf' && args.some((arg) => arg.startsWith('-v')));
}

/**
 * One character as a literal part of a regular class (without flag `u`): a word character stays, every other character
 * gets a backslash. So a `-`, `]`, `^` or `\` never becomes syntax of the class.
 * @param {string} teken
 */
function klasseTeken(teken) {
  return /\w/.test(teken) ? teken : `\\${teken}`;
}

// POSIX classes as ASCII content of a regular class (already escaped). `upper` and `lower` are separate: the callers
// use flag `i`, and `[[:upper:]]` does not match `l` in bash (spec rolhek-vooraf AC-3, #618).
/** @type {Readonly<Record<string, string>>} */
const POSIX_KLASSE = {
  alpha: 'A-Za-z', digit: '0-9', alnum: 'A-Za-z0-9', space: ' \\t\\n\\r\\f\\v', blank: ' \\t',
  punct: '!-\\/:-@\\[-`{-~', print: ' -~', graph: '!-~', cntrl: '\\x00-\\x1f\\x7f', xdigit: '0-9A-Fa-f', word: 'A-Za-z0-9_',
};
/** @type {Readonly<Record<string, string>>} */
const POSIX_HOOFDLETTER = { upper: 'A-Z', lower: 'a-z' };

/**
 * `vast`: content of a regular class, already escaped; `hoofd`: upper and lower (case-sensitive); `elk`: the class
 * matches any character; `escape`: the class contains a `\x`.
 * @typedef {{ vast: string, hoofd: string, elk: boolean, escape: boolean }} KlasseDelen
 */

/**
 * One atom of the class content. `teken`: a literal character (plain, from `\x` or from `[.x.]`); only this atom can
 * bound a range. `gelijk`: the character from `[=x=]`; `posix`: the name from `[:naam:]`; `elk`: a multi-letter
 * `[.naam.]` or `[=naam=]`. `escape`: the atom came from `\x`.
 * @typedef {{ soort: 'teken' | 'gelijk' | 'posix' | 'elk', waarde: string, escape: boolean }} KlasseAtoom
 */

/**
 * The atom for a closed part `[:naam:]`, `[=x=]` or `[.x.]` (`soort` is `:`, `=` or `.`). A multi-letter name with `=`
 * or `.` becomes `elk`: bash knows names such as `[.hyphen.]`, and more hits is a stricter safety net (spec
 * rolhek-vooraf AC-3, #622).
 * @param {string} soort @param {string} naam
 * @returns {KlasseAtoom}
 */
function deelAtoom(soort, naam) {
  if (soort === ':') return { soort: 'posix', waarde: naam, escape: false };
  if (naam.length !== 1) return { soort: 'elk', waarde: '', escape: false };
  return { soort: soort === '.' ? 'teken' : 'gelijk', waarde: naam, escape: false };
}

/**
 * Reads one atom from `positie`, as bash does in a class: `\x` is the character x (so a `\]` does not close the class).
 * A part `[:naam:]`, `[=x=]` or `[.x.]` only counts when it is closed, otherwise the `[` is a plain character; a `]`
 * inside such a part does not close the class.
 * @param {string} tekst @param {number} positie
 * @returns {{ atoom: KlasseAtoom, na: number }}
 */
function klasseAtoom(tekst, positie) {
  const teken = tekst[positie] ?? '';
  const volgende = tekst[positie + 1] ?? '';
  if (teken === '\\' && volgende !== '') return { atoom: { soort: 'teken', waarde: volgende, escape: true }, na: positie + 2 };
  const sluit = teken === '[' && /[:=.]/.test(volgende) ? tekst.indexOf(`${volgende}]`, positie + 2) : -1;
  if (sluit === -1) return { atoom: { soort: 'teken', waarde: teken, escape: false }, na: positie + 1 };
  return { atoom: deelAtoom(volgende, tekst.slice(positie + 2, sluit)), na: sluit + 2 };
}

/**
 * A single atom as content of the class; an atom from `\x` sets `escape` (see `klasseUit`). With an unknown POSIX name
 * the whole class, also negated, matches any character (spec rolhek-vooraf AC-3, #618).
 * @param {KlasseAtoom} atoom @param {KlasseDelen} delen
 */
function voegAtoomToe(atoom, delen) {
  delen.escape ||= atoom.escape;
  if (atoom.soort === 'elk') delen.elk = true;
  else if (atoom.soort !== 'posix') delen.vast += klasseTeken(atoom.waarde);
  else if (Object.hasOwn(POSIX_HOOFDLETTER, atoom.waarde)) delen.hoofd += POSIX_HOOFDLETTER[atoom.waarde] ?? '';
  else if (Object.hasOwn(POSIX_KLASSE, atoom.waarde)) delen.vast += POSIX_KLASSE[atoom.waarde] ?? '';
  else delen.elk = true;
}

/**
 * Reads one atom or one range from `positie` and adds it; returns the position after it. A range only comes into being
 * at atom level: an atom `teken` (also `[.x.]` or `\x`), then a real `-` that does not stand right before `]`, then an
 * atom `teken` (or `elk`) as end. So a `[.-.]` is never the range `-`. Next to `[=x=]` or `[:naam:]` a `-` is literal
 * (`[a-[:digit:]]` is {a, -, 0-9}): bash reads the `[` there as end character and closes the class earlier, but that
 * only matches names with a `]`, and this way the class matches more ordinary names. A reversed range (`z-a`) drops
 * out: in bash it matches nothing, and a regular expression refuses it. So `[z-a]` is no internal error and `g[z-ah]`
 * still matches gh through `h` (spec rolhek-vooraf AC-3 and AC-2 (c), #622). Every character is escaped, so that pieces
 * glued together never form a new range.
 * @param {string} tekst @param {number} positie @param {KlasseDelen} delen
 */
function klasseStuk(tekst, positie, delen) {
  const begin = klasseAtoom(tekst, positie);
  const streep = begin.na;
  const bereik = begin.atoom.soort === 'teken' && tekst[streep] === '-' && (tekst[streep + 1] ?? ']') !== ']';
  const eind = bereik ? klasseAtoom(tekst, streep + 1) : null;
  if (eind === null || eind.atoom.soort === 'gelijk' || eind.atoom.soort === 'posix') {
    voegAtoomToe(begin.atoom, delen);
    return begin.na;
  }
  const van = begin.atoom;
  const tot = eind.atoom;
  delen.escape ||= van.escape || tot.escape;
  if (tot.soort === 'elk') delen.elk = true;
  else if (van.waarde <= tot.waarde) delen.vast += `${klasseTeken(van.waarde)}-${klasseTeken(tot.waarde)}`;
  return eind.na;
}

/**
 * The regular expression for the parts of a class. An empty class matches nothing; an empty negation any character,
 * like `[!z-a]` in bash (a reversed range matches nothing). A negation and `hoofd` stand in `(?-i:…)`: bash counts case
 * there (`[!L]` matches `l`, `[[:upper:]]` does not), and flag `i` may not change that. A positive plain class stays
 * under `i`: it then matches more, a stricter safety net. With a `\x` a positive class also takes in `\` itself: whether
 * the tokenizer leaves a raw `\` is not certain, and this way the class matches x and `\` (stricter is allowed, narrower
 * not). A negation does not exclude `\` extra: that would make it narrower than bash.
 * @param {KlasseDelen} delen @param {boolean} negatie
 */
function klasseUit(delen, negatie) {
  const gewoon = delen.vast;
  if (delen.elk) return '[\\s\\S]';
  if (negatie) return gewoon + delen.hoofd === '' ? '[\\s\\S]' : `(?-i:[^${gewoon}${delen.hoofd}])`;
  const positief = delen.escape ? gewoon + klasseTeken('\\') : gewoon;
  const hoofd = delen.hoofd === '' ? '' : `(?-i:[${delen.hoofd}])`;
  const delenUit = [positief === '' ? '' : `[${positief}]`, hoofd].filter((deel) => deel !== '');
  if (delenUit.length === 0) return '(?!)';
  return delenUit.length === 1 ? (delenUit[0] ?? '') : `(?:${delenUit.join('|')})`;
}

/**
 * `klasseUit`, checked: when the result is unexpectedly no valid regular expression, the class matches any character.
 * Failing closed here means more hits, so that a strange class becomes no internal error or bypass (#622).
 * @param {KlasseDelen} delen @param {boolean} negatie
 */
function geldigeKlasse(delen, negatie) {
  const regex = klasseUit(delen, negatie);
  try {
    new RegExp(regex, 'i');
    return regex;
  } catch {
    return '[\\s\\S]';
  }
}

/**
 * A bash glob class from the `[` at `index` as a regular expression (without flag `u`, fit for flag `i`), or null when
 * there is no closing `]`: then the `[` is literal (`g[!]`, `[^]h`). After `[` a `!` or `^` (negation) may stand; a `]`
 * right after it belongs to the class. The content is read as atoms (`klasseStuk`): literal characters, `\x`,
 * `[:naam:]`, `[=x=]` and `[.x.]` (spec rolhek-vooraf AC-3 and AC-2 (c), lessons #618 and #622). Used by
 * `globTekstRegex`, and through that function by `globForGh` (rolhek.mjs) and `stukRegex` (zelfladend.mjs).
 * @param {string} tekst @param {number} index
 * @returns {{ regex: string, eind: number } | null} `eind`: the index of the closing `]`
 */
export function globKlasseRegex(tekst, index) {
  const negatie = /[!^]/.test(tekst[index + 1] ?? '');
  const begin = index + (negatie ? 2 : 1);
  let positie = begin;
  /** @type {KlasseDelen} */
  const delen = { vast: '', hoofd: '', elk: false, escape: false };
  // The first atom always belongs to the class, also a `]`; after that a `]` outside an atom closes the class.
  let eerste = true;
  while (positie < tekst.length && (eerste || tekst[positie] !== ']')) {
    positie = klasseStuk(tekst, positie, delen);
    eerste = false;
  }
  if (positie >= tekst.length) return null;
  return { regex: geldigeKlasse(delen, negatie), eind: positie };
}

/**
 * @typedef {{ teken: (teken: string) => string, elk: string, alles: string, ruim: boolean }} GlobOpties
 * `teken`: a character outside a class as regex (`*`, `?`, literal); `elk`: one arbitrary character; `alles`: the whole
 * text when it has too many readings; `ruim`: see `globTekstRegex`.
 * @typedef {GlobOpties & { memo: Map<number, string>, glob: boolean }} GlobStand
 */

// Upper bound for the number of extra readings of a text: per `[` that is read broadly (`ruimeKlasse`) the number of
// later `]`; above it the whole text matches everything (closed). Every continuation is in the memo once per start
// index, so the regex grows at most by this number times the text length and so stays bounded in practice (review N1).
const RUIM_MAX = 16;

/**
 * A glob text (a word value without quotes and escapes) as a regular expression, with classes per `globKlasseRegex`.
 * `ruim` (review B3, #622, spec rolhek-vooraf AC-3 and AC-2 (c), owner decision 7 November 2026): the command had a
 * `\`, `'` or `"`, which the tokenizer already removed; which `[` opens a class and which `]` closes it can then no
 * longer be seen (`.g[\!i]t`, `.gi[a\]t]`, `.gi[t']']`). Then every `[` with a `]` after it counts in three ways
 * (`ruimeKlasse`): literally, as a bash class and as one arbitrary character up to every later `]`. So the regex is
 * never narrower than bash; without `[` nothing changes. When the text contains `[=`, `[:` or `[.` anywhere, it also
 * reads that way without `ruim`, per whole text: bash 5.2 and 5.3 read a class with a named part differently, a
 * malformed part can swallow the closing `]` (`.gi[t[=][x=]`), and the reader does not rebuild a bash version (owner
 * decision 7 November 2026, #622).
 * `glob`: the text contains a `*`, `?` or class.
 * @param {string} tekst @param {GlobOpties} opties
 * @returns {{ regex: string, glob: boolean }}
 */
export function globTekstRegex(tekst, opties) {
  const ruim = opties.ruim || /\[[=:.]/.test(tekst);
  if (ruimeLezingen(tekst, ruim) > RUIM_MAX) return { regex: opties.alles, glob: true };
  /** @type {GlobStand} */
  const stand = { ...opties, ruim, memo: new Map(), glob: false };
  const regex = regexVanaf(tekst, 0, stand);
  return { regex, glob: stand.glob };
}

/**
 * The number of extra readings for `RUIM_MAX`: with `ruim` per `[` the number of later `]`, otherwise zero. A `[`
 * inside a class counts too; at most that counts too many (closed).
 * @param {string} tekst @param {boolean} ruim
 */
function ruimeLezingen(tekst, ruim) {
  let aantal = 0;
  if (!ruim) return aantal;
  for (let index = tekst.indexOf('['); index !== -1; index = tekst.indexOf('[', index + 1))
    aantal += tekst.slice(index + 1).split(']').length - 1;
  return aantal;
}

/**
 * The regex of the text from the start index on, once per start index in the memo.
 * @param {string} tekst @param {number} start @param {GlobStand} stand
 */
function regexVanaf(tekst, start, stand) {
  const bekend = stand.memo.get(start);
  if (bekend !== undefined) return bekend;
  let uit = '';
  let index = start;
  while (index < tekst.length) {
    const teken = tekst[index] ?? '';
    if (teken === '[' && stand.ruim && tekst.includes(']', index + 1)) {
      uit += ruimeKlasse(tekst, index, stand);
      break;
    }
    const klasse = teken === '[' ? globKlasseRegex(tekst, index) : null;
    stand.glob ||= klasse !== null || teken === '*' || teken === '?';
    uit += klasse === null ? stand.teken(teken) : klasse.regex;
    index = klasse === null ? index + 1 : klasse.eind + 1;
  }
  stand.memo.set(start, uit);
  return uit;
}

/**
 * The readings of a `[` that is read broadly (`globTekstRegex`): literally, as a bash class and as one arbitrary
 * character up to every `]` after it.
 * @param {string} tekst @param {number} index @param {GlobStand} stand
 */
function ruimeKlasse(tekst, index, stand) {
  stand.glob = true;
  const lezingen = [stand.teken('[') + regexVanaf(tekst, index + 1, stand)];
  const klasse = globKlasseRegex(tekst, index);
  if (klasse !== null) lezingen.push(klasse.regex + regexVanaf(tekst, klasse.eind + 1, stand));
  for (let sluit = tekst.indexOf(']', index + 1); sluit !== -1; sluit = tekst.indexOf(']', sluit + 1))
    lezingen.push(stand.elk + regexVanaf(tekst, sluit + 1, stand));
  return `(?:${lezingen.join('|')})`;
}

/**
 * A word (value from `Command.words`) that is `$TMPDIR` or `${TMPDIR}`, or starts with `$TMPDIR/` and expands nothing
 * after that. Counts only together with `tmpdirLetterlijk`.
 * @param {string} word
 */
export function tmpdirWoord(word) {
  return /^(?:\$TMPDIR|\$\{TMPDIR\})$|^\$TMPDIR\/[^$`]*$/.test(word);
}

/**
 * @param {string} script
 * @param {HeredocBody[]} [bodies] receives the body ranges of the heredocs the reader skips (ADR 0086)
 * @param {boolean} [oud] the reader from before spec rolhek-herstel: `#` only after whitespace, no word groups for
 *   `${…}`, `$[…]` and backticks; `parseCommands` takes it into the union (review B1, B2)
 * @returns {Token[]}
 */
export function tokenize(script, bodies = [], oud = false) {
  /** @type {Token[]} */
  const tokens = [];
  /** @type {Heredoc[]} */
  const heredocs = [];
  let index = 0;
  // Inside an arithmetic command `(( … ))` `#` is no comment (spec rolhek-herstel/AC-4).
  let reken = false;
  while (index < script.length) {
    const char = script[index] ?? '';
    if (char === ' ' || char === '\t') {
      index += 1;
    } else if (char === '\\' && script[index + 1] === '\n') {
      // A continuation between words is no (empty) word; so `argv[0]` stays the real command word (review R4-2).
      index += 2;
    } else if (commentaarBegint(script, index, { oud, reken })) {
      while (index < script.length && script[index] !== '\n') index += 1;
    } else {
      reken = rekenNa(script, index, { oud, reken });
      index = nextToken(script, index, { tokens, heredocs, bodies, oud });
    }
  }
  return tokens;
}

/**
 * Whether a comment starts at `index` (the start of a token). New reading: every `#` here starts a new word (after
 * whitespace or an operator; `a#b` is read by `readWord` as a whole), and is then for bash a comment up to the line
 * end, also right after `;`, `&&`, `(` or a redirect (lesson #617, spec rolhek-herstel/AC-4), except inside
 * `(( … ))`. Old reading: only after whitespace.
 * @param {string} script @param {number} index @param {{ oud: boolean, reken: boolean }} toestand
 */
function commentaarBegint(script, index, { oud, reken }) {
  if (script[index] !== '#') return false;
  return oud ? index === 0 || /[ \t\n]/.test(script[index - 1] ?? '') : !reken;
}

/**
 * Whether the reader after the token at `index` stands inside an arithmetic command `(( … ))` (only the new reading).
 * @param {string} script @param {number} index @param {{ oud: boolean, reken: boolean }} toestand
 */
function rekenNa(script, index, { oud, reken }) {
  if (!oud && script.startsWith('((', index)) return true;
  return reken && !script.startsWith('))', index);
}

// A quoted delimiter: quotes or backslash, and no `$` or backtick. `$'…'` fails closed: the reader decodes no ANSI-C
// escapes (it reads `$'E'` as `$E`), bash does.
const DELIMITER_AANGEHAALD = /^[^$`\n]*['"\\][^$`\n]*$/;
// Arithmetic brackets and `[[`: a `<<` in them is a shift or a pattern, no heredoc (ADR 0086).
const REKEN_CONTEXT = /\(\(|\[\[|\$\[/;

// A bracket in quotes is text for bash; counted with and without them, so that a misread quote hides no `((`.
const QUOTED_TEXT = /\\[^]|'[^']*'|"(?:\\[^]|[^"\\])*"/g;

/** Whether a `((` in the text still has both of its brackets open at the end. @param {string} before */
function insideArithmetic(before) {
  let open = 0;
  for (let index = before.length - 1; index >= 0; index -= 1) {
    open += before[index] === '(' ? 1 : before[index] === ')' ? -1 : 0;
    if (open >= 2 && before.startsWith('((', index)) return true;
  }
  return false;
}

/**
 * Reads the token at `index`, adds it and returns the position after it. After a line end it skips open heredocs.
 * @param {string} script
 * @param {number} index
 * @param {{ tokens: Token[], heredocs: Heredoc[], bodies: HeredocBody[], oud: boolean }} state
 */
function nextToken(script, index, { tokens, heredocs, bodies, oud }) {
  const descriptor = /^\d+(?=[<>])/.exec(script.slice(index))?.[0] ?? '';
  const op = OPERATORS.find((candidate) => script.startsWith(candidate, index + descriptor.length));
  if (op === undefined) {
    const word = readWord(script, index, oud);
    const previous = tokens.at(-1);
    const raw = script.slice(index, word.end);
    /** @type {Token} */
    const token = { kind: 'word', value: word.value, expands: word.expands, pattern: word.pattern, raw };
    if (previous?.kind === 'op' && (previous.value === '<<' || previous.value === '<<-'))
      heredocs.push({
        delimiter: word.value,
        strip: previous.value === '<<-',
        quoted: /['"\\]/.test(raw),
        letterlijk: DELIMITER_AANGEHAALD.test(raw) && !REKEN_CONTEXT.test(script.slice(0, index)),
        unsure: insideArithmetic(script.slice(0, index)) || insideArithmetic(script.slice(0, index).replace(QUOTED_TEXT, '')) ? '`<<` inside `((`' : PLAIN_DELIMITER.test(raw) ? undefined : 'a here-document delimiter that is no plain name',
        token,
      });
    tokens.push(token);
    return word.end;
  }
  tokens.push({ kind: 'op', value: op });
  const end = index + descriptor.length + op.length;
  return op === '\n' && heredocs.length > 0 ? skipHeredocBodies(script, end, { heredocs: heredocs.splice(0), bodies }) : end;
}

/**
 * Skips the text of the heredocs that started on the previous line; returns the position after the last closing line
 * and records the body range per heredoc. Without a closing line the body runs to the end and is never literal.
 * @param {string} script
 * @param {number} from
 * @param {{ heredocs: Heredoc[], bodies: HeredocBody[] }} state
 */
function skipHeredocBodies(script, from, { heredocs, bodies }) {
  let index = from;
  for (const { delimiter, strip, quoted, letterlijk, unsure, token } of heredocs) {
    const start = index;
    let bodyEinde = script.length;
    let gesloten = false;
    while (index < script.length) {
      const lijnStart = index;
      const end = script.indexOf('\n', index);
      const line = script.slice(index, end === -1 ? script.length : end);
      index = end === -1 ? script.length : end + 1;
      if ((strip ? line.replace(/^\t+/, '') : line) === delimiter) {
        bodyEinde = lijnStart;
        gesloten = true;
        break;
      }
    }
    token.body = hereBody(script.slice(start, bodyEinde), { strip, quoted });
    // Without quotes bash joins the lines first, so a delimiter after a `\` does not end the body.
    const joined = !quoted && script.slice(start, bodyEinde).includes('\\\n');
    bodies.push({
      start,
      end: bodyEinde,
      letterlijk: letterlijk && gesloten,
      unsure: unsure ?? (joined ? 'a line continuation in a here-document without quotes around its delimiter' : undefined),
    });
  }
  return index;
}

/**
 * Reads one word; removes quotes and escapes. `$(…)` stays literal in the word. `pattern`: the value with quoted glob,
 * brace and tilde characters as `QUOTED`; `parseCommands` uses that form only without `ONZEKERE_TEKST`.
 * @param {string} script
 * @param {number} start
 * @param {boolean} oud see `tokenize`
 */
function readWord(script, start, oud) {
  let value = '';
  let pattern = '';
  let expands = false;
  let index = start;
  while (index < script.length) {
    const char = script[index] ?? '';
    // Bash splits words only on space, tab, newline and metacharacters; other whitespace (`\r`, `\v`, U+00A0, U+2028) belongs to the word (#604).
    if (/[ \t\n;&|<>()]/.test(char)) break;
    const part = wordPart(script, index, { char, oud });
    // Outside single quotes the shell expands `$` and backticks; inside double quotes too, unless escaped.
    if (char === '$' || char === '`' || (char === '"' && /[$`]/.test(script.slice(index + 1, part.end - 1).replace(/\\./g, ''))))
      expands = true;
    value += part.text;
    pattern += char === "'" || char === '"' ? part.text.replace(/[*?[{,~]/g, QUOTED) : part.text;
    index = part.end;
  }
  return { value, end: index, expands, pattern };
}

/**
 * @param {string} script
 * @param {number} index
 * @param {{ char: string, oud: boolean }} teken the character at `index`; `oud`: see `tokenize`
 * @returns {{ text: string, end: number }}
 */
function wordPart(script, index, { char, oud }) {
  // `\` + line end is a continuation: bash removes both and joins the lines (`g\⏎[h]` is `g[h]`).
  if (char === '\\' && script[index + 1] === '\n') return { text: '', end: index + 2 };
  if (char === '\\') return { text: script[index + 1] ?? '', end: index + 2 };
  if (char === "'" || char === '"') {
    const close = findClose(script, index + 1, char);
    const inner = script.slice(index + 1, close);
    return { text: char === '"' ? inner.replace(/\\(["\\$`])/g, '$1') : inner, end: close + 1 };
  }
  if (char === '$' && script[index + 1] === '(') {
    const close = findParen(script, index + 2);
    return { text: script.slice(index, close + 1), end: close + 1 };
  }
  // `${…}`, `$[…]` and backticks belong to the word with their content: bash does not break on whitespace or a
  // metacharacter inside them, and `#` in them is no comment (lesson #617, spec rolhek-herstel/AC-4).
  if (oud) return { text: char, end: index + 1 };
  const paar = char === '$' ? { '{': '}', '[': ']' }[script[index + 1] ?? ''] : undefined;
  if (paar !== undefined) {
    const close = findPaar(script, index + 2, paar);
    return { text: script.slice(index, close + 1), end: close + 1 };
  }
  if (char === '`') {
    const close = findClose(script, index + 1, '`');
    return { text: script.slice(index, close + 1), end: close + 1 };
  }
  return { text: char, end: index + 1 };
}

/**
 * The closer of `${` or `$[` (the opener stands right before `from`), with nesting of the same opener.
 * @param {string} script @param {number} from @param {string} sluit
 */
function findPaar(script, from, sluit) {
  const open = script[from - 1];
  let depth = 1;
  for (let index = from; index < script.length; index += 1) {
    const char = script[index];
    // Like `parse_matched_pair` in bash: quotes, `$(…)` and backticks do not close the group (review B2, B3).
    if (char === '\\') index += 1;
    else if (char === "'" || char === '"' || char === '`') index = findClose(script, index + 1, char);
    else if (char === '$' && script[index + 1] === '(') index = findParen(script, index + 2);
    else if (char === open) depth += 1;
    else if (char === sluit && (depth -= 1) === 0) return index;
  }
  return script.length;
}

/**
 * @param {string} script
 * @param {number} from
 * @param {string} quote
 */
function findClose(script, from, quote) {
  let index = from;
  while (index < script.length && script[index] !== quote) index += quote === '"' && script[index] === '\\' ? 2 : 1;
  return index;
}

/**
 * @param {string} script
 * @param {number} from
 */
function findParen(script, from) {
  let depth = 1;
  for (let index = from; index < script.length; index += 1) {
    if (script[index] === '(') depth += 1;
    if (script[index] === ')') depth -= 1;
    if (depth === 0) return index;
  }
  return script.length;
}

/**
 * The program name without path: `/usr/bin/gh` and `./gh` are plain `gh` for a refusal (V-13). Only for what the role
 * gate refuses or sees as a write target (also `gh.exe` under WSL); a permission (such as the read commands of the
 * reviewer) looks at the word itself, and `pathWrappers` reports wrappers with a path, so that `./env` releases no read
 * command.
 * @param {string} word
 */
export function programName(word) {
  return word
    .slice(word.lastIndexOf('/') + 1)
    .replace(/\.exe$/i, '')
    .toLowerCase();
}

/**
 * Reserved words after which a command follows in the same segment (spec rolhek-aanvalscorpus, AC-2): `{ b; }`,
 * `if b`, `then b`, `do b`, `while b`, `! b`. `function NAAM` is separate (`splitCommand`); with `f() { b; }`
 * `parseCommands` already splits on the brackets, so that `{ b` is a segment of its own. A function body counts as if
 * it runs (R-ROLE-11).
 */
const SLEUTELWOORDEN = new Set(['{', '!', 'if', 'then', 'elif', 'else', 'do', 'while', 'until']);

/**
 * The options of one launcher, each list separated by spaces. `values` and `dirs` take a value (`dirs`: the directory
 * the command starts in), `none` runs no command. `number`: `-<n>` and `--<n>` are flags. `word`: one word stands before
 * the command; for `flock` it is the lock file (`lock`).
 * @typedef {{ flags?: string, values?: string, dirs?: string, none?: string, number?: true, word?: true, lock?: true }} Launcher
 */
/**
 * Programs and shell words that start the command after them (spec gate-launchers). An option outside this table is
 * unknown: the role gate then does not see what runs.
 * @type {ReadonlyMap<string, Launcher>}
 */
const LAUNCHERS = new Map(Object.entries({
  sudo: {
    flags: '-A -B -E -H -k -n -P -S --askpass --bell --preserve-env --set-home --reset-timestamp --non-interactive --preserve-groups --stdin',
    values: '-C -g -p -r -t -T -u -U --close-from --group --prompt --role --type --command-timeout --user --other-user',
    dirs: '-D --chdir',
    none: '-K -l -v -V --remove-timestamp --list --validate',
  },
  doas: { flags: '-n', values: '-u' },
  env: { flags: '-i - -0 -v --ignore-environment --null --debug', values: '-u -a --unset --argv0', dirs: '-C --chdir' },
  command: { flags: '-p', none: '-v -V' },
  exec: { flags: '-c -l', values: '-a' },
  time: { flags: '-p -v --portability --verbose', values: '-f --format' },
  nohup: {},
  nice: { values: '-n --adjustment', number: true },
  ionice: { flags: '-t --ignore', values: '-c -n --class --classdata', none: '-p --pid' },
  timeout: { flags: '-f -p -v --foreground --preserve-status --verbose', values: '-k -s --kill-after --signal', word: true },
  stdbuf: { values: '-i -o -e --input --output --error' },
  setsid: { flags: '-c -w --ctty --wait' },
  flock: {
    flags: '-e -F -n -o -s -u -x --exclusive --no-fork --nonblock --close --shared --unlock --verbose',
    values: '-w --timeout --wait',
    word: true,
    lock: true,
  },
}));

export const LAUNCHER_NAMES = [...LAUNCHERS.keys()];
// Without an option a release can still hold behind these; behind every other launcher nothing is released.
const RELEASING = new Set(['sudo', 'env', 'command', 'time', 'nohup', 'exec', 'nice']);
// Shell words have no `--help` or `--version` that replaces the command.
const SHELL_LAUNCHERS = new Set(['command', 'exec', 'time']);

/**
 * @param {string} name @param {string} option one option without value
 * @returns {'flag' | 'value' | 'dir' | 'none' | null}
 */
function optionKind(name, option) {
  const launcher = LAUNCHERS.get(name) ?? {};
  const has = (/** @type {string | undefined} */ list) => list?.split(' ').includes(option) === true;
  if ((option === '--help' || option === '--version') && !SHELL_LAUNCHERS.has(name)) return 'none';
  if (has(launcher.flags) || (launcher.number === true && /^--?\d+$/.test(option))) return 'flag';
  if (has(launcher.values)) return 'value';
  if (has(launcher.dirs)) return 'dir';
  return has(launcher.none) ? 'none' : null;
}

/** @typedef {{ used: number, dir?: string | undefined } | 'none' | null} Option */

/**
 * One option word: how many words it takes and the directory it sets; `'none'`: no command runs; null: unknown.
 * @param {string} name @param {string} word @param {string | undefined} next
 * @returns {Option}
 */
function readOption(name, word, next) {
  return word.startsWith('--') || word === '-' || /^-\d+$/.test(word) ? readWhole(name, word, next) : readCluster(name, word, next);
}

/** A long option, `-` or `-<n>`: one option as a whole. @param {string} name @param {string} word @param {string | undefined} next @returns {Option} */
function readWhole(name, word, next) {
  const [option = ''] = word.split('=');
  const attached = word.includes('=');
  const kind = optionKind(name, option);
  if (kind === null || kind === 'none') return kind;
  if (kind === 'flag') return attached && option !== '--preserve-env' ? null : { used: 1 };
  const value = attached ? word.slice(option.length + 1) : next;
  return { used: attached ? 1 : 2, dir: kind === 'dir' ? value : undefined };
}

/**
 * A short cluster, letter by letter; a value option takes the rest of the word or else the next word.
 * @param {string} name @param {string} word @param {string | undefined} next @returns {Option}
 */
function readCluster(name, word, next) {
  for (let at = 1; at < word.length; at += 1) {
    const kind = optionKind(name, `-${word[at] ?? ''}`);
    if (kind === null || kind === 'none') return kind;
    if (kind === 'flag') continue;
    const rest = word.slice(at + 1);
    return { used: rest === '' ? 2 : 1, dir: kind === 'dir' ? rest || next : undefined };
  }
  return { used: 1 };
}

/** @param {string | null} base @param {string} dir */
function joinDir(base, dir) {
  return base === null || dir.startsWith('/') ? dir : `${base}/${dir}`;
}

/**
 * After `--` sudo runs a word with `=` as the program; `env` still reads an assignment there. That word, or null.
 * @param {string} name @param {string} word
 */
const programWithEquals = (name, word) => (name === 'sudo' && /^[^/].*=|^=/s.test(word) ? word : null);

/**
 * The options of the launcher from `start` on: `index` is the word after them, or the unknown one.
 * @param {readonly string[]} words @param {number} start @param {string} name
 * @returns {{ index: number, dir: string | null, unknown: string | null }}
 */
function readOptions(words, start, name) {
  let index = start;
  /** @type {string | null} */
  let dir = null;
  while (index < words.length) {
    const word = words[index] ?? '';
    if (word === '--') return { index: index + 1, dir, unknown: programWithEquals(name, words[index + 1] ?? '') };
    if (!word.startsWith('-')) break;
    const option = readOption(name, word, words[index + 1]);
    if (option === null) return { index, dir, unknown: word };
    if (option === 'none') return { index: words.length, dir, unknown: null };
    dir = option.dir ?? dir;
    index += option.used;
  }
  return { index, dir, unknown: null };
}

/**
 * Removes the launcher at `at` with its options and the word before the command, and records it in `found`.
 * @param {readonly string[]} words @param {number} at @param {Split} found
 * @returns {number} where the command starts
 */
function removeLauncher(words, at, found) {
  const word = words[at] ?? '';
  const name = programName(word);
  if (name !== word) found.pathWrappers.push(word);
  const { index, dir, unknown } = readOptions(words, at + 1, name);
  if (index > at + 1 || unknown !== null || !RELEASING.has(name)) found.closed.push(name);
  if (unknown !== null) {
    found.unknown = { launcher: name, option: unknown };
    return index;
  }
  const launcher = LAUNCHERS.get(name);
  const before = words[index];
  // `flock 9` without a command locks a descriptor, not a file.
  if (launcher?.lock === true && before !== undefined && (words.length > index + 1 || !/^\d+$/.test(before)))
    found.locks.push(joinDir(found.chdir, before));
  if (dir !== null) found.chdir = joinDir(found.chdir, dir);
  return launcher?.word === true ? index + 1 : index;
}

/**
 * @typedef {{ assignments: string[], argv: string[], pathWrappers: string[], closed: string[], chdir: string | null,
 *   locks: string[], unknown: { launcher: string, option: string } | null }} Split
 */

// A word before the command that sets a variable: `A=1` or `A+=1`.
export const ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*\+?=/;

/**
 * Behind `env` and `sudo` every word with `=` before the command is an assignment, whatever the name; `sudo` runs a
 * word that starts with `/`. @param {string} launcher @param {string} word
 */
function namesVariable(launcher, word) {
  return word.includes('=') && (launcher === 'env' || (launcher === 'sudo' && !word.startsWith('/')));
}

/**
 * The words of the actual command: without preceding keywords (`{`, `if`, `do`, `!`, `function NAAM`), variables
 * (`A=1 cmd`) and launchers with their options (`env -i`, `timeout 5`). A keyword also drops out after an assignment or launcher, where bash does not
 * read it as a keyword: then the role gate at most refuses more (R-ROLE-11).
 * `pathWrappers`: removed launchers with a path (`/usr/bin/env`, `./env`); that can be any program.
 * `closed`: removed launchers behind which nothing is released, in removal order. `chdir`: the directory a launcher
 * starts the command in. `locks`: lock files of `flock`, already joined with the directory where that `flock` stands.
 * `unknown`: the first option outside the launcher table, a word with `-` where the command is expected after a
 * launcher, or a word with `=` after `sudo --` (spec gate-launchers).
 * @param {readonly string[]} words
 * @param {string | null} [from] the directory the words start in (`launchedCommands`); `chdir` begins there
 * @returns {Split}
 */
export function splitCommand(words, from = null) {
  /** @type {Split} */
  const found = { assignments: [], argv: [], pathWrappers: [], closed: [], chdir: from, locks: [], unknown: null };
  let index = 0;
  let launcher = '';
  while (index < words.length && found.unknown === null) {
    const word = words[index] ?? '';
    // `function NAAM`: the name drops out too; the body (`{ b`) follows in the same segment.
    if (launcher !== '' && word.startsWith('-')) found.unknown = { launcher, option: word };
    else if (SLEUTELWOORDEN.has(word)) index += 1;
    else if (word === 'function') index += 2;
    else if (ASSIGNMENT.test(word) || namesVariable(launcher, word)) {
      found.assignments.push(word);
      index += 1;
    } else if (LAUNCHERS.has(programName(word))) {
      launcher = programName(word);
      index = removeLauncher(words, index, found);
    } else break;
  }
  found.argv = words.slice(index);
  return found;
}

/** @typedef {{ writes: string[], deletes: string[], trees?: string[], indexOnly?: boolean }} Targets */

/**
 * Files a command writes or deletes (redirect, tee, sed -i, perl -i, cp, mv, ln, rm, touch, truncate, dd,
 * find -delete/-fprint/-fls, awk output and -i inplace, sort -o, git checkout/restore/rm/mv) and the lock file of
 * `flock`. Paths as written, joined with the directory of a launcher; the
 * role gate makes them relative to the repo. `trees`: write targets for which a directory with everything under it
 * counts (`cp -r x map`). `indexOnly`: the own targets (not the redirects) touch only the git index
 * (`git restore --staged`).
 * @param {Command} command
 * @param {string | null} [from] the directory the words start in (`launchedCommands`)
 * @returns {Targets}
 */
export function writeTargets(command, from = null) {
  const { argv, chdir, locks } = splitCommand(command.words, from);
  const [word = '', ...args] = argv;
  const targets = fileTargets(programName(word), args);
  // The command's own targets count from the directory the launcher sets; the shell opens redirects before it.
  const vanaf = (/** @type {string[]} */ paden) => paden.map((pad) => joinDir(chdir, pad));
  return {
    writes: [...command.redirects, ...locks, ...vanaf(targets.writes)],
    deletes: vanaf(targets.deletes),
    trees: vanaf(targets.trees ?? []),
    ...(targets.indexOnly === true ? { indexOnly: true } : {}),
  };
}

const DIRECTORY_WRITERS = new Set(['cp', 'mv', 'ln', 'install']);

/**
 * @param {string} program
 * @param {string[]} args
 * @returns {Targets}
 */
function fileTargets(program, args) {
  const operands = args.filter((arg) => !arg.startsWith('-'));
  const directory = DIRECTORY_WRITERS.has(program) ? targetDirectory(args) : null;
  switch (program) {
    case 'tee':
    case 'touch':
    case 'truncate':
      return { writes: operands, deletes: [] };
    case 'rm':
    case 'unlink':
    case 'rmdir':
      return { writes: [], deletes: operands };
    case 'cp':
    case 'install': {
      const writes = directory === null ? operands.slice(-1) : [directory];
      return { writes, deletes: [], trees: args.some((arg) => RECURSIVE.test(arg)) ? writes : [] };
    }
    case 'find':
      return findTargets(args);
    case 'awk':
    case 'gawk':
    case 'mawk':
    case 'nawk':
      return { writes: awkTargets(args), deletes: [] };
    case 'sort':
      return { writes: sortOutputs(args), deletes: [] };
    case 'mv':
      return { writes: directory === null ? operands.slice(-1) : [directory], deletes: directory === null ? operands.slice(0, -1) : operands };
    case 'ln':
      return { writes: directory === null ? operands : [...operands, directory], deletes: [] };
    case 'dd':
      return { writes: args.filter((arg) => arg.startsWith('of=')).map((arg) => arg.slice(3)), deletes: [] };
    case 'sed':
    case 'perl':
      return { writes: inPlaceFiles(program, args), deletes: [] };
    case 'git':
      return gitTargets(args);
    default:
      return { writes: [], deletes: [] };
  }
}

/** GNU cp/mv/ln/install choose with -t/--target-directory another write target than the last operand. @param {readonly string[]} args */
function targetDirectory(args) {
  for (const [index, arg] of args.entries()) {
    if (arg === '--') break;
    const option = arg.split('=')[0] ?? '';
    if (option.length > 2 && '--target-directory'.startsWith(option))
      return arg.includes('=') ? arg.slice(option.length + 1) : (args[index + 1] ?? null);
    const short = /^-[a-su-zA-Z]*t(.*)$/.exec(arg);
    if (short !== null) return short[1] || (args[index + 1] ?? null);
  }
  return null;
}

const RECURSIVE = /^(?:-[a-zA-Z]*[rRa][a-zA-Z]*|--recursive|--archive)$/;
const FIND_PREFIX = new Set(['-H', '-L', '-P']);
const FIND_OUTPUTS = new Set(['-fprint', '-fprint0', '-fprintf', '-fls']);

/**
 * `find`: `-fprint`/`-fprint0`/`-fprintf`/`-fls` write the file after it; `-delete` removes what is under the start
 * paths (without a start path: `.`). The role gate decides for a start directory about everything under it.
 * @param {readonly string[]} args
 * @returns {Targets}
 */
function findTargets(args) {
  let index = 0;
  while (FIND_PREFIX.has(args[index] ?? '') || /^-D$|^-O\d*$/.test(args[index] ?? ''))
    index += args[index] === '-D' ? 2 : 1;
  /** @type {string[]} */
  const starts = [];
  while (index < args.length && !/^[-(!,]/.test(args[index] ?? '')) starts.push(args[index++] ?? '');
  const writes = args.flatMap((arg, at) => (FIND_OUTPUTS.has(arg) && at + 1 < args.length ? [args[at + 1] ?? ''] : []));
  return { writes, deletes: args.includes('-delete') ? (starts.length > 0 ? starts : ['.']) : [] };
}

const AWK_VALUE_OPTIONS = new Set(['-v', '-F', '-i', '-l', '--include', '--load', '--assign', '--field-separator']);

/**
 * `awk`: files the program writes to (`print > "x"`, `>> "x"`) and with `-i inplace` the input files. A program from a
 * file (`-f`) or a non-literal target the role gate does not see (safety net, framework §8).
 * @param {readonly string[]} args
 */
function awkTargets(args) {
  let inplace = false;
  let programFile = false;
  /** @type {string[]} */
  const sources = [];
  /** @type {string[]} */
  const operands = [];
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index] ?? '';
    if (/^(?:-i|--include=?)inplace$/.test(arg) || (['-i', '--include'].includes(arg) && args[index + 1] === 'inplace'))
      inplace = true;
    if (/^-[fE]/.test(arg) || arg.startsWith('--file')) programFile = true;
    // Program text through `-e`/`--source`, single or attached (`-e'…'`, `--source='…'`); then there is no positional program.
    if (arg === '-e' || arg === '--source') sources.push(args[index + 1] ?? '');
    else if (/^-e./.test(arg)) sources.push(arg.slice(2));
    else if (arg.startsWith('--source=')) sources.push(arg.slice('--source='.length));
    if (AWK_VALUE_OPTIONS.has(arg) || ['-f', '-E', '--file', '-e', '--source'].includes(arg)) index += 1;
    else if (!arg.startsWith('-') || arg === '-') operands.push(arg);
  }
  const positioneel = !programFile && sources.length === 0;
  const [program = '', ...files] = positioneel ? operands : ['', ...operands];
  const redirects = [program, ...sources].flatMap((text) => [...text.matchAll(/>>?\s*(?:\(\s*)?"([^"]+)"/g)].map((match) => match[1] ?? ''));
  return [...redirects, ...(inplace ? files : [])];
}

/**
 * `sort -o f`, `-of`, `--output=f`, `--output f` (also abbreviations from `--o` on).
 * @param {readonly string[]} args
 */
function sortOutputs(args) {
  return args.flatMap((arg, index) => {
    const option = arg.split('=')[0] ?? '';
    if (option.length > 2 && option.startsWith('--o') && '--output'.startsWith(option))
      return [arg.includes('=') ? arg.slice(option.length + 1) : (args[index + 1] ?? '')];
    // Read the cluster up to the first `o`; `-k`, `-t`, `-S` and `-T` take the rest as value (`-to x` is a separator).
    const short = /^-(?:(?![ktSTo])[a-zA-Z])*o(.*)$/.exec(arg);
    return short === null || arg.startsWith('--') ? [] : [short[1] || (args[index + 1] ?? '')];
  });
}

/**
 * The letters of a short cluster up to one with a value: `script` holds the script, `value` a folder or a length. The
 * others that end `plain` take the rest of the word, as the suffix behind `i`. `-0777` and `-CSD` of perl take only their
 * own characters.
 */
const CLUSTERS = {
  sed: { plain: /^[^efil]*/, script: 'ef', value: 'l' },
  perl: { plain: /^(?:0x[\da-fA-F]*|C[IOEioADSLa\d]*|[^eEiIMmFxD:])*/, script: 'eE', value: 'I' },
};

/**
 * What an option of `sed` or `perl` takes: whether it holds the script, and whether its value is the next word.
 * @param {string} program
 * @param {string} arg
 * @returns {{ script: boolean, next: boolean, inPlace: boolean }} `inPlace`: a short `-i`
 */
function inPlaceOption(program, arg) {
  if (arg.startsWith('--')) {
    const [name = '', ...value] = arg.split('=');
    const script = longOption(name, '--expression', 3) || longOption(name, '--file', 4);
    return { script, next: value.length === 0 && (script || longOption(name, '--line-length', 3)), inPlace: false };
  }
  const { plain, script: scripts, value } = CLUSTERS[program === 'sed' ? 'sed' : 'perl'];
  const rest = arg.slice(1).replace(plain, '');
  const letter = rest[0] ?? ' ';
  const script = scripts.includes(letter);
  // `l` takes no value in the `sed` of macOS, so an `i` behind it counts; GNU `sed` refuses such a word.
  const inPlace = arg.startsWith('-') && (letter === 'i' || (letter === 'l' && rest.includes('i')));
  return { script, next: rest.length === 1 && (script || value.includes(letter)), inPlace };
}

/**
 * Whether the word behind an option is its value: for `-l` of `sed` only a number, because the `sed` of macOS takes none.
 * @param {string} program
 * @param {string} [word]
 */
function isValue(program, word = '') {
  return program === 'perl' || /^\d+$/.test(word);
}

/**
 * @param {string} program
 * @param {string} arg
 */
function isInPlace(program, arg) {
  if (arg.startsWith('--')) return program === 'sed' && longOption(arg.split('=')[0] ?? '', '--in-place', 3);
  return inPlaceOption(program, arg).inPlace;
}

/**
 * `sed -i`/`perl -pi`: the files after the script (or after `-e`/`-f`, also with the script attached). After `--`, and for
 * `perl` after the first operand, every word is an operand.
 * @param {string} program
 * @param {string[]} args
 */
function inPlaceFiles(program, args) {
  if (!args.some((arg) => isInPlace(program, arg))) return [];
  /** @type {string[]} */
  const operands = [];
  let scriptGiven = false;
  let onlyOperands = false;
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index] ?? '';
    if (onlyOperands || arg === '-' || !arg.startsWith('-')) {
      operands.push(arg);
      onlyOperands ||= program === 'perl';
    } else if (arg === '--') onlyOperands = true;
    else {
      const { script, next } = inPlaceOption(program, arg);
      scriptGiven ||= script;
      if (next && (script || isValue(program, args[index + 1]))) index += 1;
    }
  }
  return scriptGiven ? operands : operands.slice(1);
}

/**
 * @param {string[]} args
 * @returns {Targets}
 */
function gitTargets(args) {
  const { subcommand, rest } = gitSubcommand(args);
  const operands = rest.filter((arg) => !arg.startsWith('-'));
  switch (subcommand) {
    // checkout and restore with a directory as path overwrite everything under it: `trees`.
    case 'checkout': {
      const dashdash = rest.indexOf('--');
      const writes = dashdash === -1 ? [] : rest.slice(dashdash + 1);
      return { writes, deletes: [], trees: writes };
    }
    case 'restore': {
      const writes = withoutSource(rest);
      // `--staged`/`-S` without `--worktree`/`-W` touches only the index, not the worktree. A short cluster counts up to
      // the `s` (it takes a ref as value: `-sStable`); long options also as abbreviation (`--stag`, `--work`). Doubt =
      // worktree. After `--` only paths follow, also when they start with `-`.
      const opties = rest.includes('--') ? rest.slice(0, rest.indexOf('--')) : rest;
      const alleenIndex = opties.some((arg) => longOption(arg, '--staged', 4) || /^-[a-rt-zA-Z]*S/.test(arg)) &&
        !opties.some((arg) => longOption(arg, '--worktree', 3) || /^-[a-rt-zA-Z]*W/.test(arg));
      return { writes, deletes: [], trees: alleenIndex ? [] : writes, ...(alleenIndex ? { indexOnly: true } : {}) };
    }
    case 'rm':
      return { writes: [], deletes: operands };
    case 'mv':
      return { writes: operands.slice(-1), deletes: operands.slice(0, -1) };
    default:
      return { writes: [], deletes: [] };
  }
}

/**
 * A long option or an abbreviation of it of at least `min` characters (git accepts unique abbreviations).
 * @param {string} arg @param {string} option @param {number} min
 */
function longOption(arg, option, min) {
  return arg.length >= min && option.startsWith(arg);
}

/**
 * `git restore -s <tree> a b` → `a`, `b`.
 * @param {string[]} rest
 */
function withoutSource(rest) {
  const dashdash = rest.indexOf('--');
  const opties = dashdash === -1 ? rest : rest.slice(0, dashdash);
  const paden = dashdash === -1 ? [] : rest.slice(dashdash + 1);
  return [...opties.filter((arg, index) => !arg.startsWith('-') && opties[index - 1] !== '-s' && opties[index - 1] !== '--source'), ...paden];
}

export const GIT_OPTIONS_WITH_VALUE = new Set(['-C', '-c', '--config-env', '--git-dir', '--work-tree', '--namespace', '--exec-path', '--attr-source', '--shallow-file', '--super-prefix']);

/**
 * `git -C x -c a=b commit …` → subcommand `commit`, with the global settings of `-c` and `--config-env` separate.
 * @param {readonly string[]} args
 */
export function gitSubcommand(args) {
  /** @type {string[]} */
  const config = [];
  let index = 0;
  while (index < args.length) {
    const arg = args[index] ?? '';
    if (!arg.startsWith('-')) break;
    if (arg === '-c' || arg === '--config-env') config.push(args[index + 1] ?? '');
    else if (arg.startsWith('-c') || arg.startsWith('--config-env')) config.push(arg.replace(/^-c|^--config-env=?/, ''));
    index += GIT_OPTIONS_WITH_VALUE.has(arg) ? 2 : 1;
  }
  return { subcommand: args[index] ?? '', rest: args.slice(index + 1), config };
}

/** @typedef {'deny' | 'ask' | 'context' | 'allow'} Uitslag */

/** @type {Readonly<Record<Uitslag, number>>} */
const RANG = { deny: 3, ask: 2, context: 1, allow: 0 };

/**
 * Differential guard of the role gate (spec rolhek-leerpunten/AC-1, AC-3): every key where the new verdict is less
 * strict than the old (deny > ask > context > allow), or missing. A key that is only in `nieuw` does not count.
 * @param {ReadonlyMap<string, Uitslag>} oud
 * @param {ReadonlyMap<string, Uitslag>} nieuw
 * @returns {{ sleutel: string, oud: Uitslag, nieuw: Uitslag | undefined }[]}
 */
export function vergelijkUitslagen(oud, nieuw) {
  /**
   * The keys that became less strict.
   * @type {{ sleutel: string, oud: Uitslag, nieuw: Uitslag | undefined }[]}
   */
  const bevindingen = [];
  for (const [sleutel, vroeger] of oud) {
    const nu = nieuw.get(sleutel);
    if (nu === undefined || RANG[nu] < RANG[vroeger]) bevindingen.push({ sleutel, oud: vroeger, nieuw: nu });
  }
  return bevindingen;
}

/**
 * Per word the highest number of times it occurs in one reading.
 * @param {readonly (readonly string[])[]} lezingen
 */
function maximaPerWoord(lezingen) {
  /** @type {Map<string, number>} */
  const maxima = new Map();
  for (const lezing of lezingen) {
    /** @type {Map<string, number>} */
    const tellen = new Map();
    // An empty first word counts too: a segment with only a redirect (`> lefthook.yml`) is a segment.
    for (const woord of lezing) tellen.set(woord, (tellen.get(woord) ?? 0) + 1);
    for (const [woord, aantal] of tellen) maxima.set(woord, Math.max(maxima.get(woord) ?? 0, aantal));
  }
  return maxima;
}

/**
 * Differential guard of the reader (spec rolhek-leerpunten/AC-2, AC-3): per key every first word that the new readings
 * see less often than the old, as maximum over the readings. When the key is missing in `nieuw`, every word is a
 * finding with `nieuw: undefined`.
 * @param {ReadonlyMap<string, readonly (readonly string[])[]>} oud
 * @param {ReadonlyMap<string, readonly (readonly string[])[]>} nieuw
 * @returns {{ sleutel: string, woord: string, oud: number, nieuw: number | undefined }[]}
 */
export function vergelijkWoorden(oud, nieuw) {
  /** @type {{ sleutel: string, woord: string, oud: number, nieuw: number | undefined }[]} */
  const bevindingen = [];
  for (const [sleutel, lezingen] of oud) {
    const nu = nieuw.get(sleutel);
    const nuMaxima = nu === undefined ? undefined : maximaPerWoord(nu);
    for (const [woord, aantal] of maximaPerWoord(lezingen)) {
      const nieuwAantal = nuMaxima === undefined ? undefined : (nuMaxima.get(woord) ?? 0);
      if (nieuwAantal === undefined || nieuwAantal < aantal) bevindingen.push({ sleutel, woord, oud: aantal, nieuw: nieuwAantal });
    }
  }
  return bevindingen;
}

export const PNPM_OPTIONS_WITH_VALUE = new Set(['-C', '--dir', '-F', '--filter', '--filter-prod', '--reporter', '--loglevel', '--workspace-concurrency', '--test-pattern', '--changed-files-ignore-pattern']);

/**
 * The options of one package launcher, each list separated by spaces; `dirs` take a value, the directory.
 * @typedef {{ flags: string, values: string, dirs?: string }} PackageOptions
 */
/**
 * What the next word without `-` is. `script`: a subcommand or the name of a program or script (pnpm, yarn); `run`:
 * the name of a script; `command`: the command; `npm` and `mise`: only `exec` or `x` leads on; `tools`: the tools of
 * `mise exec`, up to `--`.
 * @typedef {'script' | 'run' | 'command' | 'npm' | 'mise' | 'tools'} Phase
 */
const PNPM = {
  flags: '-s --silent -y --yes --bail --no-bail --if-present -r --recursive -w --workspace-root',
  values: [...PNPM_OPTIONS_WITH_VALUE, '--package'].join(' '),
  dirs: '-C --dir',
};
const NPM = {
  flags: '-y --yes --no --no-install -q --quiet -s --silent',
  values: '--package -w --workspace -C --prefix --registry --loglevel',
};
// `-p` takes a value behind npx, not behind npm.
const NPX = { ...NPM, values: `-p ${NPM.values}` };
const YARN = { flags: '-s --silent', values: '-p --package --registry', dirs: '--cwd' };
const BUNX = { flags: '--bun --no-install --silent --verbose', values: '-p --package --registry --env-file', dirs: '--cwd' };
const MISE = { flags: '-q --quiet -v --verbose -y --yes --silent', values: '-E --env -j --jobs', dirs: '-C --cd' };

/** @type {ReadonlyMap<string, { options: PackageOptions, phase: Phase }>} */
const PACKAGE_LAUNCHERS = new Map([
  ['pnpm', { options: PNPM, phase: 'script' }],
  ['pnpx', { options: PNPM, phase: 'command' }],
  ['yarn', { options: YARN, phase: 'script' }],
  ['npx', { options: NPX, phase: 'command' }],
  ['npm', { options: NPM, phase: 'npm' }],
  ['bunx', { options: BUNX, phase: 'command' }],
  ['mise', { options: MISE, phase: 'mise' }],
]);
// Commands of pnpm and yarn themselves that have the name of another program.
const OWN_COMMANDS = new Set(['env', 'install', 'link', 'ln', 'rm', 'unlink']);
// A directory that the shell still expands is not known here.
const UNREADABLE_DIRECTORY = /[$`*?[{}]|^~/;

/**
 * A place in the line that is still to be read: a start, or the next word of a launcher. `outer` is the directory of
 * the launchers around it, `own` the last one this launcher names. `joined`: pnpm with `-c` gives the words of the start
 * to a shell. `guess`: the reading in which an option without a value takes the next word after all.
 * @typedef {{ start: true, at: number, outer: string | null, joined?: boolean }
 *   | { start: false, at: number, outer: string | null, own: string | null, name: string, phase: Phase, joined?: boolean, guess?: boolean }} Reading
 */

/** A text a launcher gives to a shell, with the words it comes from. @typedef {{ from: string[], text: string, chdir: string | null }} LauncherText */

// The role gate judges at most this many starts of one segment.
export const MAX_LAUNCHED = 32;

/**
 * The commands that a package launcher in these words starts, by their position (spec guard-package-launchers). Every
 * place is read once, depth first and with the first reading of an option first.
 * @param {readonly string[]} words
 * @returns {{ words: string[], chdir: string | null }[]} `words`: a tail of `words`
 */
export function launchedCommands(words) {
  return walkLaunchers(words).starts;
}

/**
 * One walk, so that starts and texts agree on which word is an option of the launcher.
 * @param {readonly string[]} words
 * @returns {{ starts: { words: string[], chdir: string | null }[], texts: LauncherText[] }}
 */
function walkLaunchers(words) {
  /** @type {Map<number, string | null>} */
  const starts = new Map();
  const read = new Set();
  /** @type {Set<number>} */
  const joined = new Set();
  /** @type {LauncherText[]} */
  const texts = [];
  const open = launcherAt(words, 0, null);
  for (let next = open.pop(); next !== undefined; next = open.pop()) {
    if (next.start) {
      // Before the check on a start seen already: another reading can reach it without `-c`.
      if (next.joined) joined.add(next.at);
      if (starts.has(next.at)) continue;
      starts.set(next.at, next.outer);
      open.push(...launcherAt(words, next.at, next.outer));
    } else {
      const key = `${next.name} ${next.phase} ${next.at} ${next.joined} ${next.guess}`;
      if (read.has(key)) continue;
      read.add(key);
      texts.push(...optionText(words, next));
      // Reversed: the last one pushed is read first.
      open.push(...readingsAfter(words, next).reverse());
    }
  }
  for (const at of joined) {
    const from = words.slice(at);
    texts.push({ from, text: from.join(' '), chdir: starts.get(at) ?? null });
  }
  const sorted = [...starts].sort(([one], [other]) => one - other);
  return { starts: sorted.map(([at, chdir]) => ({ words: words.slice(at), chdir })), texts };
}

/** The long option of a launcher whose value goes to a shell; `-c` is the short one. */
const TEXT_OPTIONS = new Map([['npx', '--call'], ['npm', '--call'], ['mise', '--command']]);
// Options of npx and npm without a value: a `-c` behind the word after them belongs to the program, not to npm.
const NPM_NO_VALUE = new Set(['--prefer-offline', '--prefer-online', '--offline', '--ignore-scripts', '--force', '-f', '--legacy-peer-deps', '--verbose']);

// A cluster of short options with a `c` in it, whatever the other letters are.
const C_CLUSTER = /^-[a-zA-Z]*c[a-zA-Z]*$/;

/**
 * What the option in this word gives to a shell: the next word, or a text in the word itself.
 * @param {string} name @param {string} word
 * @returns {{ next: boolean, attached?: string | undefined }}
 */
function textIn(name, word) {
  const long = TEXT_OPTIONS.get(name) ?? '';
  const npm = long === '--call';
  // npm takes `-call` for `--call`.
  const full = npm && /^-call(?:=|$)/.test(word) ? `-${word}` : word;
  if (full === long) return { next: true };
  if (full.startsWith(`${long}=`)) return { next: false, attached: full.slice(long.length + 1) };
  // npm reads a cluster letter by letter and `c` takes the next word; mise takes what stands behind the `c`.
  if (npm && C_CLUSTER.test(full)) return { next: true };
  const rest = (npm ? /^-c(.+)$/s : /^-[a-zA-Z]*?c(.*)$/s).exec(full)?.[1];
  if (rest === '') return { next: true };
  return { next: false, attached: rest?.replace(/^=/, '') };
}

/**
 * The text that the option at this place gives to a shell: the next word, or attached.
 * @param {readonly string[]} words @param {Extract<Reading, { start: false }>} place
 * @returns {LauncherText[]}
 */
function optionText(words, place) {
  if (!TEXT_OPTIONS.has(place.name) || place.guess) return [];
  const word = words[place.at] ?? '';
  const chdir = directoryAt(place);
  const { next, attached } = textIn(place.name, word);
  const text = next ? words[place.at + 1] : attached;
  if (text === undefined) return [];
  return [{ from: [next ? text : word], text, chdir }];
}

/**
 * The package launcher of the command at `from`, behind keywords, assignments and launchers of the shell.
 * @param {readonly string[]} words @param {number} from @param {string | null} chdir
 * @returns {Reading[]}
 */
function launcherAt(words, from, chdir) {
  const split = splitCommand(words.slice(from), chdir);
  const at = words.length - split.argv.length;
  // A version behind the name (`pnpm@9`) counts as the name; an `@` in front is part of it.
  const name = programName(words[at] ?? '').replace(/(?<=.)@.*$/s, '');
  if (name === 'coproc') {
    // With a name, the command starts at the keyword behind it; a name is no keyword itself.
    const named = !SLEUTELWOORDEN.has(words[at + 1] ?? '') && SLEUTELWOORDEN.has(words[at + 2] ?? '');
    const start = at + (named ? 2 : 1);
    return start < words.length ? [{ start: true, at: start, outer: split.chdir }] : [];
  }
  // A start next to the whole command and no launcher of `splitCommand`, which would drop `builtin` and so release what
  // is refused behind it today.
  if (name === 'builtin') {
    const start = at + (words[at + 1] === '--' ? 2 : 1);
    return start < words.length ? [{ start: true, at: start, outer: split.chdir }] : [];
  }
  const launcher = PACKAGE_LAUNCHERS.get(name);
  if (launcher === undefined) return [];
  return [{ start: false, at: at + 1, outer: split.chdir, own: null, name, phase: launcher.phase }];
}

/**
 * What follows from the word at this place, the reading that counts first in front.
 * @param {readonly string[]} words @param {Extract<Reading, { start: false }>} place
 * @returns {Reading[]}
 */
function readingsAfter(words, place) {
  const word = words[place.at];
  if (word === undefined) return [];
  if (word === '--') {
    const at = place.at + 1;
    if (place.phase !== 'tools') return [{ ...place, at }];
    return at < words.length ? [{ start: true, at, outer: directoryAt(place) }] : [];
  }
  return word.startsWith('-') ? afterOption(words, place) : afterWord(word, place);
}

/** @param {{ outer: string | null, own: string | null }} place */
function directoryAt({ outer, own }) {
  return own === null ? outer : joinDir(outer, own);
}

/** @param {string} word @param {Extract<Reading, { start: false }>} place @returns {Reading[]} */
function afterWord(word, place) {
  const phase = phaseAfter(word, place.phase);
  if (phase === null) return [];
  if (phase === 'start') return [{ start: true, at: place.at, outer: directoryAt(place), joined: place.joined === true }];
  return [{ ...place, at: place.at + 1, phase }];
}

/**
 * The phase behind this word; `start`: the command starts at it; null: the launcher starts no command here.
 * @param {string} word @param {Phase} phase
 * @returns {Phase | 'start' | null}
 */
function phaseAfter(word, phase) {
  const exec = word === 'exec' || word === 'x';
  const byName = /[$`]/.test(word) ? null : 'start';
  switch (phase) {
    case 'command':
      return 'start';
    case 'npm':
      return exec ? 'command' : null;
    case 'mise':
      return exec ? 'tools' : null;
    case 'tools':
      return 'tools';
    case 'run':
      return byName;
    default:
      if (word === 'exec' || word === 'dlx') return 'command';
      if (word === 'run' || word === 'run-script') return 'run';
      return OWN_COMMANDS.has(word) ? null : byName;
  }
}

/**
 * The option at this place. One outside the table may or may not take the next word, so it gives both readings; so does
 * one without a value in front of `true` or `false`.
 * @param {readonly string[]} words @param {Extract<Reading, { start: false }>} place
 * @returns {Reading[]}
 */
function afterOption(words, place) {
  const word = words[place.at] ?? '';
  const table = PACKAGE_LAUNCHERS.get(place.name)?.options ?? { flags: '', values: '' };
  const { kind, attached } = packageOption(table, word);
  const next = words[place.at + 1];
  const skip = (/** @type {number} */ used, own = place.own) => ({ ...place, at: place.at + used, own });
  // The `--` of `mise exec` ends its tools; no option takes it as a value.
  const takesNext = !(place.phase === 'tools' && next === '--');
  const separate = attached === null && takesNext;
  if (kind === null || (kind === 'flag' && isBoolean(next))) return bothReadings(words, place, separate);
  if (kind === 'flag') return [skip(1)];
  const used = separate ? 2 : 1;
  if (kind === 'value') return [skip(used)];
  return [skip(used, literalDirectory(attached ?? next))];
}

/**
 * The two readings of an option that may or may not take the next word, the one without a value first.
 * @param {readonly string[]} words @param {Extract<Reading, { start: false }>} place
 * @param {boolean} separate there is a next word it can take
 * @returns {Reading[]}
 */
function bothReadings(words, place, separate) {
  const word = words[place.at] ?? '';
  // `pnpm exec -c`, in front of or behind `exec`, is in no table: from here on the start is read as joined. The other
  // reading gives no text of its own, because this `-c` takes no value.
  const pnpm = place.name === 'pnpm' || place.name === 'pnpx';
  const shellMode = pnpm && (/^--shell-mode(?!=false$)(?:=|$)/.test(word) || C_CLUSTER.test(word));
  const one = { ...place, at: place.at + 1, joined: place.joined === true || shellMode };
  if (!separate) return [one];
  const taken = TEXT_OPTIONS.get(place.name) === '--call' && NPM_NO_VALUE.has(word) && !isBoolean(words[place.at + 1]);
  return [one, { ...place, at: place.at + 2, guess: place.guess === true || taken }];
}

/** @param {string | undefined} word */
function isBoolean(word) {
  return word === 'true' || word === 'false';
}

/** The directory as written, or null. An empty one names none: joined with a path it would read as `/`. @param {string | undefined} dir */
function literalDirectory(dir) {
  return !dir || UNREADABLE_DIRECTORY.test(dir) ? null : dir;
}

/**
 * @param {PackageOptions} table @param {string} word
 * @returns {{ kind: 'flag' | 'value' | 'dir' | null, attached: string | null }} `attached`: the value in the word itself
 */
function packageOption({ flags, values, dirs = '' }, word) {
  const has = (/** @type {string} */ list, /** @type {string} */ name) => list.split(' ').includes(name);
  const long = word.startsWith('--');
  // `-Csrc`: a short option with its value attached.
  const short = !long && word.length > 2 && (has(values, word.slice(0, 2)) || has(dirs, word.slice(0, 2)));
  const equals = long ? word.indexOf('=') : -1;
  const name = short ? word.slice(0, 2) : word.slice(0, equals === -1 ? word.length : equals);
  let attached = equals === -1 ? null : word.slice(equals + 1);
  if (short) attached = word.slice(2).replace(/^=/, '');
  if (has(dirs, name)) return { kind: 'dir', attached };
  if (has(values, name)) return { kind: 'value', attached };
  return { kind: has(flags, name) ? 'flag' : null, attached };
}

export const SHELLS = new Set(['bash', 'rbash', 'sh', 'ash', 'dash', 'zsh', 'ksh', 'mksh']);
// The long options of bash. In front of its first short option it takes each with one dash too.
const BASH_LONG_OPTIONS = new Set([
  'debug', 'debugger', 'dump-po-strings', 'dump-strings', 'help', 'init-file', 'login', 'noediting', 'noprofile', 'norc',
  'posix', 'pretty-print', 'protected', 'rcfile', 'restricted', 'rpm-requires', 'verbose', 'version', 'wordexp',
]);
// The role gate judges at most this many different texts per command (spec guard-text-commands).
export const MAX_TEXTS = 32;
// A script file under these is the input of the shell, also written as `//dev/…` or `../../dev/…`.
const INPUT_DEVICE = /^(?:\/|(?:\.\.\/)+)(?:dev|proc)\//;

/**
 * The here-texts that a shell in this segment can read: its own, those behind the groups around it and `stdin`; its own
 * can be on another descriptor. Each once, and one more than the gate judges: a shell with that many is refused.
 * @param {Pick<Command, 'here' | 'group'>} segment @param {readonly HereText[]} [stdin] around the text the segment is in
 * @returns {readonly HereText[]}
 */
export function hereRead({ here = [], group = [] }, stdin = []) {
  const each = new Map([...here, ...group, ...stdin].map((one) => [`${one.sure} ${one.text}`, one]));
  return [...each.values()].slice(0, MAX_TEXTS + 1);
}

/**
 * The texts that one segment hands to a shell (spec guard-text-commands). `sure`: the shell around it fills in nothing
 * more. `sameShell`: the text runs in this shell, so a `cd` in it stays.
 * @typedef {{ text: string, chdir: string | null, sure: boolean, sameShell: boolean }} HandedText
 * @param {Pick<Command, 'words' | 'expanded' | 'here' | 'group'>} segment
 * @param {readonly HereText[]} [stdin] see `hereRead`
 * @returns {HandedText[]}
 */
export function handedTexts(segment, stdin = []) {
  const { words, expanded = [] } = segment;
  /** @param {readonly string[]} from */
  const sureOf = (from) => !from.some((word) => expanded.includes(word));
  const { starts, texts } = walkLaunchers(words);
  /** @type {HandedText[]} */
  const found = texts.map(({ from, text, chdir }) => ({ text, chdir, sure: sureOf(from), sameShell: false }));
  const read = hereRead(segment, stdin);
  for (const start of [{ words: [...words], chdir: null }, ...starts.slice(0, MAX_LAUNCHED)]) {
    const { argv, chdir } = splitCommand(start.words, start.chdir);
    const [word = '', ...args] = argv;
    const program = programName(word);
    for (const { text, from } of SHELLS.has(program) ? shellTexts(args, read) : [])
      found.push({ text, chdir, sure: from !== null && sureOf(from), sameShell: false });
    for (const { text, from } of SAME_SHELL_TEXTS.get(program)?.(args) ?? [])
      found.push({ text, chdir, sure: sureOf(from), sameShell: true });
  }
  return found;
}

/**
 * The programs that run a text in their own shell: per program the text and the words it comes from.
 * @type {ReadonlyMap<string, (args: string[]) => { text: string, from: string[] }[]>}
 */
const SAME_SHELL_TEXTS = new Map([
  ['eval', evalTexts],
  ['trap', trapTexts],
  ['alias', aliasTexts],
]);

/** @param {string[]} args */
function evalTexts(args) {
  const from = args[0] === '--' ? args.slice(1) : args;
  return from.length > 0 ? [{ text: from.join(' '), from }] : [];
}

/** `-`, an empty word and an option of trap give no command. @param {string[]} args */
function trapTexts(args) {
  const ended = args[0] === '--';
  const action = args[ended ? 1 : 0] ?? '';
  if (action === '' || action === '-' || (!ended && action.startsWith('-'))) return [];
  return [{ text: action, from: [action] }];
}

/** @param {string[]} args */
function aliasTexts(args) {
  return args.filter((arg) => arg.indexOf('=') > 0).map((arg) => ({ text: arg.slice(arg.indexOf('=') + 1), from: [arg] }));
}

/**
 * The text of a shell: the word behind its options with `c`, otherwise what it reads when it has no script file.
 * @param {string[]} args @param {readonly HereText[]} read
 * @returns {{ text: string, from: string[] | null }[]} `from` null: a here-text that the shell around it still fills in
 */
function shellTexts(args, read) {
  // Behind a short option, and in other shells, bash's `-rcfile` is a cluster with a `c`: then both readings count.
  const readings = args.some(isOneDashLong) ? [true, false] : [true];
  return readings.flatMap((long) => textsOf(shellOptions(args, long), read));
}

/**
 * @param {{ command: boolean, input: boolean, operand: string | undefined }} options @param {readonly HereText[]} read
 * @returns {{ text: string, from: string[] | null }[]}
 */
function textsOf({ command, input, operand }, read) {
  if (command) return operand === undefined ? [] : [{ text: operand, from: [operand] }];
  if (operand !== undefined && !input && !INPUT_DEVICE.test(path.posix.normalize(operand))) return [];
  return read.map(({ text, sure }) => ({ text, from: sure ? [] : null }));
}

/**
 * The options of a shell, up to `-`, `--` or the first word without `-` or `+`: whether one has `c` or `s`, and the word
 * behind them. Each `o` and `O` takes the next word, unless that one is an option.
 * @param {readonly string[]} args @param {boolean} long whether a long option with one dash is read as one
 */
function shellOptions(args, long) {
  let command = false;
  let input = false;
  let at = 0;
  for (; at < args.length; at += 1) {
    const word = args[at] ?? '';
    if (word === '--' || word === '-') return { command, input, operand: args[at + 1] };
    if (!/^[-+]/.test(word)) break;
    if (word.startsWith('--') || (long && isOneDashLong(word))) {
      if (/^--?(?:rcfile|init-file)$/.test(word)) at += 1;
      continue;
    }
    command ||= word.includes('c');
    input ||= word.startsWith('-') && word.includes('s');
    at += valuesTaken(word, args.slice(at + 1));
  }
  return { command, input, operand: args[at] };
}

/** @param {string} word */
function isOneDashLong(word) {
  return word.startsWith('-') && BASH_LONG_OPTIONS.has(word.slice(1));
}

/** How many of the next words the `o` and `O` in this option take. @param {string} word @param {readonly string[]} rest */
function valuesTaken(word, rest) {
  const options = word.match(/[oO]/g) ?? [];
  return options.reduce((used) => (/^[-+]/.test(rest[used] ?? '-') ? used : used + 1), 0);
}

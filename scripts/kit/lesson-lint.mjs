// The leak rules and the form of a lesson that an app sends to the kit (spec app-lessons). Pure functions: no file, git or
// network. The command is app-lesson.mjs. Every pattern here reads a text of 64 KB: keep each one linear.

const HEADINGS = [
  ...['Kind', 'Source', 'Cost', 'Generic reproduction', 'Proposed place'].map((name) => ({ name, required: true })),
  { name: 'Rationale', required: false },
  { name: 'Template SHA of the app', required: true },
  { name: 'Earlier', required: false },
];
const PLACE_REMOVE = 'Remove or simplify';

/** The form of a lesson, equal in meaning to the issue form of the kit (app-lessons/AC-13). */
export const LESSON_FORM = {
  /** @type {readonly { name: string, required: boolean }[]} in order, without `### ` */
  headings: HEADINGS,
  /** @type {readonly string[]} */
  kinds: [
    'Missed error',
    'Repeated manual work',
    'Unclear instruction',
    'Missing component',
    'Friction in the workflow',
    'Pitfall without a check',
    'Code efficiency',
    'Coding agent strength',
    'Token efficiency',
  ],
  /** @type {readonly string[]} */
  places: [PLACE_REMOVE, 'Type', 'Check', 'Golden path or generator', 'Skill', 'Path rule', 'AGENTS.md'],
  /** @type {readonly string[]} the labels under Rationale, without the colon */
  rationale: ['Metrics', 'Takeover', 'Fallback'],
};

/** The words by which the kit reads a comment as a closing, both languages (app-lessons/AC-15). @type {readonly string[]} */
export const CLOSING_WORDS = ['achterhaald:', 'outdated:', 'duplicaat van', 'duplicate of', 'opgelost:', 'resolved:'];

/**
 * What the linter compares with. `names` are the names of the app as they stand in their sources, `kitPaths` every path of
 * the kit, `folders` the top-level folders of the worktree, `commit` that of the birth card or null.
 * @typedef {{ kit: string, starter: string, commit: string | null, names: readonly string[],
 *   kitPaths: ReadonlySet<string>, folders: ReadonlySet<string> }} Facts
 */
/** @typedef {{ title?: string, body: string }} LessonText a comment has no title */
/** @typedef {'app name' | 'foreign link' | 'email address' | 'secret' | 'path not in the kit' | 'stack trace'} LeakRule */
/** A broken rule, in the order of the spec; `lines` are body lines from 1, each once. @typedef {{ rule: LeakRule, title: boolean, lines: number[] }} Leak */

/** @type {readonly LeakRule[]} */
const RULES = ['app name', 'foreign link', 'email address', 'secret', 'path not in the kit', 'stack trace'];

// Accents and invisible characters, and control characters but the tab.
// The last is the mark for fixed text (`FIXED`), which no text of a lesson may bring itself.
const DROPPED = /[\p{M}\p{Cf}\p{Default_Ignorable_Code_Point}\uE000]|(?!\t)\p{Cc}/gu;
// Every reader of a body ends a line here.
const LINE_END = /\r\n|[\r\n\u2028\u2029]/;

/** @param {string} text */
const linesOf = (text) => text.split(LINE_END);

/** One form to compare: NFKC, without accents and invisible characters. Case stays; the patterns ignore it. @param {string} text */
const plain = (text) => text.normalize('NFKC').normalize('NFD').replace(DROPPED, '');

// ---------------------------------------------------------------------------------------------------------------
// Links and paths, word by word. What these two rules accept is taken out before the other rules read the line.

const WORD = /[^\s,;"'`()[\]{}|=“”‘’«»–—]+/g;
const ENDINGS = 'ts|tsx|mts|js|jsx|mjs|cjs|json|md|sql|sh|css|html|yml|yaml|toml';
const ENDING = new RegExp(`[^/]\\.(?:${ENDINGS})$`, 'i');
const POSITION = /(?::\d{1,9}(?:-\d{1,9})?){1,2}$/;
const ALIAS = /^#(core|api|web|shared)\//;
const RELATIVE = /^(?:\.\.?\/|~\/|[a-z]:[/\\])/i;
const PLACEHOLDER = /^(?:<[\w-]{0,60}>|\*\*?)(?:\.[a-z0-9]{1,5}){0,3}$/;
const HOST_ANY = new Set('nl be de fr uk eu com org net info cloud online site shop'.split(' '));
const HOST_DEEP = new Set(['app', 'dev', 'io', 'co']);
const PLAIN_HOSTS = new Set(['github.com', 'api.github.com', 'registry.npmjs.org']);
const LOCAL_ADDRESSES = new Set(['127.0.0.1', '0.0.0.0']);
const TRAILING = new Set(['.', ':', '!', '?']);
// `cwd:<path>`: a label of two or more characters, so a drive letter is none, and without a dot, so a file name is none.
// A home folder behind another character (`2>/home/…`) or behind a short option (`-C/home/…`).
const HOME = /(?:^-[A-Za-z]{1,8}|[^\p{L}\p{N}/])(?:\/(?:home|Users)\/[^/]{1,64}\/|\\Users\\[^\\]{1,64}\\)/u;
const LABELLED = /^(?:[\w*~>-]{2,}:)+/;

/** @param {string} text @param {(last: string) => boolean} drop */
function trimEnd(text, drop) {
  let end = text.length;
  while (end > 0 && drop(text[end - 1] ?? '')) end -= 1;
  return text.slice(0, end);
}

/** Without the marks of markdown and punctuation around a word; a glob behind a `/` stays. @param {string} word */
function unmarked(word) {
  let text = trimEnd(word, (last) => TRAILING.has(last));
  if (text.startsWith('<') && text.endsWith('>') && text.indexOf('<', 1) < 0) text = text.slice(1, -1);
  let from = 0;
  while (text[from] === '!' || text[from] === ':' || text[from] === '>') from += 1;
  while (text[from] === '*' && text[from + 1] !== '/' && text[from + 1] !== '.') from += 1;
  let to = text.length;
  while (text[to - 1] === '*' && text[to - 2] !== '/') to -= 1;
  return trimEnd(text.slice(from, to), (last) => TRAILING.has(last));
}

/** Without a position (`:18`, `:18-20`) and an anchor. @param {string} word */
function bare(word) {
  const located = word.replace(POSITION, '');
  const hash = located.lastIndexOf('#');
  const anchored = hash > 0 && located.indexOf('/', hash) < 0 ? located.slice(0, hash) : located;
  return unmarked(unmarked(anchored.replace(POSITION, '')).replace(LABELLED, ''));
}

/** The paths of the kit, lower case, with what a path rule asks of them. @param {Facts} facts */
function kitIndex(facts) {
  const paths = new Set([...facts.kitPaths].map((entry) => entry.toLowerCase()));
  const names = new Set(['node.js', 'owned.json']);
  const parents = new Set();
  const tops = new Set([...facts.folders].map((folder) => folder.toLowerCase()));
  for (const entry of paths) {
    const parts = entry.split('/');
    names.add(parts.at(-1) ?? '');
    if (parts.length === 1) continue;
    tops.add(parts[0] ?? '');
    parents.add(entry.slice(0, entry.lastIndexOf('/')));
  }
  const pages = [facts.kit, facts.starter]
    .filter((repo) => repo !== '')
    .map((repo) => `https://github.com/${repo.toLowerCase()}`);
  return { paths, names, parents, tops, pages };
}
/** @typedef {ReturnType<typeof kitIndex>} Index */

/** `<a folder of the kit>/<placeholders>`, with an ending at most: the placeholders, or null. @param {string} path @param {Index} index */
function placeholder(path, index) {
  const parts = path.split('/');
  let at = parts.length;
  while (at > 0 && PLACEHOLDER.test(parts[at - 1] ?? '')) at -= 1;
  if (at === 0 || at === parts.length || !index.parents.has(parts.slice(0, at).join('/'))) return null;
  return parts.slice(at).join('/');
}

/** `docs/app-skills/<name>.md` for a skill or agent of the kit. @param {string} path @param {Index} index */
function extension(path, index) {
  const name = /^docs\/app-skills\/([\w-]{1,80})\.md$/.exec(path)?.[1];
  if (name === undefined) return false;
  return index.paths.has(`.claude/skills/${name}`) || index.paths.has(`.claude/agents/${name}.md`);
}

/** What of an accepted path is not of the kit: '' or its placeholders; null for a path that is refused. @param {string} path @param {Index} index */
function acceptedPath(path, index) {
  const lower = path.toLowerCase().replace(ALIAS, 'src/$1/');
  const key = trimEnd(lower.startsWith('./') ? lower.slice(2) : lower, (last) => last === '/');
  if (index.paths.has(key) || key === '.kit/owned.json' || lower === '/dev/null') return '';
  if (!path.includes('/')) return index.names.has(key) ? '' : null;
  return extension(key, index) ? '' : placeholder(key, index);
}

/** The four forms of a path: a known start, from the root, a file ending, a bare file name. @param {string} word @param {Index} index */
function isPath(word, index) {
  if (HOME.test(word)) return true;
  // A backslash separates only in a drive path or before a file name, not in a regular expression.
  const path = RELATIVE.test(word) || ENDING.test(word) ? word.replaceAll('\\', '/') : word;
  if (!path.includes('/')) return ENDING.test(path);
  const parts = path.split('/');
  const known = index.tops.has((parts[0] ?? '').toLowerCase()) || ALIAS.test(path) || RELATIVE.test(path);
  const rooted = path.startsWith('/') && parts.filter((part) => part !== '').length >= 2;
  return known || rooted || ENDING.test(path);
}

/** A page of the kit or the starter on `https://github.com/`: what stands behind the repository and is no path of the kit, or null. @param {string} link @param {Index} index */
function kitPage(link, index) {
  const lower = link.toLowerCase();
  if (lower.includes('/..') || lower.includes('%2e')) return null;
  const page = index.pages.find((start) => lower === start || lower.startsWith(`${start}/`));
  if (page === undefined) return null;
  const rest = link.slice(page.length);
  const file = /^\/(?:blob|tree)\/[^/]+\/(.+)$/.exec(rest)?.[1];
  if (file === undefined || acceptedPath(bare(file), index) !== '') return rest;
  return rest.slice(0, -file.length) + file.replace(bare(file), '');
}

/** A run of letters, digits, dots and dashes that is a host or an IPv4 address of someone. @param {string} run @param {boolean} hasPath */
function foreignHost(run, hasPath) {
  const labels = run
    .toLowerCase()
    .split('.')
    .filter((label) => label !== '');
  const host = labels.join('.');
  if (labels.length === 4 && labels.every((label) => /^\d{1,3}$/.test(label) && Number(label) <= 255))
    return !LOCAL_ADDRESSES.has(host);
  const last = labels.at(-1) ?? '';
  const known = (labels.length >= 2 && HOST_ANY.has(last)) || (labels.length >= 3 && HOST_DEEP.has(last));
  return known && (hasPath || !PLAIN_HOSTS.has(host));
}

/** A link without a scheme: a host, or `<owner>/<repo>#<n>`. @param {string} word */
function looseLink(word) {
  const issue = /^[\w.-]+\/([\w.-]+)#\d+$/.exec(word);
  if (issue !== null && !ENDING.test(issue[1] ?? '')) return true;
  return [...word.matchAll(/[A-Za-z0-9.-]+/g)].some((run) =>
    foreignHost(run[0], word[run.index + run[0].length] === '/'),
  );
}

/**
 * One word: what it becomes for the other rules, the rule it breaks, and `own`: what of an accepted link or path is not of
 * the kit, which only the rule `app name` reads.
 * @param {string} raw @param {Index} index @returns {{ text: string, own?: string, rule?: LeakRule }}
 */
function judgeWord(raw, index) {
  const word = unmarked(raw);
  if (/:\/\/|www\./i.test(word)) {
    const own = kitPage(word, index);
    return own === null ? { text: raw, rule: 'foreign link' } : { text: raw.replace(word, '/'), own };
  }
  if (looseLink(word)) return { text: raw, rule: 'foreign link' };
  const path = bare(word);
  if (!isPath(path, index)) return { text: raw };
  const own = acceptedPath(path, index);
  return own === null ? { text: raw, rule: 'path not in the kit' } : { text: raw.replace(path, '/'), own };
}

// ---------------------------------------------------------------------------------------------------------------
// The other rules, on what is left of a line.

const EMAIL_HOST = /[A-Za-z0-9.-]*/y;
const TOKEN = new RegExp(
  [
    '(?<![A-Za-z0-9])(?:gh[pousr]_[A-Za-z0-9]{10}|github_pat_\\w{10}|sk-[\\w-]{16}|(?:sk|rk|pk)_(?:live|test)_[A-Za-z0-9]{10}',
    '|whsec_[A-Za-z0-9]{10}|(?:AKIA|ASIA)[0-9A-Z]{12}|AIza[\\w-]{20}|xox[abposr]-[A-Za-z0-9-]{10}|eyJ[\\w-]{8,1000}\\.eyJ)',
    '|-----BEGIN [A-Z ]{0,40}PRIVATE KEY',
  ].join(''),
  'i',
);
const NAMED_VALUE = /(?:password|secret|token|key)["']?[ \t]{0,8}[=:][ \t]{0,8}["']?([^\s"'`,;()<>]{8,256})/gi;
const HEX = /(?<![A-Za-z0-9])[0-9a-f]{32,}(?![A-Za-z0-9])/i;

/** @param {string} line */
function hasEmail(line) {
  for (let at = line.indexOf('@'); at >= 0; at = line.indexOf('@', at + 1)) {
    if (at === 0 || /\s/.test(line[at - 1] ?? '')) continue;
    EMAIL_HOST.lastIndex = at + 1;
    const [, ...labels] = (EMAIL_HOST.exec(line)?.[0] ?? '').split('.');
    if (labels.some((label) => /^[A-Za-z]+$/.test(label))) return true;
  }
  return false;
}

/** @param {string} line */
function hasSecret(line) {
  if (TOKEN.test(line) || HEX.test(line)) return true;
  const named = [...line.matchAll(NAMED_VALUE)].map((match) => trimEnd(match[1] ?? '', (last) => last === '.'));
  if (named.some((value) => value.length >= 8 && /[a-z]/i.test(value) && /\d/.test(value))) return true;
  return (line.match(/[A-Za-z0-9+/=]{24,}/g) ?? []).some(
    (word) => /[A-Z]/.test(word) && /[a-z]/.test(word) && /\d/.test(word),
  );
}

/** @param {string} line */
function isStackLine(line) {
  const text = line.trim();
  if (/^at /i.test(text) && /[a-z/]/i.test(text.slice(3)) && /:\d{1,9}:\d{1,9}\)?$/.test(text)) return true;
  return (
    /Traceback \(most recent call last\)/i.test(line) ||
    /File "[^"]*", line \d/i.test(line) ||
    /(?<![\w-])node:internal\//i.test(line)
  );
}

// What may stand between two parts of a name: up to ten characters that are no letter or digit, a line end too.
const BETWEEN = String.raw`[^\p{L}\p{N}\uE000]{0,10}`;

/** The pattern of one name: its parts with little between two; a short name only as a word. @param {string} name */
function namePattern(name) {
  const parts = plain(name)
    .replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2')
    .replace(/(\p{L})(?=\p{N})/gu, '$1 ')
    .replace(/(\p{N})(?=\p{L})/gu, '$1 ')
    .split(/[^\p{L}\p{N}]+/u)
    .filter((part) => part !== '');
  if (parts.length === 0) return null;
  const spelled = parts.join(BETWEEN);
  const long = parts.join('').length >= 5;
  return new RegExp(long ? spelled : `(?<![\\p{L}\\p{N}])${spelled}(?![\\p{L}\\p{N}])`, 'giu');
}

/** Whether the rule can look for this name: it has a letter or a digit. @param {string} name */
export const isName = (name) => namePattern(name) !== null;

/** The lines, from 1, on which a name starts in these lines read together. @param {readonly string[]} lines @param {readonly RegExp[]} names */
function nameLines(lines, names) {
  const text = lines.join('\n');
  const starts = names.flatMap((pattern) => [...text.matchAll(pattern)].map((match) => match.index));
  const found = new Set();
  let line = 1;
  let end = lines[0]?.length ?? 0;
  for (const start of starts.sort((one, other) => one - other)) {
    while (start > end) end += 1 + (lines[line++]?.length ?? 0);
    found.add(line);
  }
  return [...found];
}

// ---------------------------------------------------------------------------------------------------------------
// The fixed text of the form, which the name of an app may be a word of.

const LABEL = /^\s*(?:(?:[-*]|\d{1,3}\.) )?(?:\*\*)?(?:Metrics|Takeover|Fallback):/;
// In place of fixed text: it is no part of a name and nothing that may stand between two parts.
const FIXED = '\uE000';

/** The line without the fixed text that stands in its own place under `section`. @param {string} line @param {string} section */
function ownText(line, section) {
  const list = { Kind: LESSON_FORM.kinds, 'Proposed place': LESSON_FORM.places }[section];
  if (list?.includes(line.trim()) === true) return FIXED;
  if (section === 'Rationale') return line.replace(LABEL, FIXED);
  if (section === 'Source') return line.replace(/^\s*(?:- signal:|In practice:)/, FIXED);
  return line;
}

/** The heading that a line is, when it is one of the form. @param {string} line */
function headingOf(line) {
  if (!line.startsWith('### ')) return null;
  const name = line.slice(4).trim();
  return HEADINGS.some((heading) => heading.name === name) ? name : null;
}

/** @typedef {{ index: Index, names: RegExp[], commit: RegExp | null }} Reader */

/** The rules that one line breaks by itself, and what is left of it for the rule `app name`. @param {string} line @param {Reader} reader */
function judgeLine(line, reader) {
  /** @type {Set<LeakRule>} */
  const found = new Set();
  let named = '';
  let end = 0;
  const rest = line.replace(WORD, (raw, /** @type {number} */ at) => {
    const { text, own = '', rule } = judgeWord(raw, reader.index);
    if (rule !== undefined) found.add(rule);
    named += line.slice(end, at) + text + own;
    end = at + raw.length;
    return text;
  });
  if (hasEmail(rest)) found.add('email address');
  if (hasSecret(reader.commit === null ? rest : rest.replace(reader.commit, ' '))) found.add('secret');
  if (isStackLine(rest)) found.add('stack trace');
  return { found, named: named + line.slice(end) };
}

/** Per broken rule the body lines; the name of the app may start on one line and end on another. @param {string} body @param {Reader} reader */
function bodyRules(body, reader) {
  /** @type {Map<LeakRule, number[]>} */
  const broken = new Map(RULES.map((rule) => [rule, []]));
  let section = '';
  const own = linesOf(body).map((raw, at) => {
    const line = plain(raw);
    const heading = headingOf(line);
    section = heading ?? section;
    const { found, named } = judgeLine(line, reader);
    for (const rule of found) broken.get(rule)?.push(at + 1);
    return heading === null ? ownText(named, section) : FIXED;
  });
  broken.set('app name', nameLines(own, reader.names));
  return broken;
}

/** @param {string} title @param {Reader} reader @returns {Set<LeakRule>} */
function titleRules(title, reader) {
  const { found, named } = judgeLine(plain(title), reader);
  if (nameLines([named.replace(/^Lesson: /, '')], reader.names).length > 0) found.add('app name');
  return found;
}

/** The rules that a text breaks. @param {LessonText} text @param {Facts} facts @returns {Leak[]} */
export function leaks(text, facts) {
  const commit = /^[0-9a-f]{40}$/i.test(facts.commit ?? '') ? facts.commit : null;
  /** @type {Reader} */
  const reader = {
    index: kitIndex(facts),
    names: facts.names.flatMap((name) => namePattern(name) ?? []),
    commit: commit === null ? null : new RegExp(`(?<![A-Za-z0-9])${commit}(?![A-Za-z0-9])`, 'gi'),
  };
  const title = titleRules(text.title ?? '', reader);
  const body = bodyRules(text.body, reader);
  return RULES.map((rule) => ({ rule, title: title.has(rule), lines: body.get(rule) ?? [] })).filter(
    (leak) => leak.title || leak.lines.length > 0,
  );
}

/** What the line of the command says about the leaks, never a matched text (app-lessons/AC-23). @param {readonly Leak[]} found @returns {string} */
export function leakLine(found) {
  const rules = found.map(({ rule, title, lines }) => {
    const shown = lines.slice(0, title ? 2 : 3);
    const body = shown.length === 0 ? [] : [`body line ${shown.join(', ')}`];
    return `${rule} (${[...(title ? ['title'] : []), ...body].join(', ')})`;
  });
  return `not sent; ${rules.join(', ')}. Write it without them.`;
}

// ---------------------------------------------------------------------------------------------------------------
// The form of a lesson.

/** The `### ` headings of a body with their value, in order, as the workflow of the kit reads them. @param {string} body */
function sections(body) {
  return linesOf(body)
    .join('\n')
    .split(/^### /m)
    .slice(1)
    .map((part) => {
      const [name = '', ...rest] = part.split('\n');
      return { name: name.trim(), value: rest.join('\n').trim() };
    });
}

/** @typedef {ReturnType<typeof sections>} Sections */

/** @param {Sections} found @param {string} name */
const valueOf = (found, name) => found.find((section) => section.name === name)?.value ?? '';

/** @param {Sections} found @returns {string[]} missing, twice and empty, per heading */
function headingProblems(found) {
  return HEADINGS.flatMap(({ name, required }) => {
    const all = found.filter((section) => section.name === name);
    if (all.length === 0) return required ? [`missing: ${name}`] : [];
    const twice = all.length > 1 ? [`twice: ${name}`] : [];
    const empty = required && all.some(({ value }) => value === '' || value === '_No response_');
    return empty ? [...twice, `empty: ${name}`] : twice;
  });
}

/** The headings that stand out of order: those in the most pairs that are the wrong way round. @param {Sections} found */
function orderProblems(found) {
  const at = HEADINGS.map(({ name }) => ({ name, at: found.findIndex((section) => section.name === name) })).filter(
    (heading) => heading.at >= 0,
  );
  const wrong = at.map((one, i) => at.filter((other, j) => i !== j && i < j !== one.at < other.at).length);
  const most = Math.max(0, ...wrong);
  return most === 0 ? [] : at.filter((_, i) => wrong[i] === most).map(({ name }) => `order: ${name}`);
}

/** @param {Sections} found @returns {string[]} an unknown kind or place, and the parts of a rationale */
function valueProblems(found) {
  const lists = [
    ['Kind', LESSON_FORM.kinds],
    ['Proposed place', LESSON_FORM.places],
  ];
  const unknown = lists.flatMap(([name, list]) => {
    const value = valueOf(found, String(name));
    return value === '' || list?.includes(value) === true ? [] : [`unknown value: ${String(name)}`];
  });
  if (valueOf(found, 'Proposed place') !== PLACE_REMOVE) return unknown;
  const lines = valueOf(found, 'Rationale')
    .split('\n')
    .map((line) =>
      line
        .trim()
        .replace(/^(?:[-*]|\d{1,3}\.) /, '')
        .replaceAll('**', '')
        .trim(),
    );
  const absent = LESSON_FORM.rationale.filter(
    (label) => !lines.some((line) => line.startsWith(`${label}:`) && line.slice(label.length + 1).trim() !== ''),
  );
  return [...unknown, ...absent.map((label) => `rationale missing: ${label}`)];
}

// The name of a signal as signal-search.mjs takes it.
const SIGNAL_NAME = /^(?![- ])(?!.* $)(?!.* {2})[A-Za-z0-9._/@#+ -]{2,80}$/;
const SIGNAL_START = '- signal:';

/** The lines `- signal:` under Source. @param {Sections} found */
const signalLines = (found) =>
  valueOf(found, 'Source')
    .split('\n')
    .filter((line) => line.startsWith(SIGNAL_START));

/** @param {string} line @returns {{ name: string, place: string, evidence: string }} */
function signalParts(line) {
  const [name = '', place = '', ...evidence] = line.slice(SIGNAL_START.length).split(';');
  return { name: name.replace(/^ /, ''), place: place.trim(), evidence: evidence.join(';').trim() };
}

/** @param {Sections} found @returns {string[]} */
function signalProblems(found) {
  const [line, ...more] = signalLines(found);
  if (line === undefined || more.length > 0) return ['one signal line under Source'];
  const { name, place, evidence } = signalParts(line);
  if (!SIGNAL_NAME.test(name))
    return ['signal name: 2 to 80 letters, digits, single spaces and . _ / @ # + -, with + for a colon'];
  return place === '' || evidence === '' ? ['signal line: <name>; <place>; <evidence>'] : [];
}

/** What is wrong with the form of a new or updated lesson, each as `missing: Cost`. @param {{ title: string, body: string }} text @returns {string[]} */
export function formProblems({ title, body }) {
  const found = sections(body);
  return [
    ...(/^Lesson: .*\S/.test(title) ? [] : ['title must start with "Lesson: "']),
    ...headingProblems(found),
    ...orderProblems(found),
    ...valueProblems(found),
    ...signalProblems(found),
  ];
}

/** The name on the one signal line under Source, or null. @param {string} body @returns {string | null} */
export function signalName(body) {
  const [line, ...more] = signalLines(sections(body));
  if (line === undefined || more.length > 0) return null;
  const { name } = signalParts(line);
  return SIGNAL_NAME.test(name) ? name : null;
}

/**
 * The name of every line `- signal: <name>; …`, wherever it stands: how an open lesson of the kit is read, which can have
 * other headings and more than one line.
 * @param {string} body @returns {string[]}
 */
export function signalNames(body) {
  return linesOf(body)
    .filter((line) => line.startsWith(SIGNAL_START))
    .map((line) => signalParts(line).name);
}

/** Whether the kit would read this comment as a closing. @param {string} body @returns {boolean} */
export function readsAsClosing(body) {
  const start = plain(body.trimStart().slice(0, 200)).trimStart().toLowerCase();
  return CLOSING_WORDS.some((word) => start.startsWith(word));
}

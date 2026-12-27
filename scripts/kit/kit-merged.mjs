// The shared files of check:kit (spec check-kit-shared): what an app may change in a file of class merged, judged by the
// release that the PR names. kit-compare.mjs calls it. Only `node:` modules and kit-card.mjs. The lines are the table
// "Edge cases" of the spec, without the path: mergedLines() puts that before each. The plan of an update (spec kit-update)
// reads these files by the same rules, so it imports them from here.
import { isDeepStrictEqual } from 'node:util';
import { entriesOf, objectIn, shown } from './kit-card.mjs';

/** @typedef {import('./kit-card.mjs').FileClass} FileClass */
/** The text of a file, or null when no regular file stands at that path. @typedef {(file: string) => string | null} ReadText */
/**
 * @typedef {object} MergedInput
 * @property {ReadonlyMap<string, FileClass>} classes the class of every path of the release
 * @property {ReadonlyMap<string, readonly string[]>} appMayAdd per shared file the lists that the app may add to
 * @property {ReadText} release a file of the release
 * @property {ReadText} result a file of the result
 */
/** One shared file to judge. @typedef {{ kit: string, found: string, may: readonly string[], input: MergedInput }} Shared */

const RULESET = '.github/ruleset.json';
export const SECTIONS = /** @type {const} */ (['dependencies', 'devDependencies']);
const FREE_KEYS =
  'name, version, description, author, contributors, license, homepage, repository, bugs, keywords, funding';
const OWN_RULES = new Set([...FREE_KEYS.split(', '), 'scripts', ...SECTIONS]);
// A kit file holds the version of these: compose.yaml the image, purge.test.ts the clean-up time of the code.
export const TIED_PACKAGES = new Set(['@playwright/test', 'better-auth']);
const AT_INSTALL = [
  'pnpm:devPreinstall',
  'preinstall',
  'install',
  'postinstall',
  'preprepare',
  'prepare',
  'postprepare',
];
// With an own package of such a name, `pnpm <script>` would start every check with the one of the app.
const TOOL_PACKAGES = new Set(['node', 'npm', 'npx', 'pnpm', 'corepack']);
const VERSION = /^(~?)((?:0|[1-9]\d*)(?:\.(?:0|[1-9]\d*)){2})$/;
const INTEGRATION_ID = 15368;

// A character that can start a new line for a parser, or that a reader does not see.
const HIDDEN = /(?!\n)[\p{C}\u2028\u2029]/u;
// Only the ASCII space: U+00A0 is text for YAML and TOML.
const NO_CONTENT = /^ *(?:#.*)?$/;
const PACKAGE = '(?:@[A-Za-z0-9][\\w.~-]*/)?[A-Za-z0-9][\\w.~-]*';
const EXACT = '\\d+\\.\\d+\\.\\d+(?:-[0-9A-Za-z.-]+)?(?:\\+[0-9A-Za-z.-]+)?';
const VERSIONS = `${EXACT}(?: \\|\\| ${EXACT})*`;
const COMMENT_BEHIND = '(?: +#.*)?';
const ALLOW_ENTRY = new RegExp(`^  (["']?)(${PACKAGE})(@${VERSIONS})?\\1: (?:true|false)${COMMENT_BEHIND}$`);
const LIST_ENTRY = new RegExp(`^  - (["']?)(${PACKAGE})(@${VERSIONS})\\1${COMMENT_BEHIND}$`);
const OSV_BLOCK = [
  /^\[\[IgnoredVulns\]\]$/,
  /^id = "[A-Z0-9]+-[A-Za-z0-9-]+"$/,
  /^ignoreUntil = \d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/,
  /^reason = "(?! *")[^"\\]+"$/,
];

/** @param {string} entry */
const twice = (entry) => `${shown(entry)} stands there twice`;
/** @param {string} line */
const kitLine = (line) => `the line of the kit is missing or in another place: ${shown(line)}`;

/** @param {Map<string, unknown>} object @param {string} key @returns {Map<string, unknown>} empty when there is no object */
const section = (object, key) => entriesOf(object.get(key)) ?? new Map();

/** The value when it is a list, else an empty one. @param {unknown} checks @returns {unknown[]} */
const listOf = (checks) => (Array.isArray(checks) ? checks : []);

/** The rules that require checks. @param {Map<string, unknown> | null} ruleset */
export const checkRules = (ruleset) =>
  listOf(ruleset?.get('rules')).filter((rule) => entriesOf(rule)?.get('type') === 'required_status_checks');

/** The list of the first rule that requires checks. @param {Map<string, unknown> | null} ruleset */
export function requiredChecks(ruleset) {
  const [rule] = checkRules(ruleset);
  return listOf(entriesOf(entriesOf(rule)?.get('parameters'))?.get('required_status_checks'));
}

/** @param {unknown} check @returns {string} */
export function contextOf(check) {
  const context = entriesOf(check)?.get('context');
  return typeof context === 'string' ? context : '';
}

/**
 * The names of the required checks of the release. A release from which the tied scripts cannot be read ends the run:
 * with less to tie, a changed script would pass unseen.
 * @param {ReadText} release
 */
function requiredOfRelease(release) {
  const ruleset = objectIn(release(RULESET) ?? '');
  const names = requiredChecks(ruleset).map(contextOf);
  if (release('lefthook.yml') === null || checkRules(ruleset).length !== 1 || names.length === 0) {
    throw new Error('the release has no lefthook.yml, or not one rule of required checks with a check');
  }
  return new Set(names);
}

/** The lines of the files of the kit that run scripts: its workflows and git hooks, without comments. @param {MergedInput} input */
function callingLines({ classes, release }) {
  const workflows = [...classes.keys()].filter(
    (file) => file.startsWith('.github/workflows/') && classes.get(file) === 'kit',
  );
  return [...workflows, 'lefthook.yml']
    .flatMap((file) => (release(file) ?? '').split('\n'))
    .filter((line) => !/^\s*#/.test(line));
}

/** Whether a text runs `pnpm <name>` or `pnpm run <name>`, the whole name. @param {string} text @param {string} name */
function calls(text, name) {
  const literal = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?<![\\w-])pnpm (?:run )?${literal}(?![\\w:.-])`).test(text);
}

/** The scripts of the kit that a required check, a git hook or the landing runs. @param {Map<string, unknown>} scripts @param {MergedInput} input */
export function tiedScripts(scripts, input) {
  const required = requiredOfRelease(input.release);
  const lines = callingLines(input);
  const command = (/** @type {string} */ name) => String(scripts.get(name));
  const tied = new Set(
    [...scripts.keys()].filter(
      (name) =>
        required.has(name) ||
        lines.some((line) => calls(line, name)) ||
        /(?:^|[\s;&|])(?:\.\/)?scripts\/kit\//.test(command(name)),
    ),
  );
  // A set also gives what is added while it is walked.
  for (const caller of tied) {
    for (const name of scripts.keys()) if (calls(command(caller), name)) tied.add(name);
  }
  return tied;
}

/** The keys that must be as the kit has them, among them a section that the app may not add to. */
function closedKeyLines(
  /** @type {Map<string, unknown>} */ kit,
  /** @type {Map<string, unknown>} */ found,
  /** @type {readonly string[]} */ may,
) {
  const keys = [...new Set([...kit.keys(), ...found.keys()])];
  const wrong = keys.filter((key) => {
    if (!OWN_RULES.has(key)) return !isDeepStrictEqual(kit.get(key), found.get(key));
    if (key !== 'scripts' && !SECTIONS.some((name) => name === key)) return false;
    if (found.has(key) && entriesOf(found.get(key)) === null) return true;
    const own = [...section(found, key).keys()].filter((name) => !section(kit, key).has(name));
    return !may.includes(key) && own.length > 0;
  });
  return wrong.map(
    (key) => `${shown(key)} is not as the kit has it. An app changes only its ${FREE_KEYS}, scripts and packages.`,
  );
}

/** Tied scripts, and scripts that run by themselves. @param {Map<string, unknown>} kit @param {Map<string, unknown>} found @param {MergedInput} input */
function scriptLines(kit, found, input) {
  const tied = tiedScripts(kit, input);
  const changed = [...tied]
    .filter((name) => found.get(name) !== kit.get(name))
    .map(
      (name) =>
        `script ${shown(name)} is not as the kit has it, and a check, a hook or the landing runs it. Give your own command another name.`,
    );
  const runs = new Set([...AT_INSTALL, ...[...tied].flatMap((name) => [`pre${name}`, `post${name}`])]);
  const byItself = [...found.keys()]
    .filter((name) => runs.has(name) && found.get(name) !== kit.get(name))
    .map(
      (name) =>
        `script ${shown(name)} runs by itself, around a script of the kit or at every install. Give it another name and call it yourself.`,
    );
  return [...changed, ...byItself];
}

/** The three numbers of a version. @param {string} version */
const numbers = (version) => version.split('.').map(BigInt);

/** @param {string} version @param {string} than */
function isOlder(version, than) {
  const [own, other] = [numbers(version), numbers(than)];
  const at = own.findIndex((number, index) => number !== other[index]);
  return at !== -1 && (own[at] ?? 0n) < (other[at] ?? 0n);
}

/** Whether an app may write its own value in this top-level key of package.json. @param {string} key */
export const isFreeKey = (key) => FREE_KEYS.split(', ').includes(key);

/**
 * The higher of two versions, or null when they cannot be compared: only x.y.z with x.y.z, and ~x.y.z with ~x.y.z.
 * @param {string} one @param {string} other
 * @returns {string | null}
 */
export function higherVersion(one, other) {
  const [, range, version] = VERSION.exec(one) ?? [];
  const [, otherRange, than] = VERSION.exec(other) ?? [];
  if (version === undefined || than === undefined || range !== otherRange) return null;
  return isOlder(version, than) ? other : one;
}

/** What is wrong with the version of a package of the kit: its kind and line, or null. */
function versionProblem(/** @type {string} */ name, /** @type {unknown} */ kit, /** @type {unknown} */ found) {
  if (found === kit) return null;
  const [named, version] = [shown(name), shown(String(kit))];
  if (TIED_PACKAGES.has(name)) {
    const line = `${named} must be ${version}, the version in a file of the kit. A newer one comes with a kit release.`;
    return { kind: 'tied', line };
  }
  const [, range, wanted] = VERSION.exec(String(kit)) ?? [];
  const [, ownRange, own] = typeof found === 'string' ? (VERSION.exec(found) ?? []) : [];
  if (wanted === undefined || own === undefined || ownRange !== range) {
    return { kind: 'form', line: `${named} must be a plain version, ${version} or higher` };
  }
  return isOlder(own, wanted) ? { kind: 'older', line: `${named} is older than ${version} of the kit` } : null;
}

/** The problem of one package of the kit in the sections of the result. */
function kitPackageProblem(
  /** @type {{ name: string, where: string, other: string, version: unknown }} */ { name, where, other, version },
  /** @type {Map<string, unknown>} */ kit,
  /** @type {Map<string, unknown>} */ found,
) {
  const named = shown(name);
  if (section(found, other).has(name) && !section(kit, other).has(name)) {
    const line = `${named} stands in ${other}, and the kit has it in ${where}. pnpm would take the wrong one.`;
    return { kind: 'elsewhere', line };
  }
  if (!section(found, where).has(name)) {
    return { kind: 'gone', line: `${named} is missing from ${where}, and the kit needs it` };
  }
  return versionProblem(name, version, section(found, where).get(name));
}

/** The lines on packages, in the order of the table of the spec. @param {Map<string, unknown>} kit @param {Map<string, unknown>} found */
function packageNameLines(kit, found) {
  const problems = SECTIONS.flatMap((where) => {
    const other = where === 'dependencies' ? 'devDependencies' : 'dependencies';
    return [...section(kit, where)].map(([name, version]) =>
      kitPackageProblem({ name, where, other, version }, kit, found),
    );
  });
  const ofKind = (/** @type {string} */ kind) =>
    problems.flatMap((problem) => (problem?.kind === kind ? [problem.line] : []));
  const ofKit = new Set(SECTIONS.flatMap((where) => [...section(kit, where).keys()]));
  const tools = new Set(SECTIONS.flatMap((where) => [...section(found, where).keys()]));
  const named = [...tools]
    .filter((name) => TOOL_PACKAGES.has(name) && !ofKit.has(name))
    .map(
      (name) =>
        `${name} is the name of a tool that starts the checks, and pnpm would take the one of the app. The versions of node and pnpm come with a kit release.`,
    );
  return [...['gone', 'elsewhere', 'tied', 'older'].flatMap(ofKind), ...named, ...ofKind('form')];
}

/** @param {Shared} shared @returns {string[]} */
function packageLines({ kit, found, may, input }) {
  // With a byte order mark it is still an object, one that is not in the plain form.
  const own = objectIn(found.replace(/^\uFEFF/, ''));
  if (own === null) return ['is no JSON object'];
  if (`${JSON.stringify(Object.fromEntries(own), null, 2)}\n` !== found) {
    return [
      'not in its plain form (two spaces, every key once, no \\u, one newline at the end). A key that stands twice counts too.',
    ];
  }
  const kits = objectIn(kit);
  if (kits === null) throw new Error('package.json of the release is no JSON object');
  // mise.toml takes what follows the last one, so a second one would move pnpm.
  const second =
    found.split('"packageManager"').length > 2
      ? [
          '"packageManager" stands there more than once. mise takes the version of pnpm after the last one, so nothing else may have that name.',
        ]
      : [];
  return [
    ...closedKeyLines(kits, own, may),
    ...second,
    ...scriptLines(section(kits, 'scripts'), section(own, 'scripts'), input),
    ...packageNameLines(kits, own),
  ];
}

/** The line for a hidden character, or null. @param {string} text */
function hiddenCharacter(text) {
  const [character] = HIDDEN.exec(text) ?? [];
  if (character === undefined) return null;
  const hex = (character.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, '0');
  return `holds the character U+${hex}, which can start a new line or hide. Use plain spaces and newlines.`;
}

/** The lines that count: all but empty lines and comments. @param {string} text */
export const counting = (text) => text.split('\n').filter((line) => !NO_CONTENT.test(line));

/**
 * Each line that counts with the top-level key it belongs to, and the list that it is in: a key that stands bare as
 * `<list>:`, the only form below which an app may add entries.
 * @param {string} text @param {readonly string[]} may
 */
export function keyedLines(text, may) {
  let key = '';
  /** @type {string | null} */
  let list = null;
  return counting(text).map((line) => {
    const header = may.find((name) => line === `${name}:`) ?? null;
    if (!line.startsWith(' ')) {
      key = line.split(':')[0] ?? line;
      list = header;
    }
    return { line, key, list, header, id: `${key}\n${line}` };
  });
}

/** @typedef {ReturnType<typeof keyedLines>[number]} KeyedLine */

/** The entry that a line of a list holds, or null. @param {KeyedLine} keyed */
export function entryIn({ line, list }) {
  if (list === null) return null;
  const match = (list === 'allowBuilds' ? ALLOW_ENTRY : LIST_ENTRY).exec(line);
  if (match === null) return null;
  const [, , name = '', versions = ''] = match;
  return { list, name, text: `${name}${versions}` };
}

/**
 * Splits the lines of the result into those of the kit, each once, and the others.
 * @param {KeyedLine[]} kit @param {KeyedLine[]} found
 */
function matched(kit, found) {
  const open = [...kit];
  /** @type {KeyedLine[]} */
  const ofKit = [];
  /** @type {KeyedLine[]} */
  const others = [];
  for (const keyed of found) {
    const at = open.findIndex((one) => one.id === keyed.id);
    if (at === -1) others.push(keyed);
    else ofKit.push(...open.splice(at, 1));
  }
  return { missing: open, ofKit, others };
}

/**
 * The lines of the app that are not allowed, and the entries and lists that stand there twice.
 * @param {KeyedLine[]} others @param {{ ofKit: KeyedLine[], kit: KeyedLine[] }} known
 */
function ownLines(others, { ofKit, kit }) {
  const key = (/** @type {{ list: string, text: string }} */ { list, text }) => `${list}\n${text}`;
  const headers = new Set(ofKit.flatMap(({ header }) => (header === null ? [] : [header])));
  const entries = new Set(
    ofKit.flatMap((one) => {
      const entry = entryIn(one);
      return entry === null ? [] : [key(entry)];
    }),
  );
  // A package that the kit allows or refuses to build does not come back, also not with a version.
  const builds = (/** @type {KeyedLine[]} */ lines) =>
    new Set(lines.map(entryIn).flatMap((entry) => (entry?.list === 'allowBuilds' ? [entry.name] : [])));
  const [kitBuilds, present] = [builds(kit), builds(ofKit)];
  /** @type {{ extra: string[], double: string[] }} */
  const lines = { extra: [], double: [] };
  for (const keyed of others) {
    const entry = entryIn(keyed);
    if (keyed.header !== null) {
      if (headers.has(keyed.header)) lines.double.push(twice(keyed.header));
      headers.add(keyed.header);
    } else if (entry === null) lines.extra.push(keyed.line);
    else if (entry.list === 'allowBuilds' && kitBuilds.has(entry.name)) {
      if (present.has(entry.name)) lines.double.push(twice(entry.text));
      else lines.extra.push(keyed.line);
    } else {
      if (entries.has(key(entry))) lines.double.push(twice(entry.text));
      entries.add(key(entry));
    }
  }
  return lines;
}

/** @param {Shared} shared @returns {string[]} */
function workspaceLines({ kit, found, may }) {
  const hidden = hiddenCharacter(found);
  if (hidden !== null) return [hidden];
  const kits = keyedLines(kit, may);
  const { missing, ofKit, others } = matched(kits, keyedLines(found, may));
  const { extra, double } = ownLines(others, { ofKit, kit: kits });
  const notAllowed = extra.map(
    (line) =>
      `not allowed: ${shown(line)}. An app adds only entries to allowBuilds, trustPolicyExclude and minimumReleaseAgeExclude, each with an exact version (allowBuilds also without).`,
  );
  const lines = [...missing.map(({ line }) => kitLine(line)), ...notAllowed];
  // The order is looked at only when every line is there and no line is too many.
  if (lines.length === 0) {
    const moved = kits.find((one, at) => ofKit[at]?.id !== one.id);
    if (moved !== undefined) lines.push(kitLine(moved.line));
  }
  return [...lines, ...double];
}

/** The id that a line of a block gives, or null. @param {string} line */
export const idIn = (line) => /^id = "(.*)"$/.exec(line)?.[1] ?? null;

/**
 * The blocks after the lines of the kit: the first line that does not fit, and the ids that stand there twice.
 * @param {string[]} lines @param {readonly string[]} kit
 */
function ownBlocks(lines, kit) {
  const ids = new Set(kit.map(idIn));
  /** @type {string[]} */
  const double = [];
  for (const [at, line] of lines.entries()) {
    if (OSV_BLOCK[at % OSV_BLOCK.length]?.test(line) !== true) return { unfit: line, double };
    const id = idIn(line);
    if (id === null) continue;
    if (ids.has(id)) double.push(twice(id));
    ids.add(id);
  }
  // A file that ends inside a block: its first line is named.
  const rest = lines.length % OSV_BLOCK.length;
  return { unfit: rest === 0 ? null : (lines.at(-rest) ?? null), double };
}

/** @param {Shared} shared @returns {string[]} */
function osvLines({ kit, found, may }) {
  const hidden = hiddenCharacter(found);
  if (hidden !== null) return [hidden];
  const [kits, own] = [counting(kit), counting(found)];
  const moved = kits.find((line, at) => own[at] !== line);
  if (moved !== undefined) return [kitLine(moved)];
  const added = own.slice(kits.length);
  const { unfit, double } = may.includes('IgnoredVulns')
    ? ownBlocks(added, kits)
    : { unfit: added[0] ?? null, double: [] };
  if (unfit === null) return double;
  const line = `not allowed: ${shown(unfit)}. An app adds only [[IgnoredVulns]] after those of the kit, with id, ignoreUntil (2027-01-31T00:00:00Z) and reason, one line each.`;
  return [line, ...double];
}

/** The data of a ruleset with every list of required checks empty, to compare the rest. @param {Map<string, unknown>} ruleset */
function withoutChecks(ruleset) {
  const rules = ruleset.get('rules');
  if (!Array.isArray(rules)) return Object.fromEntries(ruleset);
  const emptied = rules.map((/** @type {unknown} */ rule) => {
    const fields = entriesOf(rule);
    const parameters = entriesOf(fields?.get('parameters'));
    if (fields === null || parameters === null || !Array.isArray(parameters.get('required_status_checks'))) return rule;
    parameters.set('required_status_checks', []);
    return Object.fromEntries(fields.set('parameters', Object.fromEntries(parameters)));
  });
  return Object.fromEntries(new Map(ruleset).set('rules', emptied));
}

/** An own required check: a name and GitHub Actions, nothing else. @param {unknown} check */
function isOwnForm(check) {
  const name = contextOf(check);
  return name !== '' && isDeepStrictEqual(check, { context: name, integration_id: INTEGRATION_ID });
}

/** The required checks of the result against those of the kit. @param {unknown[]} kit @param {unknown[]} found */
function checkLines(kit, found) {
  const gone = kit.filter((check) => !found.some((one) => isDeepStrictEqual(one, check)));
  const names = new Set();
  const open = [...kit];
  /** @type {{ double: string[], form: string[], own: number }} */
  const lines = { double: [], form: [], own: 0 };
  for (const check of found) {
    const at = open.findIndex((one) => isDeepStrictEqual(one, check));
    const name = contextOf(check);
    if (at !== -1) open.splice(at, 1);
    else if (!isOwnForm(check) && !kit.some((one) => isDeepStrictEqual(one, check))) {
      lines.form.push(
        `an own required check has a context and integration_id ${String(INTEGRATION_ID)}, nothing else: ${shown(name)}`,
      );
      continue;
    } else lines.own += 1;
    if (names.has(name)) lines.double.push(twice(name));
    names.add(name);
  }
  return { ...lines, gone: gone.map((check) => `the required check ${shown(contextOf(check))} of the kit is missing`) };
}

/** @param {Shared} shared @returns {string[]} */
function rulesetLines({ kit, found, may }) {
  const own = objectIn(found);
  if (own === null) return ['is no JSON object'];
  const kits = objectIn(kit);
  if (kits === null) throw new Error('the ruleset of the release is no JSON object');
  const { double, gone, form, own: added } = checkLines(requiredChecks(kits), requiredChecks(own));
  const sameRest = isDeepStrictEqual(withoutChecks(new Map(own)), withoutChecks(new Map(kits)));
  const notAdded = !may.includes('required_status_checks') && added > 0;
  const other = sameRest && !notAdded ? [] : ['only required checks may be added; the rest is as the kit has it'];
  return [...double, ...gone, ...other, ...form];
}

/** Per shared file the lists that have a rule, and the rules. @type {ReadonlyMap<string, { lists: readonly string[], judge: (shared: Shared) => string[] }>} */
const RULES = new Map([
  ['package.json', { lists: ['scripts', ...SECTIONS], judge: packageLines }],
  [
    'pnpm-workspace.yaml',
    { lists: ['allowBuilds', 'trustPolicyExclude', 'minimumReleaseAgeExclude'], judge: workspaceLines },
  ],
  ['osv-scanner.toml', { lists: ['IgnoredVulns'], judge: osvLines }],
  [RULESET, { lists: ['required_status_checks'], judge: rulesetLines }],
]);

/** A shared file or a list without a rule never passes unseen. @param {string} file */
function ruleFor(file) {
  const rule = RULES.get(file);
  if (rule === undefined) throw new Error(`no rule for the shared file ${file}`);
  return rule;
}

/**
 * The differences in the shared files of the result: per file its lines, each already made safe for the log and starting
 * with the path. A file without a difference is not in the map, and neither is one that is no regular file in the result:
 * kit-compare.mjs names that.
 * @param {MergedInput} input
 * @returns {Map<string, string[]>}
 */
export function mergedLines(input) {
  for (const [file, lists] of input.appMayAdd) {
    const rule = ruleFor(file);
    if (lists.some((list) => !rule.lists.includes(list))) throw new Error(`no rule for a list of ${file}`);
  }
  // Also when no rule below comes to read them, such as for a package.json that is not in its plain form.
  requiredOfRelease(input.release);
  /** @type {Map<string, string[]>} */
  const lines = new Map();
  for (const [file, cls] of input.classes) {
    if (cls !== 'merged') continue;
    const { judge } = ruleFor(file);
    const [kit, found] = [input.release(file), input.result(file)];
    if (kit === null) throw new Error(`the release has no file ${file}`);
    if (found === null) continue;
    const problems = judge({ kit, found, may: input.appMayAdd.get(file) ?? [], input });
    if (problems.length > 0)
      lines.set(
        file,
        problems.map((problem) => `${file}: ${problem}`),
      );
  }
  return lines;
}

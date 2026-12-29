// `node scripts/kit/rename-paths.mjs <list.json> [--dry-run]` (spec english-conversion-names, rule 6), run from the
// repository root. The list is an array of `{ kind, old, new, scope? }` in the shape of the rename map, with the kinds
// `file`, `pnpm-script`, `token` and `identifier`. Every move and edit is computed first and judged by the check of kind
// `paths` (invariance-paths.mjs); one red file means nothing is written. Moves and edits under protected paths are
// printed for a hand edit. It lists the files that hold both names of an entry and the files it leaves alone. The
// matching here is its own: the check is the proof and shares none of it. Exit 0 done, 1 refused, 2 usage error.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { testInventory } from './invariance-checks.mjs';
import { pathsContext, pathsDifferences } from './invariance-paths.mjs';
import { formatted } from './invariance-rename.mjs';

/** @typedef {{ kind: string, old: string, new: string, scope?: string, state: string }} Entry */
/** @typedef {{ start: number, end: number, text: string, old: string[] }} Edit `old`: the old names of the entries it can be of */
/** @typedef {{ tracked: Set<string>, plain: Set<string>, moves: Map<string, string>, kept: Map<string, string[]>, bases: Map<string, Entry[]>, entries: Entry[] }} Plan `plain`: the regular files */
/** @typedef {{ file: string, to: string, text: string, records: boolean }} Source */
/** @typedef {{ file: string, to: string, before: string, replaced: string, after: string, both: string[], left: string[] }} Result */

const USAGE = 'usage: node scripts/kit/rename-paths.mjs <list.json> [--dry-run]';
const KINDS = ['file', 'pnpm-script', 'token', 'identifier'];
const BY_HAND = /^(?:(?:starter\/)?\.claude\/|test\/setup\/|\.env\.example$)/;
/** Never read: the map itself, and a generated list that its own command writes again. */
const SKIPPED = new Set(['.kit/rename-map.json', '.kit/parser-keywords.json']);
/**
 * Files that keep their old names, apart from links and relative imports: records, the glossary, the spec of this
 * conversion, and the tools, tests and fixtures of the conversion.
 */
const RECORDS = new RegExp(
  [
    '^(?:docs/(?:template/)?adr|docs/plans|docs/template-changelog\\.d|db/migrations)/',
    '^docs/(?:glossary|normen-vervallen|template-changelog|operations/privacyregister)\\.md$',
    '^docs/template/specs/english-conversion-names\\.md$',
    '^test/rails/privacyregister\\.test\\.ts$',
    '^rails/hooks/lib/bilingual\\.mjs$',
    '^(?:test|scripts|rails)/.*(?:english|expand-)',
  ].join('|'),
);
/** A spec of the conversion quotes old code names as its subject. */
const CONVERSION_SPEC = /^docs\/template\/specs\/english-/;
const PATH_CHAR = /[\w$@./-]/;
const TEST = /\.(?:test|spec)\.(?:ts|tsx|mts|cts|js|jsx|mjs|cjs)$/;

/** @param {string} value */
const quote = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** @param {string} listFile @returns {Entry[]} */
function readList(listFile) {
  /** @type {unknown} */
  const data = JSON.parse(readFileSync(listFile, 'utf8'));
  if (!Array.isArray(data)) throw new Error('the list is not an array');
  return data.map((item) => {
    const { kind, old, scope } = Object(item);
    const next = Object(item)['new'];
    const named = typeof old === 'string' && old !== '' && typeof next === 'string' && next !== '';
    if (!named || !KINDS.includes(kind) || (kind === 'identifier' && typeof scope !== 'string'))
      throw new Error(`not an entry: ${JSON.stringify(item)}`);
    return { kind, old, new: next, ...(scope === undefined ? {} : { scope }), state: 'planned' };
  });
}

/** @param {readonly Entry[]} entries @returns {Plan} */
function planOf(entries) {
  // From a subdirectory git lists other paths than the entries hold, and the proof would read that same wrong list.
  const top = spawnSync('git', ['rev-parse', '--show-prefix'], { encoding: 'utf8' });
  if (top.status !== 0 || top.stdout.trim() !== '') throw new Error('run from the repository root');
  const listed = spawnSync('git', ['ls-files', '-s', '-z'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (listed.status !== 0) throw new Error('git ls-files failed');
  // `<mode> <id> <stage>\t<file>`; a link or a submodule has another mode and is not read.
  const staged = listed.stdout.split('\u0000').map((line) => [line.slice(0, 3), line.slice(line.indexOf('\t') + 1)]);
  const present = staged.filter(([, file = '']) => file !== '' && existsSync(file));
  const tracked = new Set(present.map(([, file = '']) => file));
  const plain = new Set(present.flatMap(([mode, file = '']) => (mode === '100' ? [file] : [])));
  const files = entries.filter((entry) => entry.kind === 'file');
  const moves = new Map(files.filter((entry) => tracked.has(entry.old)).map((entry) => [entry.old, entry.new]));
  const bases = Map.groupBy(files, (entry) => path.posix.basename(entry.old));
  const renamed = new Set(files.map((entry) => entry.old));
  const kept = Map.groupBy(
    [...tracked].filter((file) => !renamed.has(file)),
    (file) => path.posix.basename(file),
  );
  return { tracked, plain, moves, bases, kept, entries: [...entries] };
}

/** The targets that stop the run before anything is computed. @param {Plan} plan */
function taken(plan) {
  const targets = [...plan.moves.values()];
  const twice = targets.filter((target, i) => targets.indexOf(target) !== i);
  const files = plan.entries.filter((entry) => entry.kind === 'file');
  return [
    // An entry whose file has moved already still gives its references.
    ...files
      .filter((entry) => !plan.tracked.has(entry.old) && !plan.tracked.has(entry.new))
      .map(({ old }) => `${old} is not a file of the repository`),
    ...targets.filter((target) => existsSync(target)).map((target) => `${target} exists already`),
    ...twice.map((target) => `${target} is the new name of two files`),
  ];
}

/** Every maximal run of path characters of a text, without a closing period. @param {string} text */
const runsOf = (text) => new Set([...text.matchAll(/[\w$@./-]+/g)].map((match) => match[0].replace(/\.+$/, '')));

/**
 * Whether a text names the new path of an entry, in full or by its shortest part that differs from the old one.
 * @param {Set<string>} runs @param {Entry} entry
 */
function holdsNew(runs, entry) {
  const [old, next] = [entry.old.split('/'), entry.new.split('/')];
  let count = 1;
  while (old.slice(-count).join('/') === next.slice(-count).join('/')) count += 1;
  const name = next.slice(-count).join('/');
  return runs.has(name) || [...runs].some((run) => run.endsWith(`/${name}`));
}

/** @param {Source} source @param {number} start */
function isLink({ file, text }, start) {
  if (!file.endsWith('.md')) return false;
  const line = text.slice(text.lastIndexOf('\n', start - 1) + 1, start);
  return line.endsWith('](') || /^\[[^\]]+\]:\s*$/.test(line);
}

/**
 * A link or a specifier that starts with a dot, read from the place of the file. Undefined when it is not one that names
 * a file; null when it names a file that stays.
 * @param {Plan} plan @param {Source} source @param {{ start: number, ref: string }} at
 * @returns {Edit | null | undefined}
 */
function relativeEdit(plan, source, { start, ref }) {
  const link = isLink(source, start);
  if (!link && !/^\.\.?\//.test(ref)) return undefined;
  const resolved = path.posix.join(path.posix.dirname(source.file), ref);
  const next = plan.moves.get(resolved);
  if (next === undefined) return link || plan.tracked.has(resolved) ? null : undefined;
  // In a record only a link changes; in code a quoted import is one.
  if (source.records && !link && (source.file.endsWith('.md') || !/["']/.test(source.text[start - 1] ?? '')))
    return null;
  const relative = path.posix.relative(path.posix.dirname(source.to), next);
  const text = ref.startsWith('./') && !relative.startsWith('.') ? `./${relative}` : relative;
  return text === ref ? null : { start, end: start + ref.length, text, old: [resolved] };
}

/**
 * Whether the end of a path can mean a file that keeps its name, or, when no entry ends in it, another file.
 * @param {Plan} plan @param {string} name @param {readonly Entry[]} under
 */
function namesOther(plan, name, under) {
  const ends = (/** @type {string} */ file) => file.endsWith(`/${name}`);
  if (plan.kept.get(path.posix.basename(name))?.some(ends)) return true;
  return under.length === 0 && name.includes('/') && [...plan.tracked].some(ends);
}

/** A whole path or a tail of one inside a reference. @param {Plan} plan @param {{ start: number, ref: string }} at */
function namedEdit(plan, { start, ref }) {
  const trimmed = ref.replace(/^\/+/, '');
  const offset = start + ref.length - trimmed.length;
  const parts = trimmed.split('/');
  const entries = plan.bases.get(parts.at(-1) ?? '') ?? [];
  for (let from = 0; from < parts.length; from += 1) {
    const name = parts.slice(from).join('/');
    const at = offset + trimmed.length - name.length;
    const whole = entries.find((entry) => entry.old === name);
    if (whole !== undefined) return { start: at, end: at + name.length, text: whole.new, old: [whole.old] };
    if (from === 0 && plan.tracked.has(name)) return null;
    const under = entries.filter((entry) => entry.old.endsWith(`/${name}`));
    if ((from === 0 || under.length > 0) && namesOther(plan, name, under)) return null;
    if (under.length === 0) continue;
    const count = parts.length - from;
    const tails = new Set(
      under.map((entry) =>
        entry.old.split('/').length === entry.new.split('/').length ? entry.new.split('/').slice(-count).join('/') : '',
      ),
    );
    const [text = ''] = tails;
    if (tails.size !== 1 || text === '' || text === name) return null;
    return { start: at, end: at + name.length, text, old: under.map((entry) => entry.old) };
  }
  return null;
}

/** The references that end in the basename of a `file` entry. @param {Plan} plan @param {Source} source */
function references(plan, source) {
  const { text } = source;
  const found = [];
  for (const base of plan.bases.keys())
    for (let at = text.indexOf(base); at !== -1; at = text.indexOf(base, at + 1)) {
      const end = at + base.length;
      const closed = !/^(?:[\w/$@-]|\.+[\w$@/-])/.test(text.slice(end, end + 8));
      const opened = at === 0 || text[at - 1] === '/' || !PATH_CHAR.test(text[at - 1] ?? '');
      if (!closed || !opened) continue;
      let start = at;
      while (start > 0 && PATH_CHAR.test(text[start - 1] ?? '')) start -= 1;
      found.push({ start, ref: text.slice(start, end) });
    }
  return found;
}

/** The edits of the moved paths. @param {Plan} plan @param {Source} source @returns {Edit[]} */
function fileEdits(plan, source) {
  return references(plan, source).flatMap((at) => {
    let edit = relativeEdit(plan, source, at);
    if (edit === undefined) edit = source.records ? null : namedEdit(plan, at);
    return edit === null ? [] : [edit];
  });
}

/** @param {string} text @param {RegExp} pattern @param {Entry} entry @returns {Edit[]} */
const matches = (text, pattern, entry) =>
  [...text.matchAll(pattern)].map((match) => ({
    start: match.index,
    end: match.index + match[0].length,
    text: entry.new,
    old: [entry.old],
  }));

/** The places of one `pnpm` script name or environment name. @param {Source} source @param {Entry} entry @param {string} name */
function wordPlaces({ file, text }, entry, name) {
  const word = quote(name);
  if (entry.kind === 'token') return matches(text, new RegExp(`(?<!\\w)${word}(?!\\w)`, 'g'), entry);
  const command = `(?<=\\bpnpm[ \\t]+(?:run[ \\t]+)?)${word}(?![\\w-]|[:.]\\w)`;
  const found = matches(text, new RegExp(command, 'g'), entry);
  if (name.includes(':') && !/\.(?:json|ya?ml)$/.test(file))
    found.push(...matches(text, new RegExp(`(?<=(["'\`]))${word}(?=\\1)`, 'g'), entry));
  const block = path.posix.basename(file) === 'package.json' ? /"scripts"\s*:\s*\{[^]*?\n\s*\}/.exec(text) : null;
  if (block === null) return found;
  const keys = matches(block[0], new RegExp(`(?<=\\n\\s*")${word}(?="\\s*:)`, 'g'), entry);
  return [...found, ...keys.map((key) => ({ ...key, start: key.start + block.index, end: key.end + block.index }))];
}

/** The stretches between backticks of one line that starts at `start`. @param {string} line @param {number} start */
function ticked(line, start) {
  let at = start;
  return line.split('`').flatMap((part, i) => {
    const stretch = { start: at, text: part };
    at += part.length + 1;
    return i % 2 === 1 ? [stretch] : [];
  });
}

/** The stretches between backticks on the lines of a Markdown text, outside fenced blocks. @param {string} text */
function codeStretches(text) {
  const stretches = [];
  let offset = 0;
  let fenced = false;
  for (const line of text.split('\n')) {
    if (/^\s*(?:```|~~~)/.test(line)) fenced = !fenced;
    else if (!fenced) stretches.push(...ticked(line, offset));
    offset += line.length + 1;
  }
  return stretches;
}

/** Old code names in the code of a Markdown file under their scope. @param {Source} source @param {readonly Entry[]} entries */
function codeNameEdits({ file, text }, entries) {
  const scoped = entries.filter(
    ({ kind, scope = '' }) => kind === 'identifier' && (scope.endsWith('/') ? file.startsWith(scope) : file === scope),
  );
  if (!file.endsWith('.md') || scoped.length === 0) return [];
  const stretches = codeStretches(text);
  return scoped.flatMap((entry) => {
    const pattern = new RegExp(`(?<![\\w$/-])${quote(entry.old)}(?![\\w$/-]|\\.(?:[mc]?[jt]sx?|md|json)\\b)`, 'g');
    return stretches.flatMap((stretch) =>
      matches(stretch.text, pattern, entry).map((edit) => ({
        ...edit,
        start: edit.start + stretch.start,
        end: edit.end + stretch.start,
      })),
    );
  });
}

/** The edits of one file, and the names it holds both of. @param {Plan} plan @param {Source} source */
function editsOf(plan, source) {
  const paths = fileEdits(plan, source);
  const words = source.records
    ? []
    : plan.entries
        .filter((entry) => entry.kind === 'token' || entry.kind === 'pnpm-script')
        .flatMap((entry) => wordPlaces(source, entry, entry.old));
  const runs = runsOf(source.text);
  const files = new Set(paths.flatMap((edit) => edit.old));
  const heldFiles = plan.entries.filter(
    (entry) => entry.kind === 'file' && files.has(entry.old) && holdsNew(runs, entry),
  );
  const heldWords = plan.entries.filter(
    (entry) => ['token', 'pnpm-script'].includes(entry.kind) && wordPlaces(source, entry, entry.new).length > 0,
  );
  const isHeld = (/** @type {Edit} */ edit, /** @type {readonly Entry[]} */ list) =>
    list.some((entry) => edit.old.includes(entry.old));
  const held = [...paths.filter((edit) => isHeld(edit, heldFiles)), ...words.filter((edit) => isHeld(edit, heldWords))];
  const both = [...new Set(held.map((edit) => `${source.text.slice(edit.start, edit.end)} and ${edit.text}`))];
  const free = [...paths, ...words].filter((edit) => !held.includes(edit));
  const quoting = source.records || CONVERSION_SPEC.test(source.file);
  return { edits: [...free, ...(quoting ? [] : codeNameEdits(source, plan.entries))], both };
}

/** The text with the edits made; of two that overlap the first and longest counts. @param {string} text @param {Edit[]} edits */
function applied(text, edits) {
  let result = '';
  let end = 0;
  for (const edit of edits.toSorted((a, b) => a.start - b.start || b.end - a.end)) {
    if (edit.start < end) continue;
    result += text.slice(end, edit.start) + edit.text;
    end = edit.end;
  }
  return result + text.slice(end);
}

/** The basenames of moved files that a record still names. @param {Plan} plan @param {Source} source @param {string} after */
function leftAlone(plan, source, after) {
  if (!source.records) return [];
  return [...plan.moves.keys()].filter((old) => after.includes(old));
}

/** What the run does to one file, or null when nothing. @param {Plan} plan @param {string} file @returns {Promise<Result | null>} */
async function resultOf(plan, file) {
  const to = plan.moves.get(file) ?? file;
  if (SKIPPED.has(file) || !plan.plain.has(file)) return null;
  const before = readFileSync(file, 'utf8');
  const source = { file, to, text: before, records: RECORDS.test(file) };
  const binary = before.includes('\u0000');
  const { edits, both } = binary ? { edits: [], both: [] } : editsOf(plan, source);
  const replaced = applied(before, edits);
  const after = replaced === before ? before : await formatted(to, replaced);
  const left = leftAlone(plan, source, after);
  if (file === to && after === before && both.length === 0 && left.length === 0) return null;
  return { file, to, before, replaced, after, both, left };
}

/** Why the planned change of the files is not proven. @param {Plan} plan @param {readonly Result[]} results */
async function refusals(plan, results) {
  const next = new Set([...plan.tracked].map((file) => plan.moves.get(file) ?? file));
  const context = pathsContext(plan.entries, plan.tracked, next);
  const lines = [];
  for (const { file, to, before, after } of results) {
    if (TEST.test(file) && !TEST.test(to)) lines.push(`${to}: renamed out of test discovery (${file})`);
    else if (TEST.test(to))
      lines.push(...testInventory(before, after, { file: to }).map((difference) => `${to}: ${difference}`));
    const differences = await pathsDifferences({ ...context, from: file, to }, { before, after });
    lines.push(...differences.map((difference) => `${to}: ${difference}`));
  }
  return lines;
}

/** The lines for a file that a person changes. @param {Result} result */
function byHand({ file, to, before, replaced, after }) {
  const old = before.split('\n');
  const lines = replaced
    .split('\n')
    .flatMap((line, i) => (line === old[i] ? [] : [`edit by hand: ${to}:${String(i + 1)}: ${line}`]));
  const move = file === to ? [] : [`move by hand: ${file} -> ${to}`];
  return [...move, ...lines, ...(after === replaced ? [] : [`format after the edit: ${to}`])];
}

/** Moves and writes one file. @param {Result} result */
function write({ file, to, before, after }) {
  if (file !== to) {
    mkdirSync(path.dirname(to), { recursive: true });
    renameSync(file, to);
  }
  if (after !== before) writeFileSync(to, after);
}

/** Writes the file, or prints what a person does with it. @param {Result} result @param {boolean} dry */
function apply(result, dry) {
  if (!BY_HAND.test(result.file)) {
    if (!dry) write(result);
  } else if (result.after !== result.before || result.file !== result.to)
    for (const line of byHand(result)) console.info(line);
}

/** @param {readonly Result[]} results @param {boolean} dry */
function report(results, dry) {
  for (const result of results) {
    apply(result, dry);
    for (const names of result.both) console.info(`both names, left as they are: ${result.file}: ${names}`);
    if (result.left.length > 0) console.info(`left alone, holds old names: ${result.file}: ${result.left.join(', ')}`);
  }
  const count = (/** @type {readonly Result[]} */ list) => {
    const moved = list.filter((result) => result.file !== result.to).length;
    const edited = list.filter((result) => result.after !== result.before).length;
    return `${String(moved)} moves, ${String(edited)} edited files`;
  };
  const hand = results.filter((result) => BY_HAND.test(result.file));
  const own = results.filter((result) => !BY_HAND.test(result.file));
  console.info(`rename-paths: ${count(own)}${dry ? ' (dry run)' : ''}; left for a hand edit: ${count(hand)}`);
}

/** @param {readonly string[]} args */
async function main(args) {
  const flags = args.filter((arg) => arg.startsWith('--'));
  const [listFile, ...rest] = args.filter((arg) => !arg.startsWith('--'));
  if (listFile === undefined || rest.length > 0 || flags.some((flag) => flag !== '--dry-run')) {
    console.error(USAGE);
    return 2;
  }
  const plan = planOf(readList(listFile));
  let refused = taken(plan);
  /** @type {Result[]} */
  const results = [];
  if (refused.length === 0) {
    for (const file of plan.tracked) {
      const result = await resultOf(plan, file);
      if (result !== null) results.push(result);
    }
    refused = await refusals(plan, results);
  }
  if (refused.length > 0) {
    for (const line of refused) console.error(`rename-paths: ${line}`);
    return 1;
  }
  report(results, flags.includes('--dry-run'));
  return 0;
}

if (import.meta.main)
  try {
    process.exitCode = await main(process.argv.slice(2));
  } catch (error) {
    console.error(`rename-paths: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }

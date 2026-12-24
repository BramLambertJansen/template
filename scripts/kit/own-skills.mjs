// The text of the skills on `ownSkills` that the main session lands itself (ADR 0129, spec land-own-skills). Also the two
// GitHub readers it shares with pr-merge.mjs, which imports this module (so not the other way round).
import { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';
import { TextDecoder } from 'node:util';
import { nederlandseGates, onderhoudVan } from '../../rails/hooks/lib/padtabel.mjs';
import { HIDDEN, visibleLines } from './route.mjs';
import { FRAGMENT_MAP, FRAGMENT_NAAM } from './template-release.mjs';
import { veld } from './veld.mjs';

/** @typedef {(endpoint: string) => unknown} Api */
/** @typedef {'encoding' | 'frontmatter' | 'description' | 'command'} SkillFault reasons 5 to 8 of the spec, in that order */
/** @typedef {{ excused: ReadonlySet<string>, reasons: string[], notices: string[] }} OwnSkillsOutcome */
/** @typedef {{ mode: string, type: string, sha: string }} Entry */
/** @typedef {{ path: string, before: Entry | undefined, after: Entry | undefined }} Changed */

const SHA = /^[0-9a-f]{40}$/;
// Characters that show nothing and are not all in HIDDEN, like variation selectors and U+3164.
const IGNORABLE = /\p{Default_Ignorable_Code_Point}/u;
// What only looks like the `Trials:` line (indented, quoted, bold, a list mark or another case) counts as a second one.
const LOOKS_LIKE_TRIALS = /^[\s>#*_+\-\d.)]*trials[\s*_]*:/i;
const SKILL_PATH = /^\.claude\/skills\/([a-z0-9][a-z0-9-]*)\/SKILL\.md$/;

/** @param {unknown} waarde */
const tekst = (waarde) => (typeof waarde === 'string' ? waarde : '');

/** A list over pages; `sleutel` when the items are under a field. @param {Api} api @param {string} endpoint @param {string} [sleutel] */
export function alle(api, endpoint, sleutel) {
  /** @type {unknown[]} */
  const items = [];
  for (let pagina = 1; pagina <= 10; pagina += 1) {
    const scheiding = endpoint.includes('?') ? '&' : '?';
    const antwoord = api(`${endpoint}${scheiding}per_page=100&page=${String(pagina)}`);
    const deel = sleutel === undefined ? antwoord : veld(antwoord, sleutel);
    if (!Array.isArray(deel)) throw new Error(`GitHub answer is no list: ${endpoint}`);
    items.push(...deel);
    if (deel.length < 100) return items;
  }
  throw new Error(`Too many items: ${endpoint}`);
}

/** A file on a commit of main, via the contents API. @param {Api} api @param {{ repo: string, sha: string, bestand: string }} doel */
export function bestandOp(api, { repo, sha, bestand }) {
  try {
    const inhoud = tekst(veld(api(`repos/${repo}/contents/${bestand}?ref=${sha}`), 'content'));
    return JSON.parse(Buffer.from(inhoud, 'base64').toString('utf8'));
  } catch {
    return null;
  }
}

const FAULTS = /** @type {const} */ (['encoding', 'frontmatter', 'description', 'command']);
/** @type {Record<SkillFault, (file: string) => string>} */
const FAULT_REASONS = {
  encoding: (file) => `${file} is not valid UTF-8 or holds a control or invisible character`,
  frontmatter: (file) => `the frontmatter of ${file} changes outside its description`,
  description: (file) => `the description of ${file} is not one plain line`,
  command: (file) => `${file} holds a command that runs when the skill loads`,
};
const UNREADABLE = 'the change cannot be read from GitHub';
const FRAGMENTS = `the PR needs exactly one new changelog fragment in ${FRAGMENT_MAP}/`;
const TRIALS =
  'the PR description needs one line "Trials: <skill> <task>, <task>; <skill> <task>: all passed" that names every changed skill once';

/**
 * The paths of `ownSkills` for this repository; empty on any other shape, never a throw (AC-2).
 * @param {unknown} gates `.claude/gates.json` on the tip of main, parsed @param {string} repo `<owner>/<repo>`
 * @returns {Set<string>}
 */
export function ownSkillList(gates, repo) {
  try {
    const tabel = nederlandseGates(gates);
    const home = onderhoudVan(veld(tabel, 'onderhoud'))?.repository;
    const listed = veld(tabel, 'ownSkills');
    if (home?.toLowerCase() !== repo.toLowerCase() || !Array.isArray(listed)) return new Set();
    const paths = listed.filter((entry) => typeof entry === 'string' && SKILL_PATH.test(entry));
    const unique = new Set(paths);
    return paths.length === listed.length && unique.size === listed.length ? unique : new Set();
  } catch {
    return new Set();
  }
}

/**
 * The one `Trials:` line of a PR description when it has the agreed form and names every skill of `skills` once and no
 * other, otherwise null (spec point 4). Pure.
 * @param {string | null} body the PR description @param {readonly string[]} skills the names of the changed skills
 * @returns {string | null}
 */
export function trialsLine(body, skills) {
  const [line, ...others] = visibleLines(body ?? '').filter((text) => LOOKS_LIKE_TRIALS.test(text));
  if (line === undefined || others.length > 0) return null;
  const trimmed = line.trimEnd();
  const groups = /^Trials: (.+): all passed$/.exec(trimmed)?.[1]?.split('; ') ?? [];
  const named = groups.map((group) => /^([a-z0-9][a-z0-9-]*) #?\d+(?:, #?\d+)*$/.exec(group)?.[1] ?? '');
  const same = named.toSorted().join('\n') === skills.toSorted().join('\n');
  return groups.length > 0 && same ? trimmed : null;
}

const DESCRIPTION = 'description: ';

/** @param {string} line */
const isDescription = (line) => line.startsWith(DESCRIPTION);

/** One plain YAML line: no quote, block or flow form, and nothing that ends the frontmatter. @param {string} value */
const isPlain = (value) => /^[\p{L}\p{N}]/u.test(value) && !/: | #|---|:$/.test(value);

/** The text when the bytes are valid UTF-8, a byte order mark kept, else null. */
function decoded(/** @type {Uint8Array} */ bytes) {
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    return null;
  }
}

/** Whether the text holds a control or invisible character other than the line break. @param {string} text */
const holdsUnseen = (text) => [HIDDEN, IGNORABLE].some((unseen) => unseen.test(text.replaceAll('\n', '')));

/** The lines from the opening `---` up to the closing one, or null. @param {string[]} lines */
function frontmatterOf(lines) {
  const end = lines.indexOf('---', 1);
  return lines[0] === '---' && end > 0 ? lines.slice(0, end) : null;
}

/**
 * The first fault of one changed `SKILL.md` against the merge base, or null (spec point 3). Pure.
 * @param {Uint8Array} before the bytes in the merge base @param {Uint8Array} after the bytes on the head
 * @returns {SkillFault | null}
 */
export function skillFault(before, after) {
  const [was, text] = [decoded(before), decoded(after)];
  if (was === null || text === null || holdsUnseen(text)) return 'encoding';
  const lines = text.split('\n');
  const [front, oldFront] = [frontmatterOf(lines), frontmatterOf(was.split('\n'))];
  if (front === null || oldFront === null || front.length !== oldFront.length) return 'frontmatter';
  const changed = front.flatMap((line, index) => (line === oldFront[index] ? [] : [[oldFront[index] ?? '', line]]));
  const described = front.filter(isDescription).length === 1;
  if (!changed.every((pair) => described && pair.every(isDescription))) return 'frontmatter';
  if (!changed.every(([, line = '']) => isPlain(line.slice(DESCRIPTION.length)))) return 'description';
  return lines.some((line) => line.includes('!`') || /(?:`{3}|~{3}).*!/.test(line)) ? 'command' : null;
}

/** The entries of a commit's tree without its folders, by path; throws when it is not the whole tree. */
function treeOf(/** @type {Api} */ api, /** @type {string} */ repo, /** @type {string} */ sha) {
  const answer = api(`repos/${repo}/git/trees/${sha}?recursive=1`);
  const entries = veld(answer, 'tree');
  if (veld(answer, 'truncated') !== false || !Array.isArray(entries)) throw new Error('tree not whole');
  /** @type {Map<string, Entry>} */
  const files = new Map();
  for (const item of entries) {
    const [path, mode, type, blob] = ['path', 'mode', 'type', 'sha'].map((key) => tekst(veld(item, key)));
    if (!path || !mode || !type || !blob) throw new Error('tree entry unreadable');
    if (type !== 'tree') files.set(path, { mode, type, sha: blob });
  }
  return files;
}

/** Every path that differs between the merge base and the head, in alphabetical order (spec point 2). */
function changedPaths(/** @type {Api} */ api, /** @type {{ repo: string, main: string, head: string }} */ target) {
  const { repo, main, head } = target;
  const compared = api(`repos/${repo}/compare/${main}...${head}`);
  const base = tekst(veld(veld(compared, 'merge_base_commit'), 'sha'));
  if (!SHA.test(base)) throw new Error('no merge base');
  const [old, next] = [treeOf(api, repo, base), treeOf(api, repo, head)];
  const paths = [...new Set([...old.keys(), ...next.keys()])].toSorted();
  return paths.flatMap((path) => {
    const [before, after] = [old.get(path), next.get(path)];
    const same = before?.mode === after?.mode && before?.type === after?.type && before?.sha === after?.sha;
    return same ? [] : [{ path, before, after }];
  });
}

/** @param {Entry | undefined} entry */
const isPlainFile = (entry) => entry?.mode === '100644' && entry.type === 'blob';

/** A path in the fragment folder whose name is that of a fragment. @param {string} path */
const isFragment = (path) =>
  path.startsWith(`${FRAGMENT_MAP}/`) && FRAGMENT_NAAM.test(path.slice(FRAGMENT_MAP.length + 1));

/** Reasons 2 to 4: which files the PR changes, or null. */
function shapeFault(/** @type {Changed[]} */ changes, /** @type {ReadonlySet<string>} */ list) {
  const other = changes.find(({ path }) => !list.has(path) && !isFragment(path));
  if (other !== undefined) {
    const shown = other.path.replace(new RegExp(HIDDEN, 'gu'), ' ');
    return `the PR also changes ${shown}: only listed SKILL.md files and one new changelog fragment go together`;
  }
  const skills = changes.filter(({ path }) => list.has(path));
  // The file list names a listed file that the trees do not change: the two do not describe one change.
  if (skills.length === 0) return UNREADABLE;
  const odd = skills.find(({ before, after }) => !isPlainFile(before) || !isPlainFile(after));
  if (odd !== undefined) return `${odd.path} is added, deleted or no plain file: only its text may change`;
  const [fragment, ...more] = changes.filter(({ path }) => isFragment(path));
  const fresh = fragment !== undefined && fragment.before === undefined && isPlainFile(fragment.after);
  return fresh && more.length === 0 ? null : FRAGMENTS;
}

/** The bytes of a blob; throws when they do not have its sha. */
function blobOf(/** @type {Api} */ api, /** @type {string} */ repo, /** @type {string} */ sha) {
  const answer = api(`repos/${repo}/git/blobs/${sha}`);
  if (veld(answer, 'encoding') !== 'base64') throw new Error('blob unreadable');
  const bytes = Buffer.from(tekst(veld(answer, 'content')), 'base64');
  const found = createHash('sha1')
    .update(`blob ${String(bytes.length)}\0`)
    .update(bytes)
    .digest('hex');
  if (found !== sha) throw new Error('blob does not have its sha');
  return bytes;
}

/** Reasons 5 to 8 over the changed skill files: the first reason, then the first path, or null. */
function contentFault(/** @type {Api} */ api, /** @type {string} */ repo, /** @type {Changed[]} */ skills) {
  const faults = skills.map(({ path, before, after }) => {
    const [old, next] = [blobOf(api, repo, before?.sha ?? ''), blobOf(api, repo, after?.sha ?? '')];
    return { path, fault: skillFault(old, next) };
  });
  for (const fault of FAULTS) {
    const hit = faults.find((found) => found.fault === fault);
    if (hit !== undefined) return FAULT_REASONS[fault](hit.path);
  }
  return null;
}

/** @param {string} reason @returns {OwnSkillsOutcome} */
const refused = (reason) => ({ excused: new Set(), reasons: [`own skills: ${reason}`], notices: [] });

/**
 * Spec points 2 to 4 for a PR that touches a listed file; throws on a read that fails.
 * @param {Api} api @param {{ repo: string, nummer: number, head: string, main: string, list: ReadonlySet<string> }} target
 * @returns {OwnSkillsOutcome}
 */
function judged(api, target) {
  const { repo, nummer, list } = target;
  const pull = api(`repos/${repo}/pulls/${String(nummer)}`);
  const body = veld(pull, 'body');
  if (body !== null && typeof body !== 'string') return refused(UNREADABLE);
  const changes = changedPaths(api, target);
  const skills = changes.filter(({ path }) => list.has(path));
  const fault = shapeFault(changes, list) ?? contentFault(api, repo, skills);
  if (fault !== null) return refused(fault);
  const paths = skills.map(({ path }) => path);
  const trials = trialsLine(
    body,
    paths.map((path) => SKILL_PATH.exec(path)?.[1] ?? ''),
  );
  if (trials === null) return refused(TRIALS);
  const notice = `OWN SKILLS (ADR 0129), landing without the owner: ${paths.join(', ')}. NOT PROVEN: this script saw only the form of this line, the reviewer judges the runs: ${trials}`;
  return { excused: new Set(paths), reasons: [], notices: [notice] };
}

/** The tip of main, its list, and whether the file list of the PR names a listed file; null when not, or unreadable. */
function touchedList(/** @type {Api} */ api, /** @type {{ repo: string, nummer: number }} */ { repo, nummer }) {
  try {
    const main = tekst(veld(veld(api(`repos/${repo}/branches/main`), 'commit'), 'sha'));
    if (!SHA.test(main)) return null;
    const list = ownSkillList(bestandOp(api, { repo, sha: main, bestand: '.claude/gates.json' }), repo);
    if (list.size === 0) return null;
    const files = alle(api, `repos/${repo}/pulls/${String(nummer)}/files`);
    const names = files.flatMap((item) => [veld(item, 'filename'), veld(item, 'previous_filename')]);
    return names.some((name) => typeof name === 'string' && list.has(name)) ? { main, list } : null;
  } catch {
    return null;
  }
}

/**
 * What `pr:merge` asks (spec points 2 to 5): the paths that drop out of the two reasons, or the one `own skills:` reason,
 * or the notice. Reads the tip of main itself. Never throws.
 * @param {Api} api @param {{ repo: string, nummer: number, head: string }} target
 * @returns {OwnSkillsOutcome}
 */
export function ownSkillsOutcome(api, target) {
  const touched = touchedList(api, target);
  if (touched === null) return { excused: new Set(), reasons: [], notices: [] };
  try {
    return judged(api, { ...target, ...touched });
  } catch {
    return refused(UNREADABLE);
  }
}

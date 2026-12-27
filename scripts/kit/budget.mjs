// Growth of the factory per PR: `pnpm check:budget [--help]` (spec budget-per-pr). Compares the counted files (see
// countedPaths), the agent models and the words of each skill (spec skill-size-credit) with the base of basis.mjs; there
// are no shared totals. In the template net growth, a raised agent or a growing skill is an error on a pull request
// unless the PR body has a `Factory-growth:` line, a notice elsewhere; an unknown agent model or effort and an
// unreadable side are errors everywhere. An app only reports. The line makes growth visible, it is no consent of the
// owner. Tested in test/rails/budget.test.ts.
import { Buffer } from 'node:buffer';
import { spawnSync } from 'node:child_process';
import { lstatSync, readFileSync, readlinkSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { vergelijkingsbasis } from './basis.mjs';
import { manifestRules, matchesManifest } from './starter-assemble.mjs';
import { naarSamenvatting } from './samenvatting.mjs';
import { inTemplate } from './template-release.mjs';

const PREFIX = 'check:budget: ';
const MANIFEST_FILE = '.kit/starter.json';
const FLOOR_FILE = '.kit/floor.json';
const AGENT_FILE = /^\.claude\/agents\/([^/]+)\.md$/;
/** A skill that counts; those under starter/ are product. */
const SKILL_FILE = /^\.claude\/skills\/([^/]+)\/SKILL\.md$/;
/** Generated files, and the floor list with the code that checks it: adding a floor test never grows the factory. */
const EXCLUDED_FILES = [
  'pnpm-lock.yaml',
  'db/schema.snapshot.sql',
  FLOOR_FILE,
  'scripts/kit/floor.mjs',
  'scripts/kit/floor-tests.mjs',
  'scripts/kit/floor-gate.mjs',
];
/** Product overlays, tests and documents. A new top-level folder counts until it is added here. */
const EXCLUDED_DIRS = ['starter/', 'test/', 'e2e/', 'db/tests/', 'docs/'];
/** The one document that counts: the binding rulebook. */
const COUNTED_DOCUMENT = 'docs/framework.md';
export const MODEL_RANK = ['haiku', 'sonnet', 'opus'];
export const EFFORT_RANK = ['low', 'medium', 'high', 'xhigh', 'max'];
const RANKINGS = /** @type {const} */ ([
  ['model', MODEL_RANK],
  ['effort', EFFORT_RANK],
]);
const ASK = 'name it in the PR body on a line that starts with Factory-growth: and gives the reason';
const DECLARED = 'the PR body declares it with a Factory-growth: line';

const HELP = `Usage: pnpm check:budget [--help]
  Compares the factory with the base (the merge-base with origin/main). In the template, net growth, a raised agent
  model or effort, or a skill with more words (or more words in the skill descriptions together) fails a pull request
  unless a line of the PR body starts with Factory-growth: and gives the reason; outside a pull request it is a notice.
  An app only reports.
`;

/** @typedef {{ model: string, effort: string }} AgentModel */
/** @typedef {{ words: number, description: number }} Skill */
/**
 * @typedef {{ sizes: Map<string, number>, manifest: unknown, floor: unknown, agents: Record<string, AgentModel>,
 *   skills: Record<string, Skill> }} Side
 */
/** @typedef {{ line: string, grows: boolean }} SkillRow */
/** @typedef {{ bytes: number, files: number, largest: { file: string, bytes: number }[], uncounted: string[] }} Growth */
/** @typedef {{ growth: Growth, raised: string[], unknown: string[], skills: SkillRow[] }} Result */
/** @typedef {{ mode: string, sha: string, size: number }} Entry */

/** The frontmatter value of `key`. @param {string} text @param {string} key */
export function frontmatterValue(text, key) {
  const head = /^---\n([\s\S]*?)\n---/.exec(text)?.[1] ?? '';
  return new RegExp(`^${key}:\\s*(\\S+)`, 'm').exec(head)?.[1] ?? '';
}

/** The files that the floor list names; throws when it has no `outcomes`. @param {unknown} floor */
function listedFloorFiles(floor) {
  const outcomes = typeof floor === 'object' && floor !== null && 'outcomes' in floor ? floor.outcomes : undefined;
  if (typeof outcomes !== 'object' || outcomes === null) throw new Error(`${FLOOR_FILE}: outcomes is missing`);
  return Object.values(outcomes).flatMap((entries) =>
    Array.isArray(entries) ? entries.flatMap((e) => (typeof e?.file === 'string' ? [e.file] : [])) : [],
  );
}

/**
 * The paths that count as factory (budget-per-pr/AC-1); throws on an unusable manifest or floor list.
 * @param {readonly string[]} paths @param {unknown} manifest @param {unknown} floor @returns {string[]}
 */
export function countedPaths(paths, manifest, floor) {
  const rules = manifestRules(manifest);
  const excluded = new Set([...EXCLUDED_FILES, ...listedFloorFiles(floor)]);
  return paths.filter(
    (file) =>
      !excluded.has(file) &&
      !matchesManifest(rules, file) &&
      (file === COUNTED_DOCUMENT || !EXCLUDED_DIRS.some((dir) => file.startsWith(dir))),
  );
}

/**
 * Net difference of the counted set, the five files that grow most and the files that stay but no longer count (AC-2).
 * @param {Side} base @param {Side} head @returns {Growth}
 */
export function growthOf(base, head) {
  const before = countedPaths([...base.sizes.keys()], base.manifest, base.floor);
  const after = countedPaths([...head.sizes.keys()], head.manifest, head.floor);
  const counts = new Set(after);
  const uncounted = before.filter((file) => head.sizes.has(file) && !counts.has(file)).sort();
  const stays = new Set(uncounted);
  const old = new Map(before.filter((file) => !stays.has(file)).map((file) => [file, base.sizes.get(file) ?? 0]));
  const sum = (/** @type {number} */ total, /** @type {number} */ size) => total + size;
  const sizes = after.map((file) => ({ file, bytes: head.sizes.get(file) ?? 0 }));
  const largest = sizes
    .map(({ file, bytes }) => ({ file, bytes: bytes - (old.get(file) ?? 0) }))
    .filter(({ bytes }) => bytes > 0)
    .sort((a, b) => b.bytes - a.bytes || a.file.localeCompare(b.file))
    .slice(0, 5);
  const bytes = sizes.map((s) => s.bytes).reduce(sum, 0) - [...old.values()].reduce(sum, 0);
  return { bytes, files: after.length - old.size, largest, uncounted };
}

/** A name from the repository on one line: a line break in it must not start a line of the output. @param {string} name */
const shown = (name) => (/\p{Cc}/u.test(name) ? JSON.stringify(name) : name);

/**
 * Raised agents as `<agent>: model <old> -> <new>` lines, and head agents with an unknown model or effort (AC-3).
 * @param {Record<string, AgentModel>} base @param {Record<string, AgentModel>} head
 * @returns {{ raised: string[], unknown: string[] }}
 */
export function agentChanges(base, head) {
  /** @type {string[]} */
  const raised = [];
  /** @type {string[]} */
  const unknown = [];
  for (const [name, now] of Object.entries(head).sort(([a], [b]) => a.localeCompare(b))) {
    const was = Object.hasOwn(base, name) ? base[name] : undefined;
    for (const [key, ranking] of RANKINGS) {
      const rank = ranking.indexOf(now[key]);
      if (rank === -1) unknown.push(`${shown(name)}: unknown ${key} ${JSON.stringify(now[key])}`);
      if (was === undefined || rank > ranking.indexOf(was[key]))
        raised.push(`${shown(name)}: ${key} ${was?.[key] || '-'} -> ${now[key] || '-'}`);
    }
  }
  return { raised, unknown };
}

/** @param {string} text */
const wordCount = (text) => text.split(/\s+/).filter(Boolean).length;

/** The words of a SKILL.md, and those of its `description` with the indented lines below it. @param {string} text */
function skillSize(text) {
  const head = /^---\n([\s\S]*?)\n---/.exec(text.replaceAll('\r\n', '\n'))?.[1] ?? '';
  const value = /^description:(.*(?:\n(?:[ \t].*)?)*)/m.exec(head)?.[1] ?? '';
  // A lone block mark on the line of the key is YAML, not a word.
  return { words: wordCount(text), description: wordCount(value.replace(/^[ \t]*[>|][+-]?[ \t]*(?=\n|$)/, '')) };
}

/**
 * A row per skill whose words differ, then one for the descriptions together (skill-size-credit/AC-1, AC-2).
 * @param {Record<string, Skill>} base @param {Record<string, Skill>} head @returns {SkillRow[]}
 */
function skillChanges(base, head) {
  const words = (/** @type {Record<string, Skill>} */ skills, /** @type {string} */ name) =>
    Object.hasOwn(skills, name) ? skills[name]?.words : undefined;
  const names = [...new Set([...Object.keys(base), ...Object.keys(head)])].sort((a, b) => a.localeCompare(b));
  const rows = names.flatMap((name) => {
    const [was, now] = [words(base, name), words(head, name)];
    if (was === now) return [];
    const line = `skill ${shown(name)}: ${String(was ?? '-')} -> ${String(now ?? '-')} words`;
    return [{ line, grows: now !== undefined && (was === undefined || now > was) }];
  });
  const total = (/** @type {Record<string, Skill>} */ skills) =>
    Object.values(skills).reduce((sum, { description }) => sum + description, 0);
  const [was, now] = [total(base), total(head)];
  if (was === now) return rows;
  return [...rows, { line: `skill descriptions: ${String(was)} -> ${String(now)} words in total`, grows: now > was }];
}

/**
 * Whether a visible line of a PR body starts with `<label>:` and gives a reason.
 * @param {string | null} body @param {string} label a plain word, no regex
 */
export function declaresLine(body, label) {
  const declaration = new RegExp(`^(?:[-*] )?${label}:[ \\t]+(\\S.*)$`);
  const visible = (body ?? '').replace(/<!--[\s\S]*?(?:-->|$)/g, '');
  return visible.split('\n').some((line) => {
    const reason = declaration.exec(line.replace(/\r$/, ''))?.[1]?.trim();
    return reason !== undefined && reason !== '<reason>';
  });
}

/** Whether a PR body has a valid `Factory-growth:` line (AC-4). @param {string | null} body @returns {boolean} */
export const declaresGrowth = (body) => declaresLine(body, 'Factory-growth');

/** @param {string} root @param {readonly string[]} args @param {string} [input] @returns {Buffer} */
function git(root, args, input) {
  const r = spawnSync('git', args, { cwd: root, input, maxBuffer: 256 * 1024 * 1024 });
  if (r.status !== 0) {
    const cause = r.error?.message ?? r.stderr.toString('utf8').trim();
    throw new Error(`git ${args[0] ?? ''} failed: ${cause}`);
  }
  return r.stdout;
}

/**
 * The records `<fields>\t<path>\0` of `ls-tree -z` and `ls-files -z`. Throws on output that is not UTF-8: a name that
 * cannot be decoded would not be found on disk and would count as deleted.
 * @param {Buffer} out @returns {{ fields: string[], file: string }[]}
 */
function records(out) {
  const text = out.toString('utf8');
  if (!Buffer.from(text, 'utf8').equals(out)) {
    throw new Error('git output is not valid UTF-8: a file name cannot be decoded');
  }
  return text
    .split('\0')
    .filter(Boolean)
    .map((record) => {
      const tab = record.indexOf('\t');
      return { fields: record.slice(0, tab).split(/ +/), file: record.slice(tab + 1) };
    });
}

/**
 * The files of a commit with their sizes; a submodule has none (`-`). Any other non-number (a missing object) is NaN,
 * which sideOf refuses after the blobs are read.
 * @param {string} root @param {string} commit
 */
function treeEntries(root, commit) {
  return new Map(
    records(git(root, ['ls-tree', '-r', '-l', '-z', commit])).map(({ fields, file }) => {
      const [mode = '', , sha = '', size = ''] = fields;
      const bytes = /^\d+$/.test(size) ? Number(size) : Number.NaN;
      return [file, { mode, sha, size: size === '-' ? 0 : bytes }];
    }),
  );
}

/**
 * The size in the working tree (of a symlink: the length of its target), or null when the file is gone.
 * @param {string} file @returns {number | null}
 */
function diskSize(file) {
  try {
    const stat = lstatSync(file);
    if (stat.isSymbolicLink()) return Buffer.byteLength(readlinkSync(file));
    return stat.isDirectory() ? null : stat.size;
  } catch (error) {
    if (error instanceof Error && 'code' in error && (error.code === 'ENOENT' || error.code === 'ENOTDIR')) return null;
    throw error;
  }
}

/** The text in the working tree; of a symlink its target, as its blob in a commit holds. @param {string} file */
function diskText(file) {
  try {
    return readlinkSync(file);
  } catch (error) {
    // EINVAL: the file is no symlink.
    if (error instanceof Error && 'code' in error && error.code === 'EINVAL') return readFileSync(file, 'utf8');
    throw error;
  }
}

/** The paths of the index with their size in the working tree. @param {string} root */
function worktreeEntries(root) {
  /** @type {Map<string, Entry>} */
  const entries = new Map();
  for (const { fields, file } of records(git(root, ['ls-files', '-s', '-z']))) {
    const [mode = '', sha = ''] = fields;
    const size = mode === '160000' ? 0 : diskSize(path.join(root, file));
    if (size !== null) entries.set(file, { mode, sha, size });
  }
  return entries;
}

/** The contents of blobs, in one git call. @param {string} root @param {readonly string[]} shas */
function readBlobs(root, shas) {
  const out = git(root, ['cat-file', '--batch'], shas.map((sha) => `${sha}\n`).join(''));
  /** @type {Map<string, string>} */
  const blobs = new Map();
  let at = 0;
  for (const sha of shas) {
    const end = out.indexOf('\n', at);
    const size = Number(out.subarray(at, end).toString('utf8').split(' ')[2]);
    if (end === -1 || Number.isNaN(size)) throw new Error(`git cat-file failed: object ${sha} cannot be read`);
    blobs.set(sha, out.subarray(end + 1, end + 1 + size).toString('utf8'));
    at = end + size + 2;
  }
  return blobs;
}

/** @param {string} text @param {string} name @returns {unknown} */
function parsed(text, name) {
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new Error(`${name} is not JSON`, { cause: error });
  }
}

/**
 * One side of the comparison: sizes from `entries`, manifest, floor list, agents and skills from `read`.
 * @param {string} label @param {Map<string, Entry>} entries @param {(file: string) => string} read @returns {Side}
 */
function sideOf(label, entries, read) {
  const required = (/** @type {string} */ file) => {
    if (!entries.has(file)) throw new Error(`${label}: ${file} is missing`);
    return parsed(read(file), `${label}: ${file}`);
  };
  const agents = [...entries.keys()].flatMap((file) => {
    const name = AGENT_FILE.exec(file)?.[1];
    if (name === undefined) return [];
    const text = read(file);
    return [[name, { model: frontmatterValue(text, 'model'), effort: frontmatterValue(text, 'effort') }]];
  });
  const skills = [...entries.keys()].flatMap((file) => {
    const name = SKILL_FILE.exec(file)?.[1];
    return name === undefined ? [] : [[name, skillSize(read(file))]];
  });
  const sizes = new Map([...entries].map(([file, { size }]) => [file, size]));
  const sizeless = [...sizes].find(([, size]) => Number.isNaN(size));
  if (sizeless) throw new Error(`git ls-tree failed: ${label}: no size for ${shown(sizeless[0])}`);
  return {
    sizes,
    manifest: required(MANIFEST_FILE),
    floor: required(FLOOR_FILE),
    agents: Object.fromEntries(agents),
    skills: Object.fromEntries(skills),
  };
}

/** A side from a commit: all its blobs are read at once. @param {string} root @param {string} commit @param {string} label */
function commitSide(root, commit, label) {
  const entries = treeEntries(root, commit);
  const wanted = [...entries].filter(
    ([file]) => file === MANIFEST_FILE || file === FLOOR_FILE || AGENT_FILE.test(file) || SKILL_FILE.test(file),
  );
  const blobs = readBlobs(
    root,
    wanted.map(([, { sha }]) => sha),
  );
  return sideOf(label, entries, (file) => blobs.get(entries.get(file)?.sha ?? '') ?? '');
}

/**
 * The growth of a repo against its base: `worktree` is the index with the working tree, `commit` is HEAD (AC-2, AC-7).
 * `null` when there is nothing to compare; throws on an unreadable side.
 * @param {string} root @param {'worktree' | 'commit'} head
 * @returns {Result | null}
 */
export function factoryGrowth(root, head) {
  const { basis, fout } = vergelijkingsbasis(root);
  if (fout !== null) throw new Error(fout);
  if (basis === null) return null;
  const before = commitSide(root, basis, 'base');
  const after =
    head === 'commit'
      ? commitSide(root, 'HEAD', 'head')
      : sideOf('head', worktreeEntries(root), (file) => diskText(path.join(root, file)));
  const skills = skillChanges(before.skills, after.skills);
  return { growth: growthOf(before, after), ...agentChanges(before.agents, after.agents), skills };
}

/** Net growth in bytes or in files. @param {Growth} growth */
const grows = ({ bytes, files }) => bytes > 0 || files > 0;

/**
 * What asks for the line when the factory itself does not grow, or '' when nothing does.
 * @param {Result} result
 */
function askedFor({ raised, skills }) {
  const agent = raised.length > 0 ? ['an agent is raised'] : [];
  const skill = skills.some((row) => row.grows) ? ['a skill grows'] : [];
  return [...agent, ...skill].join(' and ');
}

/**
 * The lines about growth, raised agents and growing skills, without prefix; none when there is none of them.
 * @param {Result} result @param {boolean} notice outside a pull request or in an app
 * @param {boolean} [declared] the PR body already has the line
 */
export function growthLines(result, notice, declared = false) {
  const { growth, raised, skills } = result;
  const mark = notice ? 'notice: ' : '';
  const tail = declared ? DECLARED : ASK;
  const headline = `${mark}factory grows by ${String(growth.bytes)} bytes, ${String(growth.files)} files; ${tail}`;
  const largest = growth.largest.map(({ file, bytes }) => `${shown(file)} +${String(bytes)} bytes`);
  const asked = askedFor(result);
  const alone = asked === '' ? [] : [`${mark}${asked}; ${tail}`];
  const grown = skills.filter((row) => row.grows).map((row) => row.line);
  return [
    ...(grows(growth) ? [headline, ...largest] : alone),
    ...[...raised, ...grown].map((line) => `${mark}${line}`),
  ];
}

/**
 * All lines of the check, without prefix.
 * @param {Result | null} result @param {{ strict: boolean, app: boolean, declared: boolean }} context
 */
function report(result, { strict, app, declared }) {
  if (result === null) return ['nothing to compare: this is the first commit'];
  const { growth, unknown, skills } = result;
  const differs = `the factory differs by ${String(growth.bytes)} bytes, ${String(growth.files)} files`;
  const difference = askedFor(result) !== '' ? differs : `no growth: ${differs}`;
  return [
    ...(grows(growth) ? [] : [difference]),
    ...growthLines(result, app || !strict, declared),
    ...skills.filter((row) => !row.grows).map((row) => row.line),
    ...unknown.map((line) => (app ? `notice: ${line}` : line)),
    ...growth.uncounted.map((file) => `${shown(file)}: no longer counted but still there; not counted as shrinkage`),
  ];
}

/**
 * Growth that a pull request has to name and does not: red in the template, never in an app.
 * @param {Result} result @param {boolean} template @param {boolean} declared the PR body has the line
 */
export function growthRefused(result, template, declared) {
  return template && !declared && (grows(result.growth) || askedFor(result) !== '');
}

/** @param {string} root @param {NodeJS.ProcessEnv} env */
function check(root, env) {
  // Read first: a gates.json that cannot be parsed is red, whatever the repository is.
  const blocks = inTemplate(root);
  try {
    const strict = env['GITHUB_EVENT_NAME'] === 'pull_request';
    const result = factoryGrowth(root, 'worktree');
    const declared = declaresGrowth(env['PR_BODY'] ?? null);
    const lines = report(result, { strict, app: !blocks, declared }).map((line) => `${PREFIX}${line}`);
    process.stdout.write(`${lines.join('\n')}\n`);
    naarSamenvatting('pnpm check:budget (factory growth)', lines);
    if (!blocks || result === null) return;
    if (result.unknown.length > 0 || (strict && growthRefused(result, blocks, declared))) process.exitCode = 1;
  } catch (error) {
    fail(error);
    if (!blocks) process.exitCode = 0;
  }
}

/** @param {unknown} error */
function fail(error) {
  process.stderr.write(`${PREFIX}${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
}

/** @param {string[]} args @param {NodeJS.ProcessEnv} env */
function main(args, env) {
  if (args.includes('--help')) {
    process.stdout.write(HELP);
    return;
  }
  try {
    check(process.cwd(), env);
  } catch (error) {
    fail(error);
  }
}

if (process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  main(process.argv.slice(2), process.env);

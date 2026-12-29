// Review packet (spec agents-leveren, point 1d): `node scripts/kit/review-package.mjs [--basis <ref>] [--sinds <sha>] [--spec <pad>] [--route "<route>: <reason>"]`.
// Writes one Markdown file with the headings `# Reviewpakket <branch> @ <sha7>`, `Basis:` (or first `Fixdiff sinds:`),
// `## Spec`, `## Route` (spec minimum-route/AC-11: the chosen route and the minimum of the whole branch; a later package
// of the branch never goes down), `## Signals`, `## Log`, `## Stat` and `## Diff` to `.reviewpakket/` in the repo root (OV-4) and puts the relative path as
// the only line on stdout. The base is `git merge-base <--basis|origin/main> HEAD`; with `--sinds`, Log, Stat and Diff run
// from that commit (re-review); `## Signals` (scripts/kit/signals.mjs) holds counts of possible circumvention over the same range;
// its `guard files touched` line always runs from the merge base with origin/main (spec guard-shrink/AC-13).
// Generated files are only in Stat, with a line `Weggelaten …` (OV-5).
// Refs are validated before use (no leading `-`, no shell characters, `git rev-parse --verify`); git always runs via
// execFileSync without a shell. Tested in test/scripts/review-package.test.ts.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { dutchFlags } from '../../rails/hooks/lib/bilingual.mjs';
import { dutchGates } from '../../rails/hooks/lib/path-table.mjs';
import { branchFrom, headPackages, PACKAGE_DIR, packageSlug } from '../../rails/hooks/lib/signal-answers.mjs';
import { branchMinimum, HIDDEN, isLower, packagedRoute, parseRoute } from './route.mjs';
import { signals, signalsText } from './signals.mjs';

// Always generated (OV-5); added to it is the list `gegenereerd` from the repo's `.claude/gates.json`, when it exists.
const FIXED_GENERATED = ['db/schema.snapshot.sql', 'pnpm-lock.yaml', '.github/CODEOWNERS'];
const SPEC_PATH = /^docs\/(template\/)?specs\/(?!_)[^/\r\n]+\.md$/;
const VALID_REF = /^[A-Za-z0-9_][A-Za-z0-9._/~^@{}-]*$/;
const OPTIONS = ['--basis', '--sinds', '--spec', '--route'];
const WORKTREE_MESSAGE = 'the working tree has uncommitted changes; they are not in the package';

class Stop extends Error {}

/** @param {string} cwd @param {readonly string[]} args */
function git(cwd, args) {
  /** @type {import('node:child_process').ExecFileSyncOptionsWithStringEncoding} */
  const options = { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 256 * 1024 * 1024 };
  return execFileSync('git', args, options);
}

/** @param {string} cwd @param {readonly string[]} args */
function gitSucceeds(cwd, args) {
  try {
    git(cwd, args);
    return true;
  } catch {
    return false;
  }
}

/** @param {readonly string[]} raw @returns {Record<string, string>} */
function readOptions(raw) {
  // English flags (--base, --since) read as their Dutch names (spec english-conversion-expand, AC-19 and AC-35).
  const argv = dutchFlags('review-package.mjs', raw, ['reviewPacketFlags']);
  /** @type {Record<string, string>} */
  const options = {};
  for (let i = 0; i < argv.length; i += 2) {
    const name = argv[i] ?? '';
    if (!OPTIONS.includes(name)) throw new Stop(`onbekende optie ${name}`);
    options[name.slice(2)] = argv[i + 1] ?? '';
  }
  return options;
}

/** Full sha of a valid ref, otherwise a Stop. @param {string} cwd @param {string} ref */
function commitOf(cwd, ref) {
  if (!VALID_REF.test(ref)) throw new Stop(`invalid ref ${ref}`);
  try {
    return git(cwd, ['rev-parse', '--verify', '--quiet', '--end-of-options', `${ref}^{commit}`]).trim();
  } catch {
    throw new Stop(`invalid ref ${ref}`);
  }
}

/** The short branch name, `detached` when there is none; `pnpm pr:merge` uses it too (agent-samenvoegen/AC-16). @param {string} cwd */
export function branchOf(cwd) {
  return branchFrom((_command, args) => {
    try {
      return { code: 0, output: git(cwd, args) };
    } catch {
      return { code: 1, output: '' };
    }
  });
}

/** The fixed generated files plus those of the repo; throws on a path table that is no JSON. @param {string} root */
function generatedList(root) {
  const gates = path.join(root, '.claude/gates.json');
  if (!existsSync(gates)) return FIXED_GENERATED;
  /** @type {unknown} */
  const json = dutchGates(JSON.parse(readFileSync(gates, 'utf8')));
  const list = typeof json === 'object' && json !== null && 'gegenereerd' in json ? json.gegenereerd : [];
  const extra = Array.isArray(list) ? list.filter((x) => typeof x === 'string') : [];
  return [...new Set([...FIXED_GENERATED, ...extra])];
}

/** @param {string} root @param {Record<string, string>} options */
function range(root, options) {
  const head = commitOf(root, 'HEAD');
  const baseRef = options['basis'] ?? 'refs/remotes/origin/main';
  const baseCommit = commitOf(root, baseRef);
  const base = git(root, ['merge-base', baseCommit, head]).trim();
  const sinceRef = options['sinds'];
  if (sinceRef === undefined) return { head, base, from: base, since: null };
  const since = commitOf(root, sinceRef);
  if (!gitSucceeds(root, ['merge-base', '--is-ancestor', since, head])) {
    throw new Stop(`${sinceRef} is no ancestor of HEAD; give the last reviewed commit`);
  }
  return { head, base, from: since, since };
}

/** The merge base with origin/main, whatever `--basis` says; null when git gives none. @param {string} root @param {string} head */
function mainBase(root, head) {
  try {
    return git(root, ['merge-base', 'refs/remotes/origin/main', head]).trim();
  } catch {
    return null;
  }
}

/** The lines under `## Signals`. @param {string} root @param {{ head: string, from: string }} b */
function signalLines(root, b) {
  const range = { from: b.from, head: b.head, branch: branchOf(root), base: mainBase(root, b.head) };
  return signalsText(signals(root, range, process.env));
}

/** Longest run of backticks in the text plus one, at least three. @param {string} text */
function fence(text) {
  const longest = Math.max(0, ...[...text.matchAll(/`+/g)].map((m) => m[0].length));
  return '`'.repeat(Math.max(3, longest + 1));
}

/** @param {string} text @param {string} language */
function block(text, language) {
  const content = text.replace(/\n+$/, '');
  const h = fence(content);
  return [`${h}${language}`, content, h];
}

/** @param {readonly string[]} changed @param {string | undefined} spec */
function specLines(changed, spec) {
  if (spec !== undefined) return [spec];
  const specs = changed.filter((path) => SPEC_PATH.test(path));
  return specs.length > 0 ? specs : ['no spec in the diff'];
}

/** @param {string} root @param {string} range @param {readonly string[]} changed */
function diffLines(root, range, changed) {
  let list = FIXED_GENERATED;
  /** @type {string[]} */
  let message = [];
  try {
    list = generatedList(root);
  } catch {
    // The shorter list leaves less out, so no changed file gets hidden.
    message = [
      '',
      'The list of generated files in .claude/gates.json cannot be read: only the fixed list is left out.',
    ];
  }
  const gone = changed.filter((path) => list.includes(path)).sort();
  const exclusion = gone.map((path) => `:(exclude,literal)${path}`);
  const diff = git(root, ['diff', range, '--', '.', ...exclusion]);
  const lines = diff.trim() === '' ? [] : block(diff, 'diff');
  const omitted = gone.length > 0 ? ['', `Left out (generated, listed in Stat): ${gone.join(', ')}`] : [];
  return [...lines, ...omitted, ...message];
}

/** The chosen route of `--route`, null without the option; an invalid value stops. @param {string | undefined} value */
function chosenRoute(value) {
  if (value === undefined) return null;
  const route = parseRoute(value);
  if (route === null) throw new Stop(`invalid route ${value}; use "<lite|full|ultra>: <reason>"`);
  return route;
}

/** `--spec` is printed as it is, so it may not hide a line or be a heading. @param {string | undefined} value */
function guardSpec(value) {
  if (value !== undefined && (HIDDEN.test(value) || value.trimStart().startsWith('#')))
    throw new Stop('invalid spec: it is a heading or holds a control or invisible character');
}

/** Whether the path table or the floor list differs from HEAD; a git failure stops the script. @param {string} root */
function listsChanged(root) {
  const lists = ['.claude/gates.json', '.claude/gates.app.json', '.kit/floor.json'];
  return git(root, ['status', '--porcelain', '--untracked-files=all', '--', ...lists]) !== '';
}

/**
 * `## Route` of the package (minimum-route/AC-11).
 * @param {string} root @param {string} head @param {import('./route.mjs').ChosenRoute | null} picked
 */
function routeLines(root, head, picked) {
  const minimum = branchMinimum(root, head);
  const chosen = picked === null ? 'none (no --route given): blocking' : `${picked.route}: ${picked.reason}`;
  const below = picked !== null && isLower(picked.route, minimum.route);
  return [
    `Chosen: ${chosen}`,
    ...minimum.lines,
    ...(listsChanged(root)
      ? ['The path table or the floor list has uncommitted changes: the minimum is not that of the head']
      : []),
    ...(below ? ['The chosen route is below the minimum: blocking, unless the reviewer agrees with the way down'] : []),
  ];
}

/** The package names; `[]` without the folder, any other read error throws. @param {string} dir */
function earlierNames(dir) {
  try {
    return readdirSync(dir);
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return [];
    throw error;
  }
}

/**
 * The route goes up, never down (minimum-route/AC-11): stops when an earlier package of this branch names a higher route
 * than `--route`, or when there is no `--route`.
 * @param {string} root @param {import('./route.mjs').ChosenRoute | null} picked
 */
function guardRoute(root, picked) {
  const branch = branchOf(root);
  const dir = path.join(root, PACKAGE_DIR);
  for (const name of earlierNames(dir)) {
    const sha = /-([0-9a-f]{7})(?:-fix-[0-9a-f]{7})?\.md$/.exec(name)?.[1];
    if (sha === undefined || headPackages([name], branch, sha.padEnd(40, '0')).length === 0) continue;
    const text = readFileSync(path.join(dir, name), 'utf8');
    // Another branch can have the same slug: the heading names the branch.
    if (!text.startsWith(`# Review package ${branch} @ `)) continue;
    const earlier = packagedRoute(text).chosen;
    if (earlier !== null && (picked === null || isLower(picked.route, earlier)))
      throw new Stop(`${PACKAGE_DIR}/${name} has route ${earlier}: the route goes up, never down`);
  }
}

/**
 * @param {string} root
 * @param {{ head: string, base: string, from: string, since: string | null }} b
 * @param {Record<string, string>} options
 */
function packageName(root, b, options) {
  const range = `${b.from}..${b.head}`;
  const log = git(root, ['log', '--oneline', range]);
  if (log.trim() === '') throw new Stop(`no commits in ${b.from.slice(0, 7)}..HEAD`);
  const changed = git(root, ['diff', '--name-only', range]).split('\n').filter(Boolean);
  const heading = [`# Review package ${branchOf(root)} @ ${b.head.slice(0, 7)}`];
  if (b.since !== null) heading.push(`Fixdiff since: ${b.since.slice(0, 7)}`);
  heading.push(`Base: ${b.base.slice(0, 7)}`);
  return [
    ...heading,
    '',
    '## Spec',
    '',
    ...specLines(changed, options['spec']),
    '',
    '## Route',
    '',
    ...routeLines(root, b.head, chosenRoute(options['route'])),
    '',
    '## Signals',
    '',
    ...signalLines(root, b),
    '',
    '## Log',
    '',
    ...block(log, 'text'),
    '',
    '## Stat',
    '',
    ...block(git(root, ['diff', '--stat', range]), 'text'),
    '',
    '## Diff',
    '',
    ...diffLines(root, range, changed),
    '',
  ].join('\n');
}

/** The names in the package folder of `root`; `[]` on any read error (agent-samenvoegen/AC-16). @param {string} root @returns {string[]} */
export function packageNames(root) {
  try {
    return readdirSync(path.join(root, PACKAGE_DIR));
  } catch {
    return [];
  }
}

/** The branch part of a package name (`packageSlug` of rails/hooks/lib/signal-answers.mjs, agent-samenvoegen/AC-15). */
export const branchSlug = packageSlug;

/** @param {string} root @param {{ head: string, since: string | null }} b */
function fileName(root, b) {
  const branch = branchSlug(branchOf(root));
  const fix = b.since === null ? '' : `-fix-${b.since.slice(0, 7)}`;
  return `${PACKAGE_DIR}/${branch}-${b.head.slice(0, 7)}${fix}.md`;
}

/** @param {string} root */
function worktreeDirty(root) {
  const status = git(root, ['status', '--porcelain', '--untracked-files=all']).split('\n').filter(Boolean);
  return status.some((line) => !line.slice(3).startsWith(`${PACKAGE_DIR}/`));
}

/** Two branches can share a slug: never overwrite the package of another one. @param {string} root @param {string} rel */
function guardTarget(root, rel) {
  const target = path.join(root, rel);
  if (existsSync(target) && !readFileSync(target, 'utf8').startsWith(`# Review package ${branchOf(root)} @ `))
    throw new Stop(`${rel} is of another branch: move it first`);
}

/** @param {readonly string[]} argv @param {string} cwd */
export function makePackage(argv, cwd) {
  const options = readOptions(argv);
  const picked = chosenRoute(options['route']);
  guardSpec(options['spec']);
  const root = git(cwd, ['rev-parse', '--show-toplevel']).trim();
  guardRoute(root, picked);
  const b = range(root, options);
  const text = packageName(root, b, options);
  const dirty = worktreeDirty(root);
  const rel = fileName(root, b);
  guardTarget(root, rel);
  mkdirSync(path.join(root, PACKAGE_DIR), { recursive: true });
  // Also without a line in the repo's .gitignore the directory stays out of git status.
  writeFileSync(path.join(root, PACKAGE_DIR, '.gitignore'), '*\n');
  writeFileSync(path.join(root, rel), text);
  return { rel, dirty };
}

/** @param {readonly string[]} argv */
function main(argv) {
  try {
    const { rel, dirty } = makePackage(argv, process.cwd());
    if (dirty) process.stderr.write(`reviewpakket: ${WORKTREE_MESSAGE}\n`);
    process.stdout.write(`${rel}\n`);
  } catch (error) {
    process.stderr.write(`reviewpakket: ${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  }
}

if (process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  main(process.argv.slice(2));

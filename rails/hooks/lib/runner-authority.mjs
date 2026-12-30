// Only fixed runner commands with unchanged host code may run without a manual prompt (ADR 0044 point 5).
import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { checkAnchor } from './anchor-check.mjs';
import { gitText, safeRepositoryPath, trustedBase } from './authority-context.mjs';
import { dutchGates, maintenanceOf } from './path-table.mjs';

export const HOST_FILES = ['scripts', 'package.json', 'pnpm-workspace.yaml', '.npmrc', '.pnpmfile.cjs', 'mise.toml',
  'compose.yaml', 'compose.*.yaml', 'compose.override.yaml', 'db/test.env', 'db/docker',
  'vitest.config.ts', 'playwright.config.ts', 'vite.config.ts'];

// Every project path mise reads its configuration from, `.miserc.toml` and `conf.d` included (spec github-route).
const MISE_FILES = ['mise.toml', 'mise*.toml', '.mise*.toml', '.tool-versions', '.config/mise*.toml',
  ...['mise', '.mise', '.config/mise'].flatMap((dir) => [`${dir}/*.toml`, `${dir}/conf.d`])];

// `pnpm pr:merge` (ADR 0069 point 4), `pnpm pr:log` (ADR 0102) and `pnpm pr:snapshot` (ADR 0119) follow the script line in
// package.json and load their script in scripts/kit/ with imports from scripts/ and rails/: those files plus the host
// files must equal the anchor (`pnpm pr:create` and `pnpm pr:reply` too, ADR 0120). pnpm loads a pnpmfile and `.pnp.cjs` by itself.
export const MERGE_FILES = [...HOST_FILES, 'rails', '.pnpmfile.mjs', '.pnp.cjs', ...MISE_FILES];
const MERGE_BIN = ['gh', 'git', 'node', 'gh.exe', 'git.exe', 'node.exe'];

/** @param {string} command */
export function automaticRunner(command) {
  return /^pnpm (?:run )?(?:test:db|ui:check|gate:slow)$/.test(command.trim().replace(/ +/g, ' '));
}

/** @param {string} text */
function enabled(text) {
  try {
    /** @type {unknown} */
    const value = JSON.parse(text);
    return typeof value === 'object' && value !== null && 'autoRunner' in value && value.autoRunner === true;
  } catch {
    return false;
  }
}

/**
 * Inside a hook the anchor (ADR 0045), read with checks; otherwise origin/main. The role gate passes on the base it already
 * computed; without a base (null) the answer is no.
 * @param {string} root
 * @param {ReturnType<typeof trustedBase>} [base]
 */
export function trustedRunner(root, base = trustedBase(root, undefined)) {
  if (base === null || !enabled(base.read('.claude/gates.json') ?? '')) return false;
  return unchangedFrom(root, base.sha, HOST_FILES);
}

/**
 * The files are on disk exactly as in the merge-base with the anchor: nothing changed locally, nothing changed on the
 * branch, no ignored or unsafe path.
 * @param {string} root @param {string} anchor @param {readonly string[]} files
 */
export function unchangedFrom(root, anchor, files) {
  const base = gitText(root, ['merge-base', anchor, 'HEAD'])?.trim();
  if (base === undefined || !/^[0-9a-f]{40}$/.test(base)) return false;
  const local = gitText(root, ['status', '--porcelain', '--untracked-files=all', '--', ...files]);
  const changed = gitText(root, ['diff', '--name-only', base, 'HEAD', '--', ...files]);
  const ignored = gitText(root, ['ls-files', '--others', '--ignored', '--exclude-standard', '--', ...files]);
  const tracked = gitText(root, ['ls-files', '-z', '--', ...files]);
  return local === '' && changed === '' && ignored === '' && tracked !== null &&
    tracked.split('\0').filter(Boolean).every((file) => safeRepositoryPath(root, file));
}

/** The mode `niet-kritiek` (or `non-critical`, part F); both names of one key or invalid JSON: no. @param {string} text */
function mergeMode(text) {
  try {
    /** @type {unknown} */
    const value = dutchGates(JSON.parse(text));
    return typeof value === 'object' && value !== null && 'merge' in value && value.merge === 'niet-kritiek';
  } catch {
    return false;
  }
}

/**
 * Is origin the repository that the anchor names (`maintenance.repository`, only in the template)? An app has no such key;
 * there the remote decides. An unreadable file counts as no.
 * @param {import('./task-authority.mjs').Authority} authority
 */
export function isPinned(authority) {
  try {
    const gates = dutchGates(JSON.parse(authority.trusted('.claude/gates.json') ?? ''));
    const named = maintenanceOf(typeof gates === 'object' && gates !== null && 'onderhoud' in gates ? gates.onderhoud : undefined);
    return named === undefined || named.repository.toLowerCase() === authority.repository.toLowerCase();
  } catch {
    return false;
  }
}

/** Has the anchor the mode in which `pnpm pr:merge` runs without a prompt? @param {ReturnType<typeof trustedBase>} base */
export function mergeModeOn(base) {
  return base !== null && mergeMode(base.read('.claude/gates.json') ?? '');
}

/**
 * The anchor check of the kit scripts (spec github-route): no gh, git or node in `node_modules/.bin` and `MERGE_FILES`
 * equal to the anchor in the session root or one of its worktrees. Without a base (null) the answer is no.
 * @param {string} root
 * @param {{ sha: string } | null} base
 * @param {string} [sessionRoot]
 * @returns {import('./anchor-check.mjs').Verdict}
 */
export function kitCheck(root, base, sessionRoot = root) {
  if (base === null || ownBinary(root)) return { trusted: false };
  return checkAnchor({ root, sessionRoot, anchor: base.sha, files: MERGE_FILES, parentFiles: MISE_FILES });
}

/**
 * A kit script under the anchor check without a prompt (ADR 0069 point 4, without the mode; `pnpm pr:log`, ADR 0102,
 * `pnpm pr:snapshot`, ADR 0119, and `pnpm pr:create`, ADR 0120).
 * @param {string} root
 * @param {ReturnType<typeof trustedBase>} [base]
 * @param {string} [sessionRoot]
 */
export function trustedKitScript(root, base = trustedBase(root, undefined), sessionRoot = root) {
  return kitCheck(root, base, sessionRoot).trusted;
}

/**
 * `pnpm run` puts `node_modules/.bin` at the front of PATH; no gh, git or node belongs there (ADR 0069 point 4). Nor a name
 * with a `:`: every kit script has one, and `pnpm <name>` runs that file in a worktree whose package.json lacks the script.
 * @param {string} root
 */
function ownBinary(root) {
  const bin = path.join(root, 'node_modules', '.bin');
  return existsSync(bin) && readdirSync(bin).some((name) => MERGE_BIN.includes(name) || name.includes(':'));
}

/**
 * Lesson #888: does the anchor check refuse only because the anchor lags behind? True when: no own gh, git or node in
 * `node_modules/.bin`, for `merge` the mode `niet-kritiek` in the anchor, the anchor check fails against the anchor but
 * passes against origin/main, and origin/main is another commit than the anchor. Only for the notice; it never releases
 * anything.
 * @param {string} root
 * @param {{ sha: string, read?: (rel: string) => string | null } | null} base
 * @param {'merge' | 'kit'} [mode]
 */
export function anchorStale(root, base, mode = 'kit') {
  if (base === null || ownBinary(root)) return false;
  if (mode === 'merge' && !mergeMode(base.read?.('.claude/gates.json') ?? '')) return false;
  const origin = gitText(root, ['rev-parse', '--verify', '--quiet', 'refs/remotes/origin/main^{commit}'])?.trim();
  if (origin === undefined || !/^[0-9a-f]{40}$/.test(origin) || origin === base.sha) return false;
  return !kitCheck(root, base).trusted && kitCheck(root, { sha: origin }).trusted;
}

/**
 * `pnpm pr:merge` (ADR 0069 point 4) and `pnpm pr:reply` (ADR 0120) without a prompt: mode `niet-kritiek` in the anchor
 * and the check of `trustedKitScript`. Without a base (null) the answer is no.
 * @param {string} root
 * @param {ReturnType<typeof trustedBase>} [base]
 */
export function trustedMerge(root, base = trustedBase(root, undefined)) {
  return mergeModeOn(base) && trustedKitScript(root, base);
}

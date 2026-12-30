// The sections of scripts/kit/facts.mjs, without a CLI. `specs`, `adr` and `phase` are pure functions over a reader
// (meting-stuurt/AC-5): facts.mjs reads the worktree, `pnpm reading-path` also the base from git. The sections from
// code (gates, migrations, routes, permissions, error-codes, integrations, components, tokens) always read the worktree;
// TypeScript and the catalogue load only at their own section (test/scripts/facts-lazy.test.ts).
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { adrStatus, coverageOfSpec } from '../../rails/hooks/lib/ac-coverage.mjs';
import { worktreeTree } from './ac-coverage.mjs';
import { EVIDENCE, gates, requiredChecks, requiredLine } from './gates.mjs';
import {
  adrOverview,
  componentsText,
  phaseOverview,
  integrationsOverview,
  perMap,
  specsOverview,
} from './facts-text.mjs';
import { jsonForm, readTokens, tokensText } from '../tokens.mjs';

/** @typedef {import('../../rails/hooks/lib/ac-coverage.mjs').Tree} Tree */
/** @typedef {import('../../rails/hooks/lib/ac-coverage.mjs').Coverage} Coverage */
/**
 * `tree` (optional, lazy): the test files, specs and ADRs for the AC coverage; only the section `specs` asks for it.
 * @typedef {{ read: (path: string) => string | null, list: (map: string) => readonly string[], tree?: () => Tree }} Reader
 */
/** @typedef {{ json: unknown, heading?: string, content: unknown }} Result */

const CATALOG = '/design-system';
const THEME = 'src/web/styles/theme.css';

/** The sections that come from files and so differ per reader. */
export const READER_SECTIONS = /** @type {const} */ (['specs', 'adr', 'phase']);

/** @param {string} path */
function readOrNull(path) {
  return existsSync(path) ? readFileSync(path, 'utf8') : null;
}

/** The worktree as a reader. @type {Reader} */
export const worktree = {
  read: readOrNull,
  list: (map) => (existsSync(map) ? readdirSync(map) : []),
  tree: () => worktreeTree('.'),
};

/** ADR or spec files of a directory, sorted. @param {Reader} reader @param {string} dir */
export function markdownFiles(reader, dir) {
  return reader
    .list(dir)
    .filter(
      (name) => /^\d{4}-.+\.md$/.test(name) || (dir.endsWith('specs') && name.endsWith('.md') && !name.startsWith('_')),
    )
    .sort();
}

/** The directories of the app and of the template (ADR 0089 point 1), app first. */
export const ADR_DIRS = /** @type {const} */ (['docs/adr', 'docs/template/adr']);
export const SPEC_DIRS = /** @type {const} */ (['docs/specs', 'docs/template/specs']);

/** @typedef {Readonly<Record<string, readonly string[]>>} Reserved numbers per ADR directory (`docs/adr/`, `docs/template/adr/`) */

/** @typedef {(root: string, args: string[]) => string | null} GitText */

const UNREADABLE = 'ADR history not readable; fetch the Git history';

/** Output of git, or an error when git gives none. @param {GitText} gitText @param {string} root @param {string[]} args */
function gitOrError(gitText, root, args) {
  const text = gitText(root, args);
  if (text === null) throw new Error(UNREADABLE);
  return text;
}

/** ADR paths from the history of HEAD and, when it exists, `origin/main`. @param {GitText} gitText @param {string} root */
function adrPathsFromHistory(gitText, root) {
  const refs = gitOrError(gitText, root, ['for-each-ref', '--format=%(refname)', 'refs/remotes/origin/main']);
  const main = refs.split('\n').includes('refs/remotes/origin/main') ? ['refs/remotes/origin/main'] : [];
  const args = ['log', 'HEAD', ...main, '--full-history', '--no-renames', '--format=', '--name-only', '-z'];
  const history = gitOrError(gitText, root, [...args, '--', ...ADR_DIRS]);
  return history.split('\0').map((file) => file.replace(/^\n+/, ''));
}

/**
 * ADR paths on the tip of every `refs/remotes/origin/*`: an open PR branch already reserves its number. Only what
 * `git fetch origin` fetched last; no network.
 * @param {GitText} gitText @param {string} root
 */
function adrPathsOnRemoteBranches(gitText, root) {
  const refs = gitOrError(gitText, root, ['for-each-ref', '--format=%(refname)', 'refs/remotes/origin/']);
  return refs
    .split('\n')
    .filter((ref) => ref !== '')
    .flatMap((ref) =>
      gitOrError(gitText, root, ['ls-tree', '-r', '--name-only', '-z', ref, '--', ...ADR_DIRS]).split('\0'),
    );
}

/** The names in a directory, or nothing when the directory is missing or unreadable. @param {string} dir */
function namesIn(dir) {
  try {
    return readdirSync(dir);
  } catch {
    return [];
  }
}

/**
 * ADR paths in the ADR directories of every worktree from `git worktree list`, uncommitted files too; a worktree whose
 * directory no longer exists yields nothing.
 * @param {GitText} gitText @param {string} root
 */
function adrPathsInWorktrees(gitText, root) {
  const list = gitOrError(gitText, root, ['worktree', 'list', '--porcelain', '-z']);
  const worktrees = list
    .split('\0')
    .filter((line) => line.startsWith('worktree '))
    .map((line) => line.slice('worktree '.length));
  const dirs = [...ADR_DIRS, 'docs/adr/archief'];
  return worktrees.flatMap((dir) => dirs.flatMap((map) => namesIn(`${dir}/${map}`).map((name) => `${map}/${name}`)));
}

// Only for the ADR section: numbers already in use elsewhere stay reserved, without fictitious list rows. Per directory
// (ADR 0089 point 6): a path counts in the directory it was in. Sources: the history of HEAD and `origin/main`, the tip
// of every remote branch and the ADR directories of every worktree (with the archive and uncommitted files).
/** @returns {Promise<Reserved>} */
export async function reservedAdrNumbers() {
  const [{ gitText }, { adrMap, adrNumber }] = await Promise.all([
    import('../../rails/hooks/lib/authority-context.mjs'),
    import('./adr-numbers.mjs'),
  ]);
  const root = process.cwd();
  const paths = [
    ...adrPathsFromHistory(gitText, root),
    ...adrPathsOnRemoteBranches(gitText, root),
    ...adrPathsInWorktrees(gitText, root),
  ];
  /** @type {Record<string, string[]>} */
  const out = {};
  for (const file of paths) {
    const [map, number] = [adrMap(file), adrNumber(file)];
    if (map === undefined || number === undefined) continue;
    const list = (out[map] ??= []);
    if (!list.includes(number)) list.push(number);
  }
  return out;
}

/** The ADRs of one directory. @param {Reader} reader @param {string} [map] */
export function adrs(reader, map = 'docs/adr') {
  return markdownFiles(reader, map).map((file) => {
    const text = reader.read(`${map}/${file}`) ?? '';
    const status = adrStatus(text) ?? 'unknown';
    return { number: file.slice(0, 4), title: /^# \d{4} — (.+)$/m.exec(text)?.[1] ?? file, status };
  });
}

const EMPTY_TREE = { files: [], read: () => null };

/**
 * The status column (gebouwd-zonder-nummer/AC-25): `built`, `partly <n>/<m>` or the owner status.
 * @param {Coverage} coverage @param {string} raw the status as it stands in the spec
 */
function statusColumn({ stand, owner, built, living }, raw) {
  if (stand === 'built') return 'built';
  if (stand === 'partly') return `partly ${String(built.length)}/${String(living.length)}`;
  return owner ?? raw;
}

/**
 * The specs of one directory with their derived state (ADR 0104): `{ spec, status, stand, built, living }`, `built`
 * and `living` as counts. The tree comes from `reader.tree` (lazy); a reader without a tree gives every spec an empty
 * `built`.
 * @param {Reader} reader @param {string} [map]
 */
export function specs(reader, map = 'docs/specs') {
  const names = markdownFiles(reader, map);
  const tree = names.length === 0 ? EMPTY_TREE : (reader.tree?.() ?? EMPTY_TREE);
  return names.map((file) => {
    const path = `${map}/${file}`;
    const text = reader.read(path) ?? '';
    const raw = /^status:\s*(\S+)/m.exec(text)?.[1] ?? 'unknown';
    const coverage = coverageOfSpec({ file: path, text }, tree);
    return {
      spec: file,
      status: statusColumn(coverage, raw),
      stand: coverage.stand,
      built: coverage.built.length,
      living: coverage.living.length,
    };
  });
}

/** A reader that asks for its tree once, also across several spec directories. @param {Reader} reader @returns {Reader} */
function oneTree(reader) {
  const { tree } = reader;
  if (tree === undefined) return reader;
  /** @type {Tree | undefined} */
  let cache;
  return { ...reader, tree: () => (cache ??= tree()) };
}

/**
 * The ADR section: per directory a list and a count line, and one line `next` with the free number per directory.
 * @param {Reader} reader @param {{ all: boolean, reserved: Reserved, next?: string | undefined }} options
 */
function adrSection(reader, { all, reserved, next }) {
  const parts = ADR_DIRS.map((dir) => {
    const map = `${dir}/`;
    const { next: free, ...overview } = adrOverview(adrs(reader, dir), all, reserved[map] ?? []);
    return { map, overview, free };
  });
  return {
    ...perMap(parts),
    next: next ?? parts.map(({ map, free }) => `${free} (${map})`).join(' · '),
  };
}

/**
 * `specs`, `adr` and `phase` over a reader; `specs` and `adr` show a list per directory, app first
 * (templateregime/AC-11). `next` (the free ADR number per directory) comes from the caller: from the Git history of
 * the worktree, the tips of `refs/remotes/origin/*` and the other worktrees (`reservedAdrNumbers`), also when the
 * reader is the base.
 * @param {Reader} reader @param {{ all: boolean, reserved?: Reserved, next?: string }} options
 * @returns {Record<(typeof READER_SECTIONS)[number], () => unknown>}
 */
export function readerSections(reader, { all, reserved = {}, next }) {
  // The AC coverage only in the section `specs` (ADR 0104).
  return {
    specs: () => {
      const withTree = oneTree(reader);
      return perMap(
        SPEC_DIRS.map((dir) => ({ map: `${dir}/`, overview: specsOverview(specs(withTree, dir), all, `${dir}/`) })),
      );
    },
    adr: () => adrSection(reader, { all, reserved, next }),
    phase: () => phaseOverview(reader.read('docs/dod.md')),
  };
}

function migrations() {
  const versions = readdirSync('db/migrations')
    .map((name) => /^(\d{14})_.+\.sql$/.exec(name)?.[1])
    .filter((version) => version !== undefined)
    .sort();
  const last = versions.at(-1) ?? null;
  return {
    last,
    next: `timestamp > ${last ?? '0'} (dbmate new <name>; in the kit its last two digits become 60 to 99)`,
  };
}

// Routes, permissions and error codes straight from the source (Node runs TypeScript without a build); no copy in
// prose.
async function routes() {
  const { contracts } = await import('../../src/shared/contracts/index.ts');
  const { accountContracts } = await import('../../src/shared/account.ts');
  const { permissions } = await import('../../src/shared/permissions.ts');
  const { createAccountApi } = await import('../../src/core/api/account/index.ts');
  const api = createAccountApi({ permissions, contracts: accountContracts });
  const moved = { account: accountContracts, handled: new Set(api.map((route) => route.contract)) };
  return contracts.map((contract) => ({
    route: `${contract.method} /api${contract.path}`,
    permission: contract.permission,
    source: sourceOf(contract, moved),
  }));
}

/**
 * Where the contract and its handler are: the account module of core (ADR 0124) or the app.
 * `handled`: the contracts that have their route in core.
 * @param {object} contract
 * @param {{
 *   account: import('../../src/core/shared/account/contracts.ts').AccountContracts,
 *   handled: ReadonlySet<object>,
 * }} module
 */
export function sourceOf(contract, { account, handled }) {
  if (!account.all.some((moved) => moved === contract)) return 'src/shared/contracts/ (handler: src/api/routes/)';
  const inCore = handled.has(contract);
  return `src/core/shared/account/ (handler: ${inCore ? 'src/core/api/account/' : 'src/api/routes/'})`;
}

async function permissions() {
  const { permissions } = await import('../../src/shared/permissions.ts');
  return permissions.names.map((permission) => ({
    permission,
    roles:
      permissions.roles.names
        .filter((role) => permissions.can({ role, sessionStrength: 'mfa' }, permission))
        .join(', ') || '(none)',
  }));
}

async function errorCodes() {
  const { errors } = await import('../../src/shared/errors.ts');
  return { codes: errors.codes.join(', '), texts: 'src/web/copy/errors.ts', fresh: 'src/shared/errors.ts' };
}

/**
 * JSON and text are equal, except where a section has its own text form (components).
 * @param {() => unknown} load
 * @returns {() => Promise<Result>}
 */
export function plain(load) {
  return async () => {
    const data = await load();
    return { json: data, content: data };
  };
}

/** The sections from code; they always read the worktree. @type {Record<string, () => Promise<Result> | Result>} */
export const codeSections = {
  // First the gates, then one row per required check (spec vereiste-checks); a required check has its own text form.
  gates: () => {
    const rows = gates.map(({ script, guarded, fast }) => ({
      script: `pnpm ${script}`,
      kind: fast ? 'fast' : 'slow',
      guarded,
    }));
    const required = requiredChecks.map(({ check, local, onlyCi }) => ({
      kind: 'required',
      check,
      local,
      onlyCi,
      evidence: EVIDENCE,
    }));
    return { json: [...rows, ...required], content: [...rows, ...requiredChecks.map(requiredLine)] };
  },
  migrations: plain(migrations),
  routes: plain(routes),
  permissions: plain(permissions),
  'error-codes': plain(errorCodes),
  // Registry of the app and the trait catalogue from core (spec koppeling-agentlaag); both free of side effects.
  integrations: async () => {
    const { integrations } = await import('../../src/api/integrations/index.ts');
    const { integrationTraitCatalog } = await import('../../src/core/api/integrations/index.ts');
    return integrationsOverview(integrations.defs, integrationTraitCatalog());
  },
  components: async () => {
    const { components } = await import('./catalog.mjs');
    const list = components();
    return {
      json: { catalogue: CATALOG, list },
      heading:
        `catalog ${CATALOG}; public = exported from src/web/ui, internal = only inside the kit; ` +
        'search on purpose: node scripts/kit/code-map.mjs --components <words>',
      content: componentsText(list),
    };
  },
  tokens: () => {
    const groups = readTokens();
    return {
      json: jsonForm(groups),
      heading: `class · default (light) · dark · app (${THEME}) · source; unknown = not in semantic.css`,
      content: tokensText(groups),
    };
  },
};

export { ORDER } from './facts-text.mjs';

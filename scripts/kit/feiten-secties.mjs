// The sections of scripts/kit/feiten.mjs, without a CLI. `specs`, `adr` and `fase` are pure functions over a reader
// (meting-stuurt/AC-5): feiten.mjs reads the worktree, `pnpm leespad` also the base via `git show`. The sections from
// code (gates, migraties, routes, permissies, foutcodes, koppelingen, componenten, tokens) always read the worktree;
// TypeScript and the catalogue load only at their own section (test/scripts/feiten-lazy.test.ts).
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { adrStatus, dekkingVanSpec } from '../../rails/hooks/lib/ac-dekking.mjs';
import { boomWerkmap } from './ac-dekking.mjs';
import { VERWIJZING } from './check-roadmap.mjs';
import { BEWIJS, gates, vereisteChecks, vereisteRegel } from './gates.mjs';
import {
  adrOverzicht,
  componentenTekst,
  faseOverzicht,
  koppelingenOverzicht,
  perMap,
  specsOverzicht,
} from './feiten-tekst.mjs';
import { leesTokens, tokensTekst } from '../tokens.mjs';

/** @typedef {import('../../rails/hooks/lib/ac-dekking.mjs').Boom} Boom */
/** @typedef {import('../../rails/hooks/lib/ac-dekking.mjs').Dekking} Dekking */
/**
 * `boom` (optional, lazy): the test files, specs and ADRs for the AC coverage; only the section `specs` asks for it.
 * @typedef {{ lees: (pad: string) => string | null, lijst: (map: string) => readonly string[], boom?: () => Boom }} Lezer
 */
/** @typedef {{ json: unknown, kop?: string, inhoud: unknown }} Result */

const CATALOGUS = '/design-system';
const THEME = 'src/web/styles/theme.css';

/** The sections that come from files and so differ per reader. */
export const LEZER_SECTIES = /** @type {const} */ (['specs', 'adr', 'fase']);

/** @param {string} pad */
function readOrNull(pad) {
  return existsSync(pad) ? readFileSync(pad, 'utf8') : null;
}

/** The worktree as a reader. @type {Lezer} */
export const werkmap = {
  lees: readOrNull,
  lijst: (map) => (existsSync(map) ? readdirSync(map) : []),
  boom: () => boomWerkmap('.'),
};

/** ADR or spec files of a directory, sorted. @param {Lezer} lezer @param {string} dir */
export function markdownFiles(lezer, dir) {
  return lezer
    .lijst(dir)
    .filter(
      (name) => /^\d{4}-.+\.md$/.test(name) || (dir.endsWith('specs') && name.endsWith('.md') && !name.startsWith('_')),
    )
    .sort();
}

/** The directories of the app and of the template (ADR 0089 point 1), app first. */
export const ADR_MAPPEN = /** @type {const} */ (['docs/adr', 'docs/template/adr']);
export const SPEC_MAPPEN = /** @type {const} */ (['docs/specs', 'docs/template/specs']);

/** @typedef {Readonly<Record<string, readonly string[]>>} Gereserveerd numbers per ADR directory (`docs/adr/`, `docs/template/adr/`) */

/** @typedef {(root: string, args: string[]) => string | null} GitText */

const ONLEESBAAR = 'ADR history not readable; fetch the Git history';

/** Output of git, or an error when git gives none. @param {GitText} gitText @param {string} root @param {string[]} args */
function gitOfFout(gitText, root, args) {
  const text = gitText(root, args);
  if (text === null) throw new Error(ONLEESBAAR);
  return text;
}

/** ADR paths from the history of HEAD and, when it exists, `origin/main`. @param {GitText} gitText @param {string} root */
function adrPadenUitGeschiedenis(gitText, root) {
  const refs = gitOfFout(gitText, root, ['for-each-ref', '--format=%(refname)', 'refs/remotes/origin/main']);
  const main = refs.split('\n').includes('refs/remotes/origin/main') ? ['refs/remotes/origin/main'] : [];
  const args = ['log', 'HEAD', ...main, '--full-history', '--no-renames', '--format=', '--name-only', '-z'];
  const history = gitOfFout(gitText, root, [...args, '--', ...ADR_MAPPEN]);
  return history.split('\0').map((file) => file.replace(/^\n+/, ''));
}

/**
 * ADR paths on the tip of every `refs/remotes/origin/*`: an open PR branch already reserves its number. Only what
 * `git fetch origin` fetched last; no network.
 * @param {GitText} gitText @param {string} root
 */
function adrPadenOpRemoteBranches(gitText, root) {
  const refs = gitOfFout(gitText, root, ['for-each-ref', '--format=%(refname)', 'refs/remotes/origin/']);
  return refs
    .split('\n')
    .filter((ref) => ref !== '')
    .flatMap((ref) =>
      gitOfFout(gitText, root, ['ls-tree', '-r', '--name-only', '-z', ref, '--', ...ADR_MAPPEN]).split('\0'),
    );
}

/** The names in a directory, or nothing when the directory is missing or unreadable. @param {string} dir */
function namenIn(dir) {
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
function adrPadenInWerkmappen(gitText, root) {
  const lijst = gitOfFout(gitText, root, ['worktree', 'list', '--porcelain', '-z']);
  const werkmappen = lijst
    .split('\0')
    .filter((regel) => regel.startsWith('worktree '))
    .map((regel) => regel.slice('worktree '.length));
  const mappen = [...ADR_MAPPEN, 'docs/adr/archief'];
  return werkmappen.flatMap((dir) => mappen.flatMap((map) => namenIn(`${dir}/${map}`).map((naam) => `${map}/${naam}`)));
}

// Only for the ADR section: numbers already in use elsewhere stay reserved, without fictitious list rows. Per directory
// (ADR 0089 point 6): a path counts in the directory it was in. Sources: the history of HEAD and `origin/main`, the tip
// of every remote branch and the ADR directories of every worktree (with the archive and uncommitted files).
/** @returns {Promise<Gereserveerd>} */
export async function gereserveerdeAdrNummers() {
  const [{ gitText }, { adrMap, adrNumber }] = await Promise.all([
    import('../../rails/hooks/lib/authority-context.mjs'),
    import('./adr-numbers.mjs'),
  ]);
  const root = process.cwd();
  const paths = [
    ...adrPadenUitGeschiedenis(gitText, root),
    ...adrPadenOpRemoteBranches(gitText, root),
    ...adrPadenInWerkmappen(gitText, root),
  ];
  /** @type {Record<string, string[]>} */
  const uit = {};
  for (const file of paths) {
    const [map, nummer] = [adrMap(file), adrNumber(file)];
    if (map === undefined || nummer === undefined) continue;
    const lijst = (uit[map] ??= []);
    if (!lijst.includes(nummer)) lijst.push(nummer);
  }
  return uit;
}

/** The ADRs of one directory. @param {Lezer} lezer @param {string} [map] */
export function adrs(lezer, map = 'docs/adr') {
  return markdownFiles(lezer, map).map((file) => {
    const text = lezer.lees(`${map}/${file}`) ?? '';
    // The canonical Dutch status, also for an English status line (spec english-conversion-expand/AC-8, D2).
    const status = adrStatus(text) ?? 'onbekend';
    return { nummer: file.slice(0, 4), titel: /^# \d{4} — (.+)$/m.exec(text)?.[1] ?? file, status };
  });
}

const LEGE_BOOM = { bestanden: [], lees: () => null };

/**
 * The status column (gebouwd-zonder-nummer/AC-25): `gebouwd`, `deels <n>/<m>` or the owner status.
 * @param {Dekking} dekking @param {string} ruw the status as it stands in the spec
 */
function statusKolom({ stand, eigenaar, gebouwd, levend }, ruw) {
  if (stand === 'gebouwd') return 'gebouwd';
  if (stand === 'deels') return `deels ${String(gebouwd.length)}/${String(levend.length)}`;
  return eigenaar ?? ruw;
}

/**
 * The specs of one directory with their derived state (ADR 0104): `{ spec, status, stand, gebouwd, levend }`, `gebouwd`
 * and `levend` as counts; when the spec names a roadmap id, also `roadmap` (the first hit of `VERWIJZING` from
 * check-roadmap.mjs, roadmap/AC-18). The tree comes from `lezer.boom` (lazy); a reader without a tree gives every
 * spec an empty `gebouwd`.
 * @param {Lezer} lezer @param {string} [map]
 */
export function specs(lezer, map = 'docs/specs') {
  const namen = markdownFiles(lezer, map);
  const boom = namen.length === 0 ? LEGE_BOOM : (lezer.boom?.() ?? LEGE_BOOM);
  return namen.map((file) => {
    const pad = `${map}/${file}`;
    const text = lezer.lees(pad) ?? '';
    const ruw = /^status:\s*(\S+)/m.exec(text)?.[1] ?? 'onbekend';
    const dekking = dekkingVanSpec({ file: pad, text }, boom);
    const roadmap = VERWIJZING.exec(text)?.[0];
    return {
      spec: file,
      status: statusKolom(dekking, ruw),
      stand: dekking.stand,
      gebouwd: dekking.gebouwd.length,
      levend: dekking.levend.length,
      ...(roadmap === undefined ? {} : { roadmap }),
    };
  });
}

/** A reader that asks for its tree once, also across several spec directories. @param {Lezer} lezer @returns {Lezer} */
function eenBoom(lezer) {
  const { boom } = lezer;
  if (boom === undefined) return lezer;
  /** @type {Boom | undefined} */
  let cache;
  return { ...lezer, boom: () => (cache ??= boom()) };
}

/**
 * The ADR section: per directory a list and a count line, and one line `volgende` with the free number per directory.
 * @param {Lezer} lezer @param {{ alle: boolean, gereserveerd: Gereserveerd, volgende?: string | undefined }} opties
 */
function adrSectie(lezer, { alle, gereserveerd, volgende }) {
  const delen = ADR_MAPPEN.map((dir) => {
    const map = `${dir}/`;
    const { volgende: vrij, ...overzicht } = adrOverzicht(adrs(lezer, dir), alle, gereserveerd[map] ?? []);
    return { map, overzicht, vrij };
  });
  return {
    ...perMap(delen),
    volgende: volgende ?? delen.map(({ map, vrij }) => `${vrij} (${map})`).join(' · '),
  };
}

/**
 * `specs`, `adr` and `fase` over a reader; `specs` and `adr` show a list per directory, app first
 * (templateregime/AC-11). `volgende` (the free ADR number per directory) comes from the caller: from the Git history of
 * the worktree, the tips of `refs/remotes/origin/*` and the other worktrees (`gereserveerdeAdrNummers`), also when the
 * reader is the base.
 * @param {Lezer} lezer @param {{ alle: boolean, gereserveerd?: Gereserveerd, volgende?: string }} opties
 * @returns {Record<(typeof LEZER_SECTIES)[number], () => unknown>}
 */
export function lezerSecties(lezer, { alle, gereserveerd = {}, volgende }) {
  // The AC coverage only in the section `specs` (ADR 0104): `fase` reads the specs without a tree.
  const zonderBoom = { lees: lezer.lees, lijst: lezer.lijst };
  const alleSpecs = () => SPEC_MAPPEN.flatMap((dir) => specs(zonderBoom, dir));
  return {
    specs: () => {
      const metBoom = eenBoom(lezer);
      return perMap(
        SPEC_MAPPEN.map((dir) => ({ map: `${dir}/`, overzicht: specsOverzicht(specs(metBoom, dir), alle, `${dir}/`) })),
      );
    },
    adr: () => adrSectie(lezer, { alle, gereserveerd, volgende }),
    fase: () =>
      faseOverzicht({
        roadmap: lezer.lees('docs/roadmap.md'),
        dod: lezer.lees('docs/dod.md'),
        specs: alleSpecs(),
        alle,
      }),
  };
}

function migrations() {
  const versions = readdirSync('db/migrations')
    .map((name) => /^(\d{14})_.+\.sql$/.exec(name)?.[1])
    .filter((version) => version !== undefined)
    .sort();
  const last = versions.at(-1) ?? null;
  return {
    laatste: last,
    volgende: `tijdstempel > ${last ?? '0'} (dbmate new <name>; in the kit its last two digits become 60 to 99)`,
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
    permissie: contract.permission,
    bron: bronVan(contract, moved),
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
export function bronVan(contract, { account, handled }) {
  if (!account.all.some((moved) => moved === contract)) return 'src/shared/contracts/ (handler: src/api/routes/)';
  const inCore = handled.has(contract);
  return `src/core/shared/account/ (handler: ${inCore ? 'src/core/api/account/' : 'src/api/routes/'})`;
}

async function permissies() {
  const { permissions } = await import('../../src/shared/permissions.ts');
  return permissions.names.map((permission) => ({
    permissie: permission,
    rollen:
      permissions.roles.names
        .filter((role) => permissions.can({ role, sessionStrength: 'mfa' }, permission))
        .join(', ') || '(none)',
  }));
}

async function foutcodes() {
  const { errors } = await import('../../src/shared/errors.ts');
  return { codes: errors.codes.join(', '), teksten: 'src/web/copy/errors.ts', nieuw: 'src/shared/errors.ts' };
}

/**
 * JSON and text are equal, except where a section has its own text form (componenten).
 * @param {() => unknown} load
 * @returns {() => Promise<Result>}
 */
export function plain(load) {
  return async () => {
    const data = await load();
    return { json: data, inhoud: data };
  };
}

/** The sections from code; they always read the worktree. @type {Record<string, () => Promise<Result> | Result>} */
export const codeSecties = {
  // First the gates, then one row per required check (spec vereiste-checks); a required check has its own text form.
  gates: () => {
    const rijen = gates.map(({ script, bewaakt, snel }) => ({
      script: `pnpm ${script}`,
      soort: snel ? 'snel' : 'traag',
      bewaakt,
    }));
    const vereist = vereisteChecks.map(({ check, lokaal, alleenCi }) => ({
      soort: 'vereist',
      check,
      lokaal,
      alleenCi,
      bewijs: BEWIJS,
    }));
    return { json: [...rijen, ...vereist], inhoud: [...rijen, ...vereisteChecks.map(vereisteRegel)] };
  },
  migraties: plain(migrations),
  routes: plain(routes),
  permissies: plain(permissies),
  foutcodes: plain(foutcodes),
  // Registry of the app and the trait catalogue from core (spec koppeling-agentlaag); both free of side effects.
  koppelingen: async () => {
    const { integrations } = await import('../../src/api/integrations/index.ts');
    const { integrationTraitCatalog } = await import('../../src/core/api/integrations/index.ts');
    return koppelingenOverzicht(integrations.defs, integrationTraitCatalog());
  },
  componenten: async () => {
    const { componenten } = await import('./catalogus.mjs');
    const lijst = componenten();
    return {
      json: { catalogus: CATALOGUS, lijst },
      kop: `catalogus ${CATALOGUS}; publiek = exported from src/web/ui, intern = only inside the kit`,
      inhoud: componentenTekst(lijst),
    };
  },
  tokens: () => {
    const groepen = leesTokens();
    return {
      json: groepen,
      kop: `klasse · standaard (licht) · donker · app (${THEME}) · bron; onbekend = not in semantic.css`,
      inhoud: tokensTekst(groepen),
    };
  },
};

/** The order of the sections without a section name (everything), as feiten.mjs always showed them. */
export const VOLGORDE = [
  'gates',
  'adr',
  'specs',
  'migraties',
  'routes',
  'permissies',
  'foutcodes',
  'koppelingen',
  'componenten',
  'tokens',
  'fase',
  'recepten',
];

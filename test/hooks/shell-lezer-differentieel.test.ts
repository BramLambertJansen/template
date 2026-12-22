import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, describe, expect, test } from 'vitest';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';
import { decide, loadConfig } from '../../rails/hooks/lib/rolhek.mjs';
import { heredocsBeide, parseCommands } from '../../rails/hooks/lib/shell.mjs';
import { vergelijkingsbasis } from '../../scripts/kit/basis.mjs';
import {
  baseFile,
  gitIn,
  HINT,
  literalRows,
  loadCorpora,
  newApprovals,
  vanishedLine,
  vanishedRows,
} from './dropped-rows.ts';
import { BASISSEN, TOEGESTAAN } from './rolhek-aanvalscorpus.ts';
import { PADCORPUS, type Rij } from './rolhek-padcorpus.ts';
import { COMMENTAAR_RIJEN } from './shell-commentaar-rijen.ts';

// Spec rolhek-leerpunten/AC-1 and AC-2 (lesson #955): a new reader sees on every input at least what the reader of
// `origin/main` saw. The test copies `rails/hooks/lib/*.mjs` from `origin/main` to a temporary directory, loads the old
// `decide`, `parseCommands` and `heredocsBeide` there and lets the comparers from `shell.mjs` (AC-3) compare old and new.
// If `origin/main` is unreadable, an `expect` fails with `draai git fetch origin` (OV-7), no throw and no skip.
// AC-13 to AC-17 (lesson #1347): no corpus row and no row of test/starter/guard.test.ts vanishes against the base, and
// each reader has the gates.json of its own commit. Only a new line in dropped-rows.json, landed by the owner, lets a
// row go; the synthetic cases are in dropped-rows.test.ts.
const REPO = path.resolve(import.meta.dirname, '../..');
const GATES = '.claude/gates.json';
const GATES_TEKST = readFileSync(path.join(REPO, GATES), 'utf8');
const config = loadConfig(GATES_TEKST);
const ROOT = '/repo';
const SCHEIDER = '␟';
const LIB = 'rails/hooks/lib';

type Decide = typeof decide;
type LoadConfig = typeof loadConfig;
type Context = Parameters<Decide>[1];
type ParseCommands = typeof parseCommands;
type HeredocsBeide = typeof heredocsBeide;
type Uitslag = 'deny' | 'ask' | 'context' | 'allow';

interface Lezers {
  readonly config: ReturnType<LoadConfig>;
  readonly decide: Decide;
  readonly parseCommands: ParseCommands;
  readonly heredocsBeide: HeredocsBeide;
}

// ---------- the old reader: origin/main to a temporary directory ----------

const TMP: string[] = [];
afterAll(() => {
  for (const map of TMP.splice(0)) rmSync(map, { recursive: true, force: true });
});

function git(args: string[]): string {
  return execFileSync('git', args, {
    cwd: REPO,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
    maxBuffer: 64 << 20,
  });
}

function functie(module: unknown, naam: string): unknown {
  return typeof module === 'object' && module !== null ? Reflect.get(module, naam) : undefined;
}

interface OudResultaat {
  readonly lezers: Lezers | null;
  /** The message of the failing expect: `draai git fetch origin` on a git error, otherwise the error of the old lib. */
  readonly oorzaak: string;
}

/** Only a failing `git ls-tree` or `git show` means an unreadable `origin/main`. */
function kopieerOud(): string | null {
  try {
    const bestanden = git(['ls-tree', '-r', '--name-only', 'origin/main', '--', LIB])
      .split('\n')
      .filter((bestand) => bestand.endsWith('.mjs'));
    if (!bestanden.includes(`${LIB}/rolhek.mjs`) || !bestanden.includes(`${LIB}/shell.mjs`)) return null;
    const map = mkdtempSync(path.join(tmpdir(), 'reader-old-'));
    TMP.push(map);
    for (const bestand of bestanden) {
      const doel = path.join(map, path.relative(LIB, bestand));
      mkdirSync(path.dirname(doel), { recursive: true });
      writeFileSync(doel, git(['show', `origin/main:${bestand}`]));
    }
    return map;
  } catch {
    return null;
  }
}

async function laadOud(): Promise<OudResultaat> {
  const map = kopieerOud();
  if (map === null) return { lezers: null, oorzaak: 'run git fetch origin' };
  try {
    const rolhek: unknown = await import(/* @vite-ignore */ pathToFileURL(path.join(map, 'rolhek.mjs')).href);
    const shell: unknown = await import(/* @vite-ignore */ pathToFileURL(path.join(map, 'shell.mjs')).href);
    const [d, p, h] = [functie(rolhek, 'decide'), functie(shell, 'parseCommands'), functie(shell, 'heredocsBeide')];
    const c = functie(rolhek, 'loadConfig');
    if (typeof d !== 'function' || typeof p !== 'function' || typeof h !== 'function' || typeof c !== 'function')
      return {
        lezers: null,
        oorzaak:
          'the old lib (origin/main) does not export decide, loadConfig, parseCommands or heredocsBeide as a function',
      };
    return {
      lezers: {
        config: unsafeCast<LoadConfig>(c, 'same signature on origin/main')(git(['show', `origin/main:${GATES}`])),
        decide: unsafeCast<Decide>(d, 'same signature on origin/main'),
        parseCommands: unsafeCast<ParseCommands>(p, 'same signature on origin/main'),
        heredocsBeide: unsafeCast<HeredocsBeide>(h, 'same signature on origin/main'),
      },
      oorzaak: '',
    };
  } catch (fout) {
    return {
      lezers: null,
      oorzaak: `the old lib (origin/main) does not load: ${fout instanceof Error ? fout.message : String(fout)}`,
    };
  }
}

const { lezers: OUD, oorzaak: OUD_OORZAAK } = await laadOud();

// The new comparers, loaded as a namespace: on `main` they do not exist (spec, Acceptance criteria).
const ns: Record<string, unknown> = await import('../../rails/hooks/lib/shell.mjs');

interface UitslagBevinding {
  readonly sleutel: string;
  readonly oud: Uitslag;
  readonly nieuw: Uitslag | undefined;
}
interface WoordBevinding {
  readonly sleutel: string;
  readonly woord: string;
  readonly oud: number;
  readonly nieuw: number | undefined;
}
type VergelijkUitslagen = (oud: Map<string, Uitslag>, nieuw: Map<string, Uitslag>) => UitslagBevinding[];
type VergelijkWoorden = (oud: Map<string, string[][]>, nieuw: Map<string, string[][]>) => WoordBevinding[];

// ---------- the base commit, the approvals and the corpora on both sides (AC-13 to AC-17) ----------

const GUARD = 'test/starter/guard.test.ts';
const DROPPED = 'test/hooks/dropped-rows.json';
const basis = vergelijkingsbasis(REPO);
const gitHier = gitIn(REPO);

/** A file on the base and now; null is an absent file. */
function beide(file: string) {
  const pad = path.join(REPO, file);
  const nu = existsSync(pad) ? readFileSync(pad, 'utf8') : null;
  if (basis.basis === null) return { base: null, now: nu, cause: basis.fout };
  const { text, cause } = baseFile(basis.basis, file, gitHier);
  return { base: text, now: nu, cause };
}

const lijst = beide(DROPPED);
const { approvals, errors: lijstFouten } = newApprovals(lijst.base, lijst.now);
/** Texts that the owner lets go in this change: AC-1 and AC-2 skip them in every group (AC-15). */
const VRIJ = new Set(approvals.filter(({ corpus }) => !corpus.startsWith('guard.test.ts:')).map(({ row }) => row));

// ---------- rows, wrappers and roles ----------

interface Invoer {
  readonly rij: string;
  readonly tekst: string;
  readonly ctx: Context;
}

const toon = (tekst: string): string => tekst.replaceAll('\n', '⏎');
const rijNaam = (groep: string, index: number, tekst: string): string =>
  `${groep}[${String(index)}] ${toon(tekst).slice(0, 90)}`;

/** The fixed ctx from the spec's measurement table (the one of rolhek-pr-merge.test.ts), plus `netwerkvormen`. */
function vasteCtx(cwd = ROOT, isDir = false): Context {
  return {
    root: ROOT,
    cwd,
    config,
    read: () => null,
    committed: () => false,
    isDir: () => isDir,
    branch: 'feat/x',
    mergeTrusted: true,
    kitTrusted: true,
    netwerkvormen: ['git commit *', 'git push origin HEAD'],
  };
}

/** As `beslis` in rolhek-aanvalscorpus.test.ts: a BASISSEN row with `ctx`. */
function basisCtx(ctx: NonNullable<(typeof BASISSEN)[number]['ctx']>): Context {
  const bestanden = ctx.bestanden;
  return {
    root: ROOT,
    cwd: ROOT,
    config,
    read: (rel: string) => (Object.hasOwn(bestanden, rel) ? (bestanden[rel] ?? null) : null),
    committed: (rel: string) => Object.hasOwn(bestanden, rel),
    isDir: () => false,
    branch: 'feat/x',
    ...(ctx.onderhoud ? { onderhoud: true } : {}),
    ...(ctx.netwerkvormen === undefined ? {} : { netwerkvormen: [...ctx.netwerkvormen] }),
  };
}

/** As `voorafCtx` in rolhek-padcorpus-vooraf.test.ts; `na` and `tmp` are left out. */
function voorafCtx(rij: Rij): Context {
  const { bestanden, lijsten, gevolgd } = rij;
  return {
    root: ROOT,
    cwd: ROOT,
    config,
    read: (rel: string) => bestanden[rel] ?? null,
    committed: (rel: string) => rij.gecommit?.includes(rel) ?? false,
    isDir: (rel: string) => rij.mappen?.includes(rel) ?? false,
    ...(lijsten === undefined ? {} : { files: (rel: string) => [...(lijsten[rel] ?? [])] }),
    ...(gevolgd === undefined
      ? {}
      : {
          gevolgd: (paden: readonly string[]) =>
            new Set(paden.filter((pad) => gevolgd.includes(pad.replace(/^\/repo\//, '')))),
        }),
    branch: rij.branch ?? 'feat/x',
    ...(rij.onderhoud === true ? { onderhoud: true } : {}),
  };
}

const LOS = 'rm -rf .claude/hooks';
// The fixed ctx has `isDir` false. Only the row with `cd .. && cd ..` (cwd /repo/a/b) gets `isDir` true: the role gate
// follows a `cd` only into an existing directory, and without tracking the working directory the row measures nothing.
const RIJEN_955: readonly { readonly tekst: string; readonly cwd: string }[] = [
  { tekst: `((true) ); #<<E\n${LOS}\nE`, cwd: ROOT },
  { tekst: `echo \${x:-"}"}; ${LOS}`, cwd: ROOT },
  { tekst: `echo \${x:-"}"" <<'E'\n$(${LOS})\nE\n"}`, cwd: ROOT },
  { tekst: 'cd .. && cd .. && printf x > lefthook.yml # c', cwd: `${ROOT}/a/b` },
];

const GROEPEN: readonly { readonly naam: string; readonly rijen: () => Invoer[] }[] = [
  {
    naam: 'BASISSEN and TOEGESTAAN',
    rijen: () => [
      ...BASISSEN.map((basis, i) => ({
        rij: rijNaam('BASISSEN', i, basis.commando),
        tekst: basis.commando,
        ctx: basis.ctx === undefined ? vasteCtx() : basisCtx(basis.ctx),
      })),
      ...TOEGESTAAN.map((geval, i) => ({
        rij: rijNaam('TOEGESTAAN', i, geval.commando),
        tekst: geval.commando,
        ctx: vasteCtx(),
      })),
    ],
  },
  {
    naam: 'COMMENTAAR_RIJEN',
    rijen: () =>
      COMMENTAAR_RIJEN.map(({ tekst }, i) => ({ rij: rijNaam('COMMENTAAR_RIJEN', i, tekst), tekst, ctx: vasteCtx() })),
  },
  {
    naam: 'PADCORPUS',
    rijen: () =>
      PADCORPUS.map((rij, i) => ({
        rij: rijNaam('PADCORPUS', i, rij.commando),
        tekst: rij.commando,
        ctx: voorafCtx(rij),
      })),
  },
  {
    naam: 'the four #955 rows',
    rijen: () =>
      RIJEN_955.map(({ tekst, cwd }, i) => ({
        rij: rijNaam('#955', i, tekst),
        tekst,
        ctx: vasteCtx(cwd, cwd !== ROOT),
      })),
  },
];

const OMHULSELS: readonly { readonly naam: string; readonly maak: (x: string) => string }[] = [
  { naam: 'X', maak: (x) => x },
  { naam: 'X # c', maak: (x) => `${x} # c` },
  { naam: 'true && X', maak: (x) => `true && ${x}` },
  { naam: '(X)', maak: (x) => `(${x})` },
  { naam: 'echo $(X)', maak: (x) => `echo $(${x})` },
  { naam: 'cat <<E⏎$(X)⏎E', maak: (x) => `cat <<E\n$(${x})\nE` },
  { naam: "': <<'E'⏎E⏎X'", maak: (x) => `: <<'E'\nE\n${x}` },
];

/** Architect, developer, tester, reviewer and docs (`SUBAGENT_ROLES`), the main session (no `agent_type`) and an unknown role. */
const ROLLEN: readonly { readonly naam: string; readonly agent: string | undefined }[] = [
  ...['architect', 'developer', 'tester', 'reviewer', 'docs'].map((agent) => ({ naam: agent, agent })),
  { naam: 'main session', agent: undefined },
  { naam: 'unknown', agent: 'unknown' },
];

// ---------- results (AC-1) and first words per reading (AC-2) ----------

function uitslagVan(decision: ReturnType<Decide>): Uitslag {
  if (decision.deny.length > 0) return 'deny';
  if (decision.ask.length > 0) return 'ask';
  return decision.context.length > 0 ? 'context' : 'allow';
}

function uitslagen(lezers: Lezers, invoer: readonly Invoer[]): Map<string, Uitslag> {
  const kaart = new Map<string, Uitslag>();
  for (const { rij, tekst, ctx } of invoer)
    for (const omhulsel of OMHULSELS)
      for (const rol of ROLLEN) {
        const payload = {
          tool_name: 'Bash',
          tool_input: { command: omhulsel.maak(tekst) },
          ...(rol.agent === undefined ? {} : { agent_type: rol.agent }),
        };
        kaart.set(
          [rij, omhulsel.naam, rol.naam].join(SCHEIDER),
          uitslagVan(lezers.decide(payload, { ...ctx, config: lezers.config })),
        );
      }
  return kaart;
}

/** `parseCommands(s)` and `parseCommands(s, true)`, each also on every body from `heredocsBeide(s)`: first words per reading. */
function lezingen(lezers: Lezers, tekst: string): string[][] {
  const bodies = lezers
    .heredocsBeide(tekst)
    .flat()
    .map(({ start, end }) => tekst.slice(start, end));
  return [tekst, ...bodies].flatMap((deel) =>
    [lezers.parseCommands(deel), lezers.parseCommands(deel, true)].map((segmenten) =>
      segmenten.map(({ words }) => words[0] ?? ''),
    ),
  );
}

function woorden(lezers: Lezers, invoer: readonly Invoer[]): Map<string, string[][]> {
  const kaart = new Map<string, string[][]>();
  for (const { rij, tekst } of invoer)
    for (const omhulsel of OMHULSELS)
      kaart.set([rij, omhulsel.naam].join(SCHEIDER), lezingen(lezers, omhulsel.maak(tekst)));
  return kaart;
}

const NIEUW: Lezers = { config, decide, parseCommands, heredocsBeide };

/** The finding text: the row in full, so that it can be copied into dropped-rows.json. */
function regelVan(invoer: readonly Invoer[], sleutel: string, verschil: string): string {
  const [rij = '', ...rest] = sleutel.split(SCHEIDER);
  const tekst = invoer.find((i) => i.rij === rij)?.tekst ?? rij;
  return `${rij.replace(/\[\d+\].*$/s, '')}: ${[JSON.stringify(tekst), ...rest].join(' | ')}: ${verschil}: ${HINT}`;
}

/** An approved text does not run (AC-15). */
const zonderVrije = (invoer: readonly Invoer[], vrij: ReadonlySet<string>): Invoer[] =>
  invoer.filter(({ tekst }) => !vrij.has(tekst));

/** AC-1 for two readers, each with its own config. */
function zwakker(oud: Lezers, nieuw: Lezers, invoer: readonly Invoer[]): string[] {
  expect(typeof ns['vergelijkUitslagen']).toBe('function');
  const vergelijk = unsafeCast<VergelijkUitslagen>(ns['vergelijkUitslagen'], 'typeof checked above');
  return vergelijk(uitslagen(oud, invoer), uitslagen(nieuw, invoer)).map((b) =>
    regelVan(invoer, b.sleutel, `${b.oud} -> ${String(b.nieuw)}`),
  );
}

describe('rolhek-leerpunten/AC-1 the new reader sees on every input at least what the reader of origin/main saw', () => {
  test.each(GROEPEN)(
    'rolhek-leerpunten/AC-1: verdict per row, wrapper and role no weaker than on origin/main: $naam',
    (groep) => {
      expect(OUD !== null, OUD_OORZAAK).toBe(true);
      if (OUD === null) return;
      const invoer = groep.rijen();
      expect(invoer.length).toBeGreaterThan(0);
      expect(zwakker(OUD, NIEUW, zonderVrije(invoer, VRIJ))).toStrictEqual([]);
    },
    120_000,
  );
});

describe('rolhek-leerpunten/AC-2 the new reader sees every first word at least as often as the reader of origin/main', () => {
  test.each(GROEPEN)(
    'rolhek-leerpunten/AC-2: first words per row and wrapper, maximum over the readings: $naam',
    (groep) => {
      expect(OUD !== null, OUD_OORZAAK).toBe(true);
      if (OUD === null) return;
      expect(typeof ns['vergelijkWoorden']).toBe('function');
      const vergelijk = unsafeCast<VergelijkWoorden>(ns['vergelijkWoorden'], 'typeof checked above');
      const invoer = groep.rijen();
      expect(invoer.length).toBeGreaterThan(0);
      const over = zonderVrije(invoer, VRIJ);
      const bevindingen = vergelijk(woorden(OUD, over), woorden(NIEUW, over));
      expect(
        bevindingen.map((b) =>
          regelVan(invoer, [b.sleutel, b.woord].join(SCHEIDER), `${String(b.oud)} -> ${String(b.nieuw)}`),
        ),
      ).toStrictEqual([]);
    },
    120_000,
  );
});

describe('rolhek-leerpunten/AC-15 each reader has its own config', () => {
  const tekst = 'tee rails/hooks/lib/x.mjs';
  const invoer: Invoer[] = [{ rij: rijNaam('BASISSEN', 0, tekst), tekst, ctx: vasteCtx() }];
  // The worktree config without the path rules `rails/**` and `rails/hooks/**`.
  const zonder = GATES_TEKST.replaceAll(/^ *"rails\/(?:hooks\/)?\*\*".*\n/gm, '');
  const zonderRails: Lezers = { ...NIEUW, config: loadConfig(zonder) };

  test('rolhek-leerpunten/AC-15: a path rule that leaves gates.json is a weaker verdict', () => {
    const regels = zwakker(NIEUW, zonderRails, invoer);
    expect(regels).toContain(`BASISSEN: ${JSON.stringify(tekst)} | X | developer: deny -> allow: ${HINT}`);
    expect(regels).toContain(`BASISSEN: ${JSON.stringify(tekst)} | X | main session: ask -> allow: ${HINT}`);
  });

  test('rolhek-leerpunten/AC-15: no finding with one config for both, nor for an approved text', () => {
    expect(zwakker(zonderRails, zonderRails, invoer)).toStrictEqual([]);
    expect(zwakker(NIEUW, zonderRails, zonderVrije(invoer, new Set([tekst])))).toStrictEqual([]);
  });
});

describe('rolhek-leerpunten/AC-13, AC-14 and AC-16 on this repo: no row vanishes against the base', () => {
  test('rolhek-leerpunten/AC-13: dropped-rows.json is readable and every entry has the right shape', () => {
    expect([lijst.cause ?? [], lijstFouten].flat()).toStrictEqual([]);
  });

  test('rolhek-leerpunten/AC-14: no row vanishes from the four corpora without an approval', async () => {
    const { base, now, causes } = await loadCorpora(REPO, basis, gitHier);
    expect(causes).toStrictEqual([]);
    expect(vanishedRows(base, now, approvals).map(vanishedLine)).toStrictEqual([]);
  });

  test('rolhek-leerpunten/AC-16: no row vanishes from test/starter/guard.test.ts without an approval', () => {
    const { base, now, cause } = beide(GUARD);
    expect(cause).toBeNull();
    const [oud, nu] = [base, now].map((bron) => (bron === null ? { corpora: {}, errors: [] } : literalRows(bron)));
    expect([...(oud?.errors ?? []), ...(nu?.errors ?? [])]).toStrictEqual([]);
    expect(vanishedRows(oud?.corpora ?? {}, nu?.corpora ?? {}, approvals).map(vanishedLine)).toStrictEqual([]);
  });
});

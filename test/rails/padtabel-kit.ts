import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { codeownersTekst } from '../../scripts/kit/codeowners.mjs';

// Shared fixtures for the tests of spec padtabel (ADR 0079): the frozen state of 30cc352 (old lists, `KRITIEK` from
// lane.mjs and the registry with 26 records) and a small gates.json in the new shape that passes every coherence rule
// and the floor.
export const REPO = path.join(import.meta.dirname, '../..');
const FIXTURES = path.join(import.meta.dirname, 'fixtures/padtabel');

// The frozen state of 30cc352 still has a key in `agentMerge` that is withdrawn and fails closed (ADR 0089 point 5):
// the fixture is read with only the current keys of the block. The source file stays history and unchanged.
const AGENT_MERGE_SLEUTELS = new Set(['toegestaan', 'kritiek', 'maxRegels', 'maxBytes']);
function metHuidigeSleutels(tekst: string): string {
  const ruw: unknown = JSON.parse(tekst);
  if (typeof ruw !== 'object' || ruw === null) return tekst;
  const blok: unknown = Reflect.get(ruw, 'agentMerge');
  if (typeof blok !== 'object' || blok === null) return tekst;
  const schoon = Object.fromEntries(Object.entries(blok).filter(([sleutel]) => AGENT_MERGE_SLEUTELS.has(sleutel)));
  return JSON.stringify({ ...ruw, agentMerge: schoon });
}

export const OUDE_GATES_TEKST = metHuidigeSleutels(readFileSync(path.join(FIXTURES, 'gates-30cc352.json'), 'utf8'));
export const OUDE_DECISIONS_TEKST = readFileSync(path.join(FIXTURES, 'decisions-30cc352.json'), 'utf8');

/** An object (not a list) or an error: the fixtures are handwritten and must have this shape. */
export function object(waarde: unknown): Record<string, unknown> {
  if (typeof waarde !== 'object' || waarde === null || Array.isArray(waarde)) throw new Error('verwacht een object');
  return Object.fromEntries(Object.entries(waarde));
}

export function tekstLijst(waarde: unknown): string[] {
  if (!Array.isArray(waarde) || !waarde.every((item) => typeof item === 'string')) throw new Error('verwacht tekst[]');
  return waarde.map(String);
}

const oudRuw = object(JSON.parse(OUDE_GATES_TEKST));
const oudAgentMerge = object(oudRuw['agentMerge']);

/** The lists of 30cc352, as they were in `.claude/gates.json`. */
export const OUD = {
  ruw: oudRuw,
  gates: tekstLijst(oudRuw['gates']),
  voorReview: tekstLijst(oudRuw['voorReview']),
  altijdVragen: tekstLijst(oudRuw['altijdVragen']),
  testpaden: tekstLijst(oudRuw['testpaden']),
  toegestaan: tekstLijst(oudAgentMerge['toegestaan']),
  agentKritiek: tekstLijst(oudAgentMerge['kritiek']),
  kritiek: tekstLijst(JSON.parse(readFileSync(path.join(FIXTURES, 'oude-kritiek.json'), 'utf8'))),
};

const STRENG = { schrijven: 'altijdVragen', besluit: 'besluit-pr' };
export const VLOER = [
  '.github/**',
  '.claude/hooks/**',
  '.claude/settings.json',
  '.claude/gates.json',
  // CHANGED (spec app-padtabel, floor; R-TEST-02): the app file is protected like gates.json, also before it exists.
  '.claude/gates.app.json',
  '.claude/decisions.json',
  'package.json',
  'pnpm-lock.yaml',
];

/** Rows in the new shape: agent-mergeable app code, gates, the floor. */
export function nieuwePaden(): Record<string, Record<string, string>> {
  return {
    'src/**': { besluit: 'agent' },
    'docs/**': { besluit: 'agent' },
    'CHANGELOG.md': { besluit: 'agent' },
    'src/core/**': { schrijven: 'gate' },
    'docs/adr/**': { schrijven: 'gate', besluit: 'besluit-pr' },
    '**/*.test.*': { schrijven: 'gate' },
    'test/**': { schrijven: 'gate' },
    '.claude/**': { schrijven: 'voorReview' },
    ...Object.fromEntries(VLOER.map((glob) => [glob, { ...STRENG }])),
  };
}

/** A full gates.json in the new shape (no `gates`, `voorReview`, `altijdVragen`, `agentMerge.toegestaan/kritiek`). */
export function nieuw(paden: Record<string, unknown> = nieuwePaden()): Record<string, unknown> {
  return {
    paden,
    merge: 'niet-kritiek',
    agentMerge: { maxRegels: 400, maxBytes: 40000 },
    testpaden: ['**/*.test.*', 'test/**'],
    jsonGates: { 'package.json': ['scripts'] },
    gegenereerd: [],
    migraties: ['db/migrations/**'],
    mcpLezen: [],
    goedkeurders: ['eigenaar'],
    schrijfrecht: {
      architect: ['docs/specs/**', 'docs/adr/**'],
      tester: ['**/*.test.*', 'test/**'],
      reviewer: [],
      docs: ['docs/reviews/**', 'CHANGELOG.md'],
      developer: ['**'],
    },
  };
}

/** The derived gates and altijdVragen of `nieuwePaden()`, with the jsonGates key `package.json` not as a gate. */
export const NIEUW_GATES = [
  'src/core/**',
  'docs/adr/**',
  '**/*.test.*',
  'test/**',
  '.claude/**',
  ...VLOER.filter((glob) => glob !== 'package.json'),
];
export const NIEUW_ALTIJD_VRAGEN = [...VLOER];

type RepoOpties = { gatesTekst: string; codeowners?: string[]; ask?: string[] };

// CHANGED (templateregime, ADR 0089 point 3): CODEOWNERS equals `codeownersTekst(gates, eigenaar)` and no longer the
// gates plus jsonGates; without `codeowners` the kit makes that text from `gatesTekst`. A gates.json that gives no
// derivation (the old shape, an unreadable `paden`) keeps the old list: check-docs then skips the CODEOWNERS check.
function codeownersVan(gatesTekst: string): string {
  try {
    return codeownersTekst(JSON.parse(gatesTekst), 'eigenaar');
  } catch {
    return [...NIEUW_GATES, 'package.json'].map((glob) => `${glob} @eigenaar`).join('\n') + '\n';
  }
}

/** A temporary git repo for `docsViolations`: CODEOWNERS and the Edit `ask` mirror the new shape by default. */
export function repo({ gatesTekst, codeowners, ask }: RepoOpties): string {
  const root = mkdtempSync(path.join(tmpdir(), 'padtabel-'));
  const vragen = ask ?? NIEUW_ALTIJD_VRAGEN;
  const files: Record<string, string> = {
    'package.json': JSON.stringify({ scripts: {} }),
    '.github/CODEOWNERS':
      codeowners === undefined
        ? codeownersVan(gatesTekst)
        : codeowners.map((glob) => `${glob} @eigenaar`).join('\n') + '\n',
    '.claude/settings.json': JSON.stringify({ permissions: { ask: vragen.map((glob) => `Edit(${glob})`) } }),
    '.claude/gates.json': gatesTekst,
  };
  for (const [file, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), content);
  }
  execFileSync('git', ['init', '-q'], { cwd: root });
  execFileSync('git', ['add', '-A'], { cwd: root });
  return root;
}

/** A path that a glob covers, like `voorbeeldPad` in scripts/kit/check-docs.mjs. */
export function voorbeeldPad(glob: string): string {
  return glob.replaceAll('**', 'x/y').replaceAll('*', 'x');
}

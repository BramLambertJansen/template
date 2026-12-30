import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { codeownersText } from '../../scripts/kit/codeowners.mjs';

// Shared fixtures for the tests of spec padtabel (ADR 0079): the frozen state of 30cc352 (old lists, `KRITIEK` from
// lane.mjs and the registry with 26 records) and a small gates.json in the new shape that passes every coherence rule
// and the floor.
export const REPO = path.join(import.meta.dirname, '../..');
const FIXTURES = path.join(import.meta.dirname, 'fixtures/path-table');

// The frozen state of 30cc352 still has a key in `agentMerge` that is withdrawn and fails closed (ADR 0089 point 5):
// the fixture is read with only the current keys of the block. The source file stays history and unchanged.
const AGENT_MERGE_KEYS = new Set(['toegestaan', 'kritiek', 'maxRegels', 'maxBytes']);
function withCurrentKeys(text: string): string {
  const raw: unknown = JSON.parse(text);
  if (typeof raw !== 'object' || raw === null) return text;
  const block: unknown = Reflect.get(raw, 'agentMerge');
  if (typeof block !== 'object' || block === null) return text;
  const clean = Object.fromEntries(Object.entries(block).filter(([key]) => AGENT_MERGE_KEYS.has(key)));
  return JSON.stringify({ ...raw, agentMerge: clean });
}

export const OLD_GATES_TEXT = withCurrentKeys(readFileSync(path.join(FIXTURES, 'gates-30cc352.json'), 'utf8'));
export const OLD_DECISIONS_TEXT = readFileSync(path.join(FIXTURES, 'decisions-30cc352.json'), 'utf8');

/** An object (not a list) or an error: the fixtures are handwritten and must have this shape. */
export function object(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new Error('expected an object');
  return Object.fromEntries(Object.entries(value));
}

export function textList(value: unknown): string[] {
  if (!Array.isArray(value) || !value.every((item) => typeof item === 'string')) throw new Error('expected string[]');
  return value.map(String);
}

const oldRaw = object(JSON.parse(OLD_GATES_TEXT));
const oldAgentMerge = object(oldRaw['agentMerge']);

/** The lists of 30cc352, as they were in `.claude/gates.json`, whose keys were Dutch then. */
export const OLD = {
  raw: oldRaw,
  gates: textList(oldRaw['gates']),
  beforeReview: textList(oldRaw['voorReview']),
  alwaysAsk: textList(oldRaw['altijdVragen']),
  testPaths: textList(oldRaw['testpaden']),
  allowed: textList(oldAgentMerge['toegestaan']),
  agentKritiek: textList(oldAgentMerge['kritiek']),
  critical: textList(JSON.parse(readFileSync(path.join(FIXTURES, 'old-critical.json'), 'utf8'))),
};

const STRICT = { write: 'alwaysAsk', decision: 'decision-pr' };
export const FLOOR = [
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
export function newPaths(): Record<string, Record<string, string>> {
  return {
    'src/**': { decision: 'agent' },
    'docs/**': { decision: 'agent' },
    'CHANGELOG.md': { decision: 'agent' },
    'src/core/**': { write: 'gate' },
    'docs/adr/**': { write: 'gate', decision: 'decision-pr' },
    '**/*.test.*': { write: 'gate' },
    'test/**': { write: 'gate' },
    '.claude/**': { write: 'beforeReview' },
    ...Object.fromEntries(FLOOR.map((glob) => [glob, { ...STRICT }])),
  };
}

/** Rows for `paths`: every gate a row `gate`, the globs of a stricter level a row with that level. */
export function rowsFor(
  gates: readonly string[],
  stricter: { beforeReview?: readonly string[]; alwaysAsk?: readonly string[] } = {},
): Record<string, Record<string, string>> {
  return {
    ...Object.fromEntries(gates.map((glob) => [glob, { write: 'gate' }])),
    ...Object.fromEntries((stricter.beforeReview ?? []).map((glob) => [glob, { write: 'beforeReview' }])),
    ...Object.fromEntries((stricter.alwaysAsk ?? []).map((glob) => [glob, { ...STRICT }])),
  };
}

/** A full gates.json in the new shape (no `gates`, `beforeReview`, `alwaysAsk`). */
export function fresh(paths: Record<string, unknown> = newPaths()): Record<string, unknown> {
  return {
    paths,
    merge: 'non-critical',
    testPaths: ['**/*.test.*', 'test/**'],
    jsonGates: { 'package.json': ['scripts'] },
    generated: [],
    migrations: ['db/migrations/**'],
    mcpReadOnly: [],
    approvers: ['owner'],
    writeAccess: {
      architect: ['docs/specs/**', 'docs/adr/**'],
      tester: ['**/*.test.*', 'test/**'],
      reviewer: [],
      developer: ['**'],
    },
  };
}

/** The derived gates and alwaysAsk of `newPaths()`, with the jsonGates key `package.json` not as a gate. */
export const NEW_GATES = [
  'src/core/**',
  'docs/adr/**',
  '**/*.test.*',
  'test/**',
  '.claude/**',
  ...FLOOR.filter((glob) => glob !== 'package.json'),
];
export const NEW_ALWAYS_ASK = [...FLOOR];

type RepoOptions = { gatesText: string; codeowners?: string[]; ask?: string[] };

// CHANGED (templateregime, ADR 0089 point 3): CODEOWNERS equals `codeownersText(gates, owner)` and no longer the
// gates plus jsonGates; without `codeowners` the kit makes that text from `gatesText`. A gates.json that gives no
// derivation (the old shape, an unreadable `paths`) keeps the old list: check-docs then skips the CODEOWNERS check.
function codeownersOf(gatesText: string): string {
  try {
    return codeownersText(JSON.parse(gatesText), 'owner');
  } catch {
    return [...NEW_GATES, 'package.json'].map((glob) => `${glob} @owner`).join('\n') + '\n';
  }
}

/** A temporary git repo for `docsViolations`: CODEOWNERS and the Edit `ask` mirror the new shape by default. */
export function repo({ gatesText, codeowners, ask }: RepoOptions): string {
  const root = mkdtempSync(path.join(tmpdir(), 'padtabel-'));
  const questions = ask ?? NEW_ALWAYS_ASK;
  const files: Record<string, string> = {
    'package.json': JSON.stringify({ scripts: {} }),
    '.github/CODEOWNERS':
      codeowners === undefined ? codeownersOf(gatesText) : codeowners.map((glob) => `${glob} @owner`).join('\n') + '\n',
    '.claude/settings.json': JSON.stringify({ permissions: { ask: questions.map((glob) => `Edit(${glob})`) } }),
    '.claude/gates.json': gatesText,
  };
  for (const [file, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), content);
  }
  execFileSync('git', ['init', '-q'], { cwd: root });
  execFileSync('git', ['add', '-A'], { cwd: root });
  return root;
}

/** A path that a glob covers, like `examplePath` in scripts/kit/check-docs.mjs. */
export function examplePath(glob: string): string {
  return glob.replaceAll('**', 'x/y').replaceAll('*', 'x');
}

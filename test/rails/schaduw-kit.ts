// Shared helpers for the tests of spec schaduwmodus (docs/template/specs/schaduwmodus.md, ADR 0106); not a test itself.
// The module the developer builds (`scripts/kit/schaduw.mjs`) is loaded dynamically: if it is missing, the test fails
// on an assertion with a clear message, not on an import error.
//
// The API the tests pin (scripts/kit/schaduw.mjs):
//   ALTIJD_HARD                                   exported constant
//   registerViolations(cwd)                       Violation[] (or Promise): strict channel `schaduw-register`
//   termijnViolations(cwd, uitvoerders)           Promise<Violation[]>: strict channel `schaduw-termijn`
//   termijnMeldingen(cwd, uitvoerders)            Promise<string[]>: lines `<naam> loopt af op …`
//   trefferMeldingen(cwd, uitvoerders)            Promise<string[]>: lines `<naam>: <treffer>`
// Executors run once per executors map (memory per process, key = the map object).
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect } from 'vitest';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';

export const ROOT = path.resolve(import.meta.dirname, '../..');
export const SCHADUW_MODULE = path.join(ROOT, 'scripts/kit/schaduw.mjs');
export const RATCHET = path.join(ROOT, 'scripts/kit/ratchet.mjs');
export const SPEC = 'docs/template/specs/x.md';

export interface Violation {
  key: string;
  message: string;
}
export type Uitvoerders = Record<string, () => Promise<unknown>>;
export interface SchaduwModule {
  ALTIJD_HARD: unknown;
  // CHANGED (gate-basis/AC-5): registerViolations no longer gets { ci }; without a base the key is geen-basis.
  registerViolations: (cwd: string) => Violation[] | Promise<Violation[]>;
  termijnViolations: (cwd: string, uitvoerders: Uitvoerders) => Promise<Violation[]>;
  termijnMeldingen: (cwd: string, uitvoerders: Uitvoerders) => Promise<string[]>;
  trefferMeldingen: (cwd: string, uitvoerders: Uitvoerders) => Promise<string[]>;
}

/** Loads scripts/kit/schaduw.mjs; a missing module or function is a failed assertion. */
export async function laad(): Promise<SchaduwModule> {
  expect(
    existsSync(SCHADUW_MODULE),
    'scripts/kit/schaduw.mjs bestaat niet: de developer bouwt het (spec schaduwmodus)',
  ).toBe(true);
  const mod = unsafeCast<Record<string, unknown>>(
    await import(pathToFileURL(SCHADUW_MODULE).href),
    'dynamische import; de vorm staat in SchaduwModule',
  );
  for (const naam of ['registerViolations', 'termijnViolations', 'termijnMeldingen', 'trefferMeldingen'])
    expect(typeof mod[naam], `schaduw.mjs exporteert ${naam} niet`).toBe('function');
  expect(mod['ALTIJD_HARD'], 'schaduw.mjs exporteert ALTIJD_HARD niet').toBeDefined();
  return unsafeCast<SchaduwModule>(mod, 'vorm gecontroleerd hierboven');
}

/** Key and message together, for toContain assertions that do not pin what is key and what is message. */
export function tekst(violations: readonly Violation[]): string {
  return violations.map((violation) => `${violation.key}\n${violation.message}`).join('\n');
}

// --- register rows -----------------------------------------------------------------------------------------------------

export type Regel = Record<string, unknown>;

export const DREMPEL = {
  hard: 'geen treffers',
  aanpassen: 'minder dan 5 treffers',
  verwijderen: 'meer dan 20 treffers',
};

/** A valid register row; `extra` overrides fields. */
export function controle(extra: Regel = {}): Regel {
  return {
    naam: 'proef',
    soort: 'hook',
    spec: SPEC,
    rids: ['R-WEB-01'],
    start: '2026-11-01',
    eind: '2026-11-10',
    drempel: DREMPEL,
    aangepast: 0,
    ...extra,
  };
}

// GEWIJZIGD (english-conversion-tools/AC-8): the repo register now holds real rows (the first real shadow runner), so
// fixtures that run the real ratchet must carry them next to their own rows, or `schaduw:<naam>` is red.
/** The rows of the repo's own .kit/schaduw.json. */
export function echteRegisterRijen(): Regel[] {
  const rijen: unknown = JSON.parse(readFileSync(path.join(ROOT, '.kit/schaduw.json'), 'utf8'));
  return Array.isArray(rijen) ? rijen.filter((rij): rij is Regel => typeof rij === 'object' && rij !== null) : [];
}

/** Minimal stub specs at the paths the real register rows point to, for `extraBestanden` (the register checks that the spec exists). */
export function echteRegisterSpecs(): Record<string, string> {
  return Object.fromEntries(
    echteRegisterRijen().flatMap((rij) =>
      typeof rij['spec'] === 'string' ? [[rij['spec'], '---\nstatus: voorstel\nnamespace: echt\n---\n\n# Echt\n']] : [],
    ),
  );
}

/** The row without one field. */
export function zonder(regel: Regel, veld: string): Regel {
  return Object.fromEntries(Object.entries(regel).filter(([naam]) => naam !== veld));
}

// --- temporary git repos -------------------------------------------------------------------------------------------------

const dirs: string[] = [];
/** For `afterEach`. */
export function ruimOp(): void {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
}

// The real path table of the template: check-docs in the temporary repo demands the floor, approvers and CODEOWNERS.
// `onderhoud` always added: after `app:init` (check:new-resource) it is missing from the real path table.
const GATES_ECHT: unknown = JSON.parse(readFileSync(path.join(ROOT, '.claude/gates.json'), 'utf8'));
export const GATES_TEMPLATE = JSON.stringify({
  onderhoud: { repository: 'BramLambertJansen/template' },
  ...(typeof GATES_ECHT === 'object' && GATES_ECHT !== null ? GATES_ECHT : {}),
});
export const GATES_APP = JSON.stringify({ paden: {}, template: { repository: 'acme/sjabloon' } });

export function git(cwd: string, datum: string | undefined, ...args: string[]): void {
  const env = { ...process.env, ...(datum === undefined ? {} : { GIT_COMMITTER_DATE: datum, GIT_AUTHOR_DATE: datum }) };
  const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, encoding: 'utf8', env });
  expect(r.status, r.stderr).toBe(0);
}

export interface Opzet {
  /** The content of .claude/gates.json; by default a template (with `onderhoud`). */
  gates?: string;
  /** The register at HEAD: a list (becomes JSON), a text (unparsed) or null for a missing file. */
  register?: Regel[] | string | null;
  /** The register at the merge base; by default equal to `register`. */
  basis?: Regel[] | string | null;
  /** The committer date of HEAD (ISO with time zone). */
  datum?: string;
  /** No origin/main ref: then there is no merge base. */
  zonderOrigin?: boolean;
  /** Extra files (path to content) and empty directories in the temporary repo. */
  extraBestanden?: Record<string, string>;
  extraMappen?: string[];
}

function registerTekst(register: Regel[] | string | null): string | null {
  return register === null ? null : typeof register === 'string' ? register : `${JSON.stringify(register, null, 2)}\n`;
}

function schrijfRegister(dir: string, register: Regel[] | string | null): void {
  const inhoud = registerTekst(register);
  if (inhoud === null) rmSync(path.join(dir, '.kit/schaduw.json'), { force: true });
  else writeFileSync(path.join(dir, '.kit/schaduw.json'), inhoud);
}

/**
 * A git repo with a base commit (origin/main) and then a commit with the register of HEAD and the given committer date.
 * So the register is both in the worktree and in HEAD.
 */
export function maakRepo(opzet: Opzet = {}): string {
  const { gates = GATES_TEMPLATE, register = [], datum = '2026-11-05T12:00:00Z', zonderOrigin = false } = opzet;
  const basis = opzet.basis === undefined ? register : opzet.basis;
  const dir = mkdtempSync(path.join(tmpdir(), 'schaduw-'));
  dirs.push(dir);
  const bestanden: Record<string, string> = {
    'package.json': JSON.stringify({ scripts: {} }),
    'src/leeg.ts': 'export {};\n',
    '.kit/baseline.json': '{}\n',
    // GEWIJZIGD (english-conversion-tools/AC-1): a template repo carries the rename map, or the strict channel is red.
    '.kit/rename-map.json': readFileSync(path.join(ROOT, '.kit/rename-map.json'), 'utf8'),
    // GEWIJZIGD (english-conversion-tools/AC-16): a template repo carries a minimal glossary, or the strict `glossary` channel is red.
    // GEWIJZIGD (english-conversion-expand/AC-2): the strict bilingual-table channel needs the glossary rows of the word table, so the fixture carries the real glossary.
    'docs/glossary.md': readFileSync(path.join(ROOT, 'docs/glossary.md'), 'utf8'),
    // The real glossary links to this ADR; check-docs reports a link that points to nothing.
    'docs/template/adr/0116-english-as-repository-language.md': '# 0116 — Stub\n\nStatus: geaccepteerd\n',
    // GEWIJZIGD (english-conversion-tools/AC-15): a template repo carries `.git-blame-ignore-revs`, or the strict channel is red.
    '.git-blame-ignore-revs': '# Commits that `git blame` skips (header comment only; no SHAs in the fixture).\n',
    // GEWIJZIGD (english-conversion-tools/AC-18): a template repo carries the parser keyword file, or the strict channel is red.
    '.kit/parser-keywords.json': '{"version":1,"entries":[]}\n',
    '.claude/gates.json': gates,
    '.github/CODEOWNERS': readFileSync(path.join(ROOT, '.github/CODEOWNERS'), 'utf8'),
    [SPEC]: '---\nstatus: voorstel\nnamespace: x\n---\n\n# X\n',
  };
  Object.assign(bestanden, opzet.extraBestanden ?? {});
  for (const map of opzet.extraMappen ?? []) mkdirSync(path.join(dir, map), { recursive: true });
  for (const [pad, inhoud] of Object.entries(bestanden)) {
    mkdirSync(path.dirname(path.join(dir, pad)), { recursive: true });
    writeFileSync(path.join(dir, pad), inhoud);
  }
  schrijfRegister(dir, basis);
  git(dir, undefined, 'init', '-q');
  git(dir, '2026-10-01T12:00:00Z', 'add', '-A');
  git(dir, '2026-10-01T12:00:00Z', 'commit', '-qm', 'basis');
  if (!zonderOrigin) git(dir, undefined, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  schrijfRegister(dir, register);
  git(dir, datum, 'add', '-A');
  git(dir, datum, 'commit', '-q', '--allow-empty', '-m', 'head');
  return dir;
}

/** The ratchet as a process with `dir` as working directory. */
export function ratchet(dir: string, ...args: string[]) {
  return spawnSync(process.execPath, [RATCHET, ...args], {
    cwd: dir,
    encoding: 'utf8',
    timeout: 60_000,
    env: { ...process.env, GITHUB_ACTIONS: '' },
  });
}

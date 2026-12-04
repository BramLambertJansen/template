// Alleen vaste runner-opdrachten met ongewijzigde hostcode mogen zonder handmatige prompt (ADR 0044 punt 5).
import { existsSync } from 'node:fs';
import path from 'node:path';
import { gitText, safeRepositoryPath, trustedBase } from './authority-context.mjs';
import { nederlandseGates } from './padtabel.mjs';

export const HOST_FILES = ['scripts', 'package.json', 'pnpm-workspace.yaml', '.npmrc', '.pnpmfile.cjs', 'mise.toml',
  'compose.yaml', 'compose.*.yaml', 'compose.override.yaml', 'db/test.env', 'db/docker',
  'vitest.config.ts', 'playwright.config.ts', 'vite.config.ts'];

// `pnpm pr:merge` (ADR 0069 punt 4), `pnpm pr:resolve` (ADR 0098) en `pnpm pr:log` (ADR 0102) volgen de scriptregel in
// package.json en laden hun script in scripts/kit/ met imports uit scripts/ en rails/: die bestanden plus de hostbestanden
// moeten gelijk zijn aan het anker.
export const MERGE_FILES = [...HOST_FILES, 'rails'];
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
 * Binnen een hook het anker (ADR 0045), gecontroleerd gelezen; anders origin/main. Het rolhek geeft de basis door die het
 * al berekende; zonder basis (null) is het antwoord nee.
 * @param {string} root
 * @param {ReturnType<typeof trustedBase>} [basis]
 */
export function trustedRunner(root, basis = trustedBase(root, undefined)) {
  if (basis === null || !enabled(basis.read('.claude/gates.json') ?? '')) return false;
  return unchangedFrom(root, basis.sha, HOST_FILES);
}

/**
 * De bestanden staan op schijf precies zoals in de merge-base met het anker: niets lokaal gewijzigd, niets op de branch
 * gewijzigd, geen genegeerd of onveilig pad.
 * @param {string} root @param {string} anker @param {readonly string[]} files
 */
export function unchangedFrom(root, anker, files) {
  const base = gitText(root, ['merge-base', anker, 'HEAD'])?.trim();
  if (base === undefined || !/^[0-9a-f]{40}$/.test(base)) return false;
  const local = gitText(root, ['status', '--porcelain', '--untracked-files=all', '--', ...files]);
  const changed = gitText(root, ['diff', '--name-only', base, 'HEAD', '--', ...files]);
  const ignored = gitText(root, ['ls-files', '--others', '--ignored', '--exclude-standard', '--', ...files]);
  const tracked = gitText(root, ['ls-files', '-z', '--', ...files]);
  return local === '' && changed === '' && ignored === '' && tracked !== null &&
    tracked.split('\0').filter(Boolean).every((file) => safeRepositoryPath(root, file));
}

/** De modus `niet-kritiek` (of `non-critical`, deel F); beide namen van één sleutel of ongeldige JSON: nee. @param {string} text */
function mergeMode(text) {
  try {
    /** @type {unknown} */
    const value = nederlandseGates(JSON.parse(text));
    return typeof value === 'object' && value !== null && 'merge' in value && value.merge === 'niet-kritiek';
  } catch {
    return false;
  }
}

/**
 * Een kitscript onder de ankertoets zonder prompt (ADR 0069 punt 4, zonder de modus; `pnpm pr:log`, ADR 0102): geen gh, git
 * of node in `node_modules/.bin` en `MERGE_FILES` ongewijzigd. Zonder basis (null) is het antwoord nee.
 * @param {string} root
 * @param {ReturnType<typeof trustedBase>} [basis]
 */
export function trustedKitScript(root, basis = trustedBase(root, undefined)) {
  if (basis === null || eigenBinary(root)) return false;
  return unchangedFrom(root, basis.sha, MERGE_FILES);
}

/** `pnpm run` zet `node_modules/.bin` vooraan in PATH; daar hoort geen gh, git of node (ADR 0069 punt 4). @param {string} root */
function eigenBinary(root) {
  return MERGE_BIN.some((naam) => existsSync(path.join(root, 'node_modules', '.bin', naam)));
}

/**
 * Leerpunt #888: weigert de ankertoets alleen omdat het anker achterloopt? Waar: geen eigen gh, git of node in
 * `node_modules/.bin`, bij `merge` de modus `niet-kritiek` in het anker, `MERGE_FILES` wijken af van de merge-base met het
 * anker maar zijn gelijk aan die met origin/main, en origin/main is een andere commit dan het anker. Alleen voor de melding;
 * het geeft nooit iets vrij.
 * @param {string} root
 * @param {{ sha: string, read?: (rel: string) => string | null } | null} basis
 * @param {'merge' | 'kit'} [modus]
 */
export function ankerVerouderd(root, basis, modus = 'kit') {
  if (basis === null || eigenBinary(root)) return false;
  if (modus === 'merge' && !mergeMode(basis.read?.('.claude/gates.json') ?? '')) return false;
  const origin = gitText(root, ['rev-parse', '--verify', '--quiet', 'refs/remotes/origin/main^{commit}'])?.trim();
  if (origin === undefined || !/^[0-9a-f]{40}$/.test(origin) || origin === basis.sha) return false;
  return !unchangedFrom(root, basis.sha, MERGE_FILES) && unchangedFrom(root, origin, MERGE_FILES);
}

/**
 * `pnpm pr:merge` (ADR 0069 punt 4) en `pnpm pr:resolve` (ADR 0098) zonder prompt: modus `niet-kritiek` in het anker en de
 * toets van `trustedKitScript`. Zonder basis (null) is het antwoord nee.
 * @param {string} root
 * @param {ReturnType<typeof trustedBase>} [basis]
 */
export function trustedMerge(root, basis = trustedBase(root, undefined)) {
  return basis !== null && mergeMode(basis.read('.claude/gates.json') ?? '') && trustedKitScript(root, basis);
}

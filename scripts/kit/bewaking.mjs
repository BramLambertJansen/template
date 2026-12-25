// Visible safeguards (lesson #462, spec bewaking-zichtbaar): reports in a Claude Code session that the project hooks of
// .claude/settings.json do not run or the Bash sandbox does not shield, so a session does not claim them (R-WORK-23).
// Only built-in Node modules: feiten.mjs calls this before the toolchain check, also without node_modules.
import { accessSync, constants, statSync } from 'node:fs';
import path from 'node:path';
import { envValue } from '../../rails/hooks/lib/bilingual.mjs';
import { bestand, opslagmap } from '../../rails/hooks/lib/meting.mjs';
import { sessionFiles } from './metrics-files.mjs';

/** Window for the own metrics file; without a session id every session file counts, with a tight window (AC-2). */
const VENSTER_SESSIE_MS = 120_000;
const VENSTER_ELK_MS = 10_000;

/**
 * `fout` is the D23 error of `METING_DIR` and `METRICS_DIR` both set (english-conversion-expand/AC-44): it replaces the
 * reason of a missing storage map, because the metrics hook writes nothing then.
 * @param {{ inClaudeCode: boolean, recenteMeting: boolean, buitenWerkmapSchrijfbaar: boolean, map: string | null, ouder: string, fout?: string }} feiten
 * @returns {string | null}
 */
export function bewakingMelding({ inClaudeCode, recenteMeting, buitenWerkmapSchrijfbaar, map, ouder, fout }) {
  if (!inClaudeCode) return null;
  /** @type {string[]} */
  const delen = [];
  if (fout !== undefined) delen.push(`the metrics hook writes nothing: ${fout}`);
  else if (!recenteMeting)
    delen.push(
      `project hooks from .claude/settings.json do not run (no recent metrics found in ${map ?? '(no storage directory)'})`,
    );
  if (buitenWerkmapSchrijfbaar) delen.push(`the Bash sandbox does not shield (${ouder} is writable)`);
  if (delen.length === 0) return null;
  return (
    `⚠ safeguards inactive in this session: ${delen.join('; ')}. Role gate and workflow hooks stop ` +
    `nothing: do not claim them (R-WORK-23); destructive or copied commands only in the cage (R-TOOL-03). See docs/ENVIRONMENT.md.`
  );
}

/** Modification time in ms, or null when `stat` fails (broken link, no permissions). @param {string} pad */
function mtime(pad) {
  try {
    return statSync(pad).mtimeMs;
  } catch {
    return null;
  }
}

/** @param {string} pad @param {number} nu @param {number} venster */
function recent(pad, nu, venster) {
  const tijd = mtime(pad);
  return tijd !== null && nu - tijd <= venster;
}

/** Fails closed: no directory, an unreadable directory or no recent file is false (AC-3). @param {string | null} map @param {string | null} eigen @param {number} nu */
function recenteMetingIn(map, eigen, nu) {
  if (map === null) return false;
  if (eigen !== null) return recent(eigen, nu, VENSTER_SESSIE_MS);
  try {
    return sessionFiles(map).some((naam) => recent(path.join(map, naam), nu, VENSTER_ELK_MS));
  } catch {
    return false;
  }
}

/** @param {string} pad */
function schrijfbaar(pad) {
  try {
    accessSync(pad, constants.W_OK);
    return true;
  } catch {
    return false;
  }
}

/**
 * @param {string} root
 * @param {Record<string, string | undefined>} env
 * @param {number} nu ms since epoch
 * @returns {string | null}
 */
export function bewakingMeldingIn(root, env, nu) {
  const inClaudeCode = env['CLAUDECODE'] === '1';
  if (!inClaudeCode) return null;
  const map = opslagmap(root, env);
  const sessie = env['CLAUDE_CODE_SESSION_ID'];
  const eigen =
    map !== null && sessie !== undefined && sessie !== '' ? bestand({ session_id: sessie, cwd: root }, env) : null;
  const ouder = path.dirname(path.resolve(root));
  const gelezen = envValue('metricsEnv', 'METING_DIR', env);
  return bewakingMelding({
    inClaudeCode,
    recenteMeting: recenteMetingIn(map, eigen, nu),
    buitenWerkmapSchrijfbaar: schrijfbaar(ouder),
    map,
    ouder,
    ...('error' in gelezen ? { fout: gelezen.error } : {}),
  });
}

// Visible safeguards (lesson #462, spec bewaking-zichtbaar): reports in a Claude Code session that the project hooks of
// .claude/settings.json do not run or the Bash sandbox does not shield, so a session does not claim them (R-WORK-23).
// Only built-in Node modules: feiten.mjs calls this before the toolchain check, also without node_modules.
import { accessSync, constants, statSync } from 'node:fs';
import path from 'node:path';
import { envValue } from '../../rails/hooks/lib/bilingual.mjs';
import { metricsFile, storageDir } from '../../rails/hooks/lib/meting.mjs';
import { sessionFiles } from './metrics-files.mjs';

/** Window for the own metrics file; without a session id every session file counts, with a tight window (AC-2). */
const WINDOW_SESSION_MS = 120_000;
const WINDOW_EACH_MS = 10_000;

/**
 * `error` is the D23 error of `METING_DIR` and `METRICS_DIR` both set (english-conversion-expand/AC-44): it replaces the
 * reason of a missing storage map, because the metrics hook writes nothing then.
 * @param {{ inClaudeCode: boolean, recentMeasurement: boolean, outsideWorktreeWritable: boolean, map: string | null, parent: string, error?: string }} facts
 * @returns {string | null}
 */
export function monitorMessage({ inClaudeCode, recentMeasurement, outsideWorktreeWritable, map, parent, error }) {
  if (!inClaudeCode) return null;
  /** @type {string[]} */
  const parts = [];
  if (error !== undefined) parts.push(`the metrics hook writes nothing: ${error}`);
  else if (!recentMeasurement)
    parts.push(
      `project hooks from .claude/settings.json do not run (no recent metrics found in ${map ?? '(no storage directory)'})`,
    );
  if (outsideWorktreeWritable) parts.push(`the Bash sandbox does not shield (${parent} is writable)`);
  if (parts.length === 0) return null;
  return (
    `⚠ safeguards inactive in this session: ${parts.join('; ')}. Role gate and workflow hooks stop ` +
    `nothing: do not claim them (R-WORK-23); destructive or copied commands only in the cage (R-TOOL-03). See docs/ENVIRONMENT.md.`
  );
}

/** Modification time in ms, or null when `stat` fails (broken link, no permissions). @param {string} path */
function mtime(path) {
  try {
    return statSync(path).mtimeMs;
  } catch {
    return null;
  }
}

/** @param {string} path @param {number} now @param {number} window */
function recent(path, now, window) {
  const time = mtime(path);
  return time !== null && now - time <= window;
}

/** Fails closed: no directory, an unreadable directory or no recent file is false (AC-3). @param {string | null} map @param {string | null} own @param {number} now */
function recentMeasurementIn(map, own, now) {
  if (map === null) return false;
  if (own !== null) return recent(own, now, WINDOW_SESSION_MS);
  try {
    return sessionFiles(map).some((name) => recent(path.join(map, name), now, WINDOW_EACH_MS));
  } catch {
    return false;
  }
}

/** @param {string} path */
function writable(path) {
  try {
    accessSync(path, constants.W_OK);
    return true;
  } catch {
    return false;
  }
}

/**
 * @param {string} root
 * @param {Record<string, string | undefined>} env
 * @param {number} now ms since epoch
 * @returns {string | null}
 */
export function monitorMessageIn(root, env, now) {
  const inClaudeCode = env['CLAUDECODE'] === '1';
  if (!inClaudeCode) return null;
  const map = storageDir(root, env);
  const session = env['CLAUDE_CODE_SESSION_ID'];
  const own =
    map !== null && session !== undefined && session !== ''
      ? metricsFile({ session_id: session, cwd: root }, env)
      : null;
  const parent = path.dirname(path.resolve(root));
  const parsed = envValue('metricsEnv', 'METING_DIR', env);
  return monitorMessage({
    inClaudeCode,
    recentMeasurement: recentMeasurementIn(map, own, now),
    outsideWorktreeWritable: writable(parent),
    map,
    parent,
    ...('error' in parsed ? { error: parsed.error } : {}),
  });
}

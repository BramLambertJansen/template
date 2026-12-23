// Which files of the local metrics directory count (retro/AC-7, lesson #1622). The hooks name a file after the session id
// (rails/hooks/lib/meting.mjs `bestand`) and use `onbekend.jsonl` for an event without one. Claude Code always gives a
// session id, so that file holds test runs and calls by hand, never what a session did.
// Tested in test/scripts/metrics-files.test.ts.
import { readdirSync } from 'node:fs';

const NO_SESSION_FILE = 'onbekend.jsonl';

/** The names of all metrics files in code-unit order; null without the directory. @param {string | null} dir */
function allFiles(dir) {
  if (dir === null) return null;
  try {
    return readdirSync(dir)
      .filter((name) => name.endsWith('.jsonl'))
      .sort();
  } catch (error) {
    if (error instanceof Error && 'code' in error && (error.code === 'ENOENT' || error.code === 'ENOTDIR')) return null;
    throw error;
  }
}

/** The names of the session files in code-unit order; none without the directory. @param {string | null} dir */
export function sessionFiles(dir) {
  return (allFiles(dir) ?? []).filter((name) => name !== NO_SESSION_FILE);
}

/** Whether something was measured: the directory is there and holds more than the file without a session. @param {string | null} dir */
export function isMeasured(dir) {
  const names = allFiles(dir);
  return names !== null && !(names.length === 1 && names[0] === NO_SESSION_FILE);
}

// `run` of the workflow hooks (rails/hooks/werkstraat.mjs): one command, synchronous, result `{ code, output }`.
// Tested in test/hooks/werkstraat-afgebroken.test.ts and, via the entry script, test/hooks/werkstraat-startfout.test.ts.
import { spawnSync } from 'node:child_process';
import { checkEnv } from './check-env.mjs';

/**
 * An error of spawnSync is no red check with empty output: name it (lesson #720). "kon niet starten" only when the
 * process did not start (e.g. ENOENT: pnpm is missing); after a timeout or an exceeded maxBuffer it did run.
 * @param {Error} error
 * @param {string} command
 * @param {number | undefined} timeout
 */
function foutregel(error, command, timeout) {
  const code = 'code' in error ? String(error.code) : error.message;
  if (code === 'ETIMEDOUT') return `afgebroken na ${String(timeout)} ms: ${command}`;
  if (code === 'ENOBUFS') return `uitvoer te groot: ${command}`;
  return `kon niet starten: ${command} (${code})`;
}

/**
 * The `run` for one worktree: `(command, args, options) => { code, output }`.
 * @param {string} root
 * @returns {(command: string, args: readonly string[], options?: { timeout?: number, env?: Record<string, string> }) => { code: number, output: string }}
 */
export function createRun(root) {
  return (command, args, options = {}) => {
    const result = spawnSync(command, args, {
      cwd: root,
      encoding: 'utf8',
      env: checkEnv(process.env, options.env),
      timeout: options.timeout,
      maxBuffer: 32 * 1024 * 1024,
    });
    const output = `${result.stdout ?? ''}${result.stderr ?? ''}`;
    if (result.error !== undefined) {
      // The error line comes after the partial output (empty on a start error): of a red check the hook keeps only the
      // last lines (lastLines in werkstraat.mjs), so at the front it would drop off with a lot of output.
      const regel = foutregel(result.error, command, options.timeout);
      return { code: 1, output: output === '' ? regel : `${output.trimEnd()}\n${regel}` };
    }
    return { code: result.status ?? 1, output };
  };
}

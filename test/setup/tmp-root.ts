import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

// Lesson #396: tests make temporary directories with mkdtemp(tmpdir()) and do not always clean them up, so /tmp fills up.
// This globalSetup gives every test run one root directory of its own under the caller's tmpdir and points TMPDIR at it,
// before the workers start: workers and their child processes therefore make their directories under it. The teardown
// removes only that root directory, also when tests fail; the rest of /tmp stays untouched. Tested in
// test/setup/tmp-root.test.ts.
//
// Lesson #1622: a test that starts a hook would write into the real metrics directory, and the retro numbers would count
// it as work of the session. So METING_DIR points into the root directory too, and the teardown fails the run when a test
// wrote into the real directory anyway (a child process without METING_DIR that runs in this repo).

/** Claude Code names a session with a UUID; a metrics file with another name comes from a test or a call by hand. */
const SESSION_FILE = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\.jsonl$/;

/** `<git common dir>/agent-meting`, where the hooks write without METING_DIR; null without git or outside a repo. */
export function realMetricsDir(): string | null {
  try {
    const args = ['rev-parse', '--path-format=absolute', '--git-common-dir'];
    const common = execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    return path.join(common, 'agent-meting');
  } catch {
    return null;
  }
}

/** The size of every metrics file in `dir` that no session wrote; empty without the directory. */
function sizes(dir: string | null): Map<string, number> {
  if (dir === null) return new Map();
  try {
    const names = readdirSync(dir).filter((name) => name.endsWith('.jsonl') && !SESSION_FILE.test(name));
    return new Map(names.map((name) => [name, statSync(path.join(dir, name)).size]));
  } catch {
    return new Map();
  }
}

/** Starts the watch on `dir`; the returned check throws when a file that no session wrote is new or has grown. */
export function watchMetrics(dir: string | null): () => void {
  const before = sizes(dir);
  return () => {
    const written = [...sizes(dir)].filter(([name, size]) => size > (before.get(name) ?? 0)).map(([name]) => name);
    if (written.length === 0) return;
    throw new Error(
      `✗ a test wrote into the real metrics directory ${String(dir)}: ${written.sort().join(', ')}; keep METING_DIR in the environment of its child process (test/setup/tmp-root.ts, lesson #1622). A run in another worktree without this setup or a hook called by hand gives this too`,
    );
  };
}

function restore(name: string, value: string | undefined): void {
  if (value === undefined) Reflect.deleteProperty(process.env, name);
  else process.env[name] = value;
}

export default function setup(_project?: unknown, metricsDir: string | null = realMetricsDir()): () => void {
  const names = ['TMPDIR', 'METING_DIR', 'METRICS_DIR'];
  const previous = names.map((name): [string, string | undefined] => [name, process.env[name]]);
  const checkMetrics = watchMetrics(metricsDir);
  const root = mkdtempSync(path.join(tmpdir(), 'vitest-run-'));
  process.env['TMPDIR'] = root;
  process.env['METING_DIR'] = path.join(root, 'agent-meting');
  // Both names of the pair set is an error (english-conversion-expand/AC-44).
  Reflect.deleteProperty(process.env, 'METRICS_DIR');
  return () => {
    for (const [name, value] of previous) restore(name, value);
    rmSync(root, { recursive: true, force: true });
    checkMetrics();
  };
}

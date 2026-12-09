// PreToolUse hook "rolhek" (framework §8, ADR 0045), for Edit/Write/MultiEdit/NotebookEdit/Bash and mcp__* of every role.
// deny → exit 2 with the reason on stderr (Claude sees it); ask → the owner chooses; otherwise through, possibly with context.
// Fails closed: an internal error is exit 2 (a hook that crashes may let nothing through). What a text heuristic does not
// catch, only the review of the diff sees; on a protected path the path check of the merge script refuses (safety net,
// R-ROLE-10, ADR 0093).
import { readFileSync } from 'node:fs';
import { decide } from './lib/rolhek.mjs';
import { rolhekContext } from './lib/rolhek-context.mjs';
import { uitvoer } from './lib/rolhek-uitvoer.mjs';
import { payloadCwd, projectRoot } from './lib/root.mjs';

function main() {
  /** @type {unknown} */
  const payload = JSON.parse(readFileSync(0, 'utf8'));
  const cwd = payloadCwd(payload);
  // Not CLAUDE_PROJECT_DIR but the git root of cwd: see lib/root.mjs.
  const root = projectRoot(cwd);
  const decision = decide(payload, rolhekContext(root, cwd));
  const { exitCode, stdout, stderr } = uitvoer(decision);
  if (stderr !== '') process.stderr.write(stderr);
  if (stdout !== '') process.stdout.write(stdout);
  if (exitCode !== 0) process.exit(exitCode);
}

try {
  main();
} catch (error) {
  process.stderr.write(
    `rolhek: internal error, therefore refused: ${error instanceof Error ? error.message : String(error)}\n`,
  );
  process.exit(2);
}

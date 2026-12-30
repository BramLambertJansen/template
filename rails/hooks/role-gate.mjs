// PreToolUse hook "role gate" (framework §8, ADR 0045), for Edit/Write/MultiEdit/NotebookEdit/Bash and mcp__* of every role.
// deny → exit 2 with the reason on stderr (Claude sees it); ask → the owner chooses; otherwise through, possibly with context.
// Fails closed: an internal error is exit 2 (a hook that crashes may let nothing through). What a text heuristic does not
// catch, only the review of the diff sees; on a protected path the path check of the merge script refuses (safety net,
// R-ROLE-10, ADR 0093).
// Every deny is also recorded as a `Refusal` line per reason in the metrics file of the session (spec refusal-rule-id):
// only the rule id and the key, never the text. The recorder swallows every error and changes no verdict.
import { appendFileSync, mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { decide } from './lib/role-gate.mjs';
import { roleGateContext } from './lib/role-gate-context.mjs';
import { output } from './lib/role-gate-output.mjs';
import { metricsFile, refusalLine } from './lib/metrics.mjs';
import { ruleIdsOf } from './lib/refusal-rules.mjs';
import { payloadCwd, projectRoot } from './lib/root.mjs';

/**
 * One `Refusal` line per rule id in the metrics file of the session; nothing without ids or without a storage directory.
 * @param {unknown} payload
 * @param {readonly string[]} ids
 */
function recordRefusals(payload, ids) {
  try {
    const file = metricsFile(payload, process.env);
    if (file === null || ids.length === 0) return;
    const now = new Date();
    mkdirSync(path.dirname(file), { recursive: true });
    appendFileSync(file, ids.map((id) => `${JSON.stringify(refusalLine(payload, id, now))}\n`).join(''));
  } catch {
    // The record never changes the verdict.
  }
}

/** The payload as soon as it is read, so that the internal-error path can record too. @type {{ payload: unknown }} */
const read = { payload: undefined };

function main() {
  /** @type {unknown} */
  const payload = JSON.parse(readFileSync(0, 'utf8'));
  read.payload = payload;
  const cwd = payloadCwd(payload);
  // Not CLAUDE_PROJECT_DIR but the git root of cwd: see lib/root.mjs.
  const root = projectRoot(cwd);
  const decision = decide(payload, roleGateContext(root, cwd));
  const { exitCode, stdout, stderr } = output(decision);
  if (exitCode !== 0) recordRefusals(payload, ruleIdsOf(decision));
  if (stderr !== '') process.stderr.write(stderr);
  if (stdout !== '') process.stdout.write(stdout);
  if (exitCode !== 0) process.exit(exitCode);
}

try {
  main();
} catch (error) {
  if (read.payload !== undefined) recordRefusals(read.payload, ['internal-error']);
  process.stderr.write(
    `role gate: internal error, so refused: ${error instanceof Error ? error.message : String(error)}\n`,
  );
  process.exit(2);
}

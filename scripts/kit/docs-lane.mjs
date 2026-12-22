// The classifier of the docs-only CI lane (spec docs-lane, ADR 0122): is every changed path of the PR a document that no
// slow job, image or test half of the copy depends on? Writes lane=docs or lane=full to GITHUB_OUTPUT.
//   node scripts/kit/docs-lane.mjs    in the job docs-lane, with EVENT = the name of the event
// It fails closed: whatever is not surely a document is `full`, and an error writes no lane, which turns the summarising
// jobs in ci.yml red. No dependencies: the job installs none.
import { spawnSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { vergelijkingsbasis } from './basis.mjs';

/** @typedef {{ path: string, oldMode: string, newMode: string }} Change */
/** @typedef {{ lane: 'docs' | 'full', line: string }} Verdict */

// A docs PR that grows the factory has to raise the budget; only gate:fast reads it, and that runs whole in both lanes.
const BUDGET = '.kit/budget.json';
// Checks and tests execute what is written here, such as the commands in recepten.md.
const EXECUTED = 'docs/operations/';
// A normal file, or no file on that side (new or deleted). Not a symlink, an executable file or a submodule.
const PLAIN = new Set(['100644', '000000']);

/** @param {string} reason @returns {Verdict} */
const full = (reason) => ({ lane: 'full', line: `docs-lane: full (${reason})` });

/** @param {string} path */
const isDocument = (path) => path.startsWith('docs/') && path.endsWith('.md') && !path.startsWith(EXECUTED);

/** @param {readonly Change[]} changes @returns {Verdict} */
export function classify(changes) {
  if (changes.length === 0) return full('no changed files');
  const other = changes.find(
    ({ path, oldMode, newMode }) =>
      !(isDocument(path) || path === BUDGET) || !PLAIN.has(oldMode) || !PLAIN.has(newMode),
  );
  // Quoted: a line break in a file name must not start a workflow command in the log.
  if (other) return full(`${JSON.stringify(other.path)} is not a docs-only change`);
  if (!changes.some(({ path }) => isDocument(path))) return full(`only ${BUDGET} changed`);
  return { lane: 'docs', line: `docs-lane: docs (${String(changes.length)} changed files, all documents)` };
}

/**
 * The changes between the base and HEAD. `--no-renames`: a rename counts as a deleted and a new path.
 * @param {string} root @param {string} base @returns {Change[]}
 */
function changesSince(root, base) {
  const args = ['diff', '--raw', '--no-renames', '--ignore-submodules=none', '-z', base, 'HEAD'];
  const git = spawnSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
  if (git.status !== 0) throw new Error(`git diff failed: ${git.error?.message ?? git.stderr.trim()}`);
  // Per change two fields: `:<old mode> <new mode> <old sha> <new sha> <status>` and the path.
  const fields = git.stdout.split('\0').slice(0, -1);
  /** @type {Change[]} */
  const changes = [];
  for (let i = 0; i < fields.length; i += 2) {
    const [, oldMode, newMode] = /^:(\d{6}) (\d{6}) [0-9a-f]+ [0-9a-f]+ [A-Z]\d*$/.exec(fields[i] ?? '') ?? [];
    const path = fields[i + 1];
    if (!oldMode || !newMode || !path) throw new Error(`git diff: unknown line ${JSON.stringify(fields[i])}`);
    changes.push({ path, oldMode, newMode });
  }
  return changes;
}

/** @param {string} root @param {string | undefined} event @returns {Verdict} */
function decide(root, event) {
  if (event !== 'pull_request') return full('not a pull request');
  const { basis, fout } = vergelijkingsbasis(root);
  if (basis === null) return full(fout ?? 'no base: the first commit has nothing to compare with');
  return classify(changesSince(root, basis));
}

if (import.meta.main) {
  try {
    const output = process.env['GITHUB_OUTPUT'];
    if (!output) throw new Error('GITHUB_OUTPUT is missing');
    const { lane, line } = decide(process.cwd(), process.env['EVENT']);
    process.stdout.write(`${line}\n`);
    const summary = process.env['GITHUB_STEP_SUMMARY'];
    if (summary) appendFileSync(summary, `${line}\n`);
    appendFileSync(output, `lane=${lane}\n`);
  } catch (error) {
    process.stderr.write(`✗ docs-lane: ${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  }
}

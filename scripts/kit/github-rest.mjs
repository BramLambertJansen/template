// Shared helper of the GitHub kit scripts (spec github-route, ADR 0120): `gh api` REST calls, the file rules for a title or
// body file, and the one output line. Imports only `node:`, `scripts/` and `rails/`: those are under the anchor check.

/** A refusal (exit 1): the message is the whole output line. */
export class Refusal extends Error {}

/** An error from GitHub (exit 2). `status` is the HTTP status, or `timeout`. */
export class GitHubError extends Error {
  /** @param {{ status: number | string, method: string, template: string }} call */
  constructor({ status, method, template }) {
    super(`GitHub ${String(status)} on ${method} ${template}`);
    this.status = status;
  }
}

/**
 * One `gh api` call without retry. `template` is the path with `{name}` parts, filled percent-encoded from `params`
 * (`repo` as it is); `query` goes as `-X GET -f key=value`, `body` as JSON on `--input -`. Returns the parsed JSON.
 * @param {{ method: 'GET' | 'POST', template: string, params: Record<string, string>, jq: string,
 *   query?: Record<string, string>, body?: Record<string, unknown>, timeoutMs?: number }} call
 * @returns {unknown}
 */
export function call(call) {
  throw new Error(`not implemented: ${call.template}`);
}

/**
 * The content of a title or body file under the file rules, read once. Breaking a rule is a `Refusal`.
 * @param {{ root: string, file: string, kind: 'title' | 'body', script: string }} input
 * @returns {string}
 */
export function readInput(input) {
  throw new Error(`not implemented: ${input.file}`);
}

/**
 * Runs `main` and writes exactly one line of at most 512 bytes: its result on stdout (exit 0), a refusal (exit 1) or an
 * error (exit 2) on stderr.
 * @param {string} script @param {() => string} main
 */
export function run(script, main) {
  main();
  throw new Error(`not implemented: ${script}`);
}

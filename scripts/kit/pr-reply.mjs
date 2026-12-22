// `pnpm pr:reply <nr> <id> <body-file>` (spec github-route, ADR 0120): answers the thread of a bot's root review comment
// through REST, the same locally and in the cloud. It resolves nothing: `pnpm pr:merge` checks the threads. Runs outside the
// sandbox under the anchor check of the role gate.
import { run } from './github-rest.mjs';

const SCRIPT = 'pr:reply';

/** @param {readonly string[]} args @returns {string} */
export function reply(args) {
  throw new Error(`not implemented (${String(args.length)})`);
}

if (import.meta.main) run(SCRIPT, () => reply(process.argv.slice(2)));

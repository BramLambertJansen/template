// `pnpm pr:create <title-file> <body-file> [<branch>]` (spec github-route, ADR 0120): opens a PR on `main` through REST, the
// same locally and in the cloud. Runs outside the sandbox under the anchor check of the role gate.
import { run } from './github-rest.mjs';

/** @param {readonly string[]} args @returns {string} */
export function create(args) {
  throw new Error(`not implemented: ${String(args.length)}`);
}

if (import.meta.main) run('pr:create', () => create(process.argv.slice(2)));

// `pnpm pr:snapshot <nr>` (owner decision, floor change; ADR 0119, anchor check like `pnpm pr:log`): the cloud route for the
// generated schema files without docker. It does what `pnpm db:generate --from-pr <nr>` does (scripts/kit/snapshot-from-ci.mjs):
// reads the red check:snapshot job log of the PR, checks the sha256 and writes only db/schema.snapshot.sql,
// src/api/db/schema.ts and src/core/api/db/schema.ts. `pnpm db:generate` itself starts docker and keeps asking; this script starts nothing.
import { parseSnapshotArgs, fetchAndWrite } from './snapshot-from-ci.mjs';

if (import.meta.main)
  try {
    fetchAndWrite(parseSnapshotArgs(process.argv.slice(2), 'pnpm pr:snapshot <number>'));
  } catch (error) {
    console.error(`✗ pr:snapshot: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }

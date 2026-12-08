import { readFileSync } from 'node:fs';
import path from 'node:path';

// Helper for the tests of spec cloud-netwerkvorm: the real list `sandbox.excludedCommands` from
// `.claude/settings.json`, as the role gate gets it as `ctx.netwerkvormen` (list of patterns, e.g.
// `git push origin HEAD`, `git commit *`) from the trusted base.
// Data, not tests; reads the file, so that a second list in a test can never deviate from the source.

function kind(waarde: unknown, sleutel: string): unknown {
  if (typeof waarde !== 'object' || waarde === null) return undefined;
  return Object.entries(waarde).find(([naam]) => naam === sleutel)?.[1];
}

/** `sandbox.excludedCommands` from the text of a settings file; empty when the key is missing. */
export function netwerkvormenUit(tekst: string): string[] {
  const ruw: unknown = JSON.parse(tekst);
  const lijst = kind(kind(ruw, 'sandbox'), 'excludedCommands');
  return Array.isArray(lijst) ? lijst.filter((regel): regel is string => typeof regel === 'string') : [];
}

/** The real list of this repo. */
export function echteNetwerkvormen(): string[] {
  return netwerkvormenUit(readFileSync(path.resolve(import.meta.dirname, '../../.claude/settings.json'), 'utf8'));
}

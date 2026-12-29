import { readFileSync } from 'node:fs';
import path from 'node:path';

// Helper for the tests of spec cloud-netwerkvorm: the real list `sandbox.excludedCommands` from
// `.claude/settings.json`, as the role gate gets it as `ctx.netwerkvormen` (list of patterns, e.g.
// `git push origin HEAD`, `git commit *`) from the trusted base.
// Data, not tests; reads the file, so that a second list in a test can never deviate from the source.

function kind(value: unknown, key: string): unknown {
  if (typeof value !== 'object' || value === null) return undefined;
  return Object.entries(value).find(([name]) => name === key)?.[1];
}

/** `sandbox.excludedCommands` from the text of a settings file; empty when the key is missing. */
export function networkFormsFrom(text: string): string[] {
  const raw: unknown = JSON.parse(text);
  const list = kind(kind(raw, 'sandbox'), 'excludedCommands');
  return Array.isArray(list) ? list.filter((line): line is string => typeof line === 'string') : [];
}

/** The real list of this repo. */
export function realNetworkForms(): string[] {
  return networkFormsFrom(readFileSync(path.resolve(import.meta.dirname, '../../.claude/settings.json'), 'utf8'));
}

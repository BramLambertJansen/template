// Resolves the rulebook id that a test reads (spec english-conversion-expand, AC-30). A test names the id in the form
// it was written in; the rulebook defines it under the old or the new prefix, depending on the state of the `rid-prefix`
// entry of .kit/rename-map.json. Resolving through the map means the R-id rename PR changes no test.
import { readFileSync } from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '../..');

export interface PrefixEntry {
  kind: string;
  old: string;
  new: string;
  state: string;
}

const ID = /^R-([A-Z]+)-(.+)$/;

/** The ids the rulebook text defines: an id that starts a line, after a list marker or bold marks. */
function definitions(rulebook: string): Set<string> {
  const found = [...rulebook.matchAll(/^\s*(?:[-*]\s+)?(?:\*\*)?(R-[A-Z]+-\d+[a-z]?)(?![\w-])/gm)];
  return new Set(found.map((match) => match[1] ?? ''));
}

/** The id in the form the rulebook defines it; an id the rulebook does not define in either form comes back unchanged. */
export function resolveRuleId(id: string, rulebook: string, entries: readonly PrefixEntry[]): string {
  const defined = definitions(rulebook);
  if (defined.has(id)) return id;
  const parts = ID.exec(id);
  if (parts === null) return id;
  const [, prefix = '', rest = ''] = parts;
  const entry = entries.find((item) => item.kind === 'rid-prefix' && (item.old === prefix || item.new === prefix));
  if (entry === undefined) return id;
  const other = `R-${entry.old === prefix ? entry.new : entry.old}-${rest}`;
  return defined.has(other) ? other : id;
}

/** `resolveRuleId` against the rulebook and the rename map of this repository. */
export function ruleId(id: string): string {
  const rulebook = readFileSync(path.join(ROOT, 'docs/framework.md'), 'utf8');
  const parsed: unknown = JSON.parse(readFileSync(path.join(ROOT, '.kit/rename-map.json'), 'utf8'));
  const entries =
    typeof parsed === 'object' && parsed !== null && 'entries' in parsed && Array.isArray(parsed.entries)
      ? parsed.entries
      : [];
  return resolveRuleId(
    id,
    rulebook,
    entries.filter((entry): entry is PrefixEntry => typeof entry === 'object' && entry !== null && 'kind' in entry),
  );
}

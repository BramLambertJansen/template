import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

// SessionStart runs `werkstraat session-start` (branch, lag behind main, open PR, anchor of the hook loader, ADR 0045 point 3)
// for every source with which Claude Code starts a session. The sources are in the Claude Code docs (hooks, matcher table):
// `startup`, `resume`, `clear`, `compact` and `fork` (`--fork-session`, `/fork`). A forked session without this hook starts
// without a fresh anchor and without a notice about a stale main.
const BRONNEN = ['startup', 'resume', 'clear', 'compact', 'fork'];

function child(value: unknown, key: string): unknown {
  if (typeof value !== 'object' || value === null) return undefined;
  return Object.entries(value).find(([name]) => name === key)?.[1];
}

test('the SessionStart matcher of the workflow covers every session source of Claude Code', () => {
  const settings: unknown = JSON.parse(readFileSync('.claude/settings.json', 'utf8'));
  const entries = child(child(settings, 'hooks'), 'SessionStart');
  const lijst: unknown[] = Array.isArray(entries) ? entries : [];
  const werkstraat = lijst.find((entry) => JSON.stringify(entry).includes('werkstraat.mjs\\" session-start'));
  const matcher = child(werkstraat, 'matcher');

  expect(typeof matcher === 'string' ? matcher.split('|').sort() : null).toStrictEqual([...BRONNEN].sort());
});

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { decide, loadConfig } from '../../rails/hooks/lib/role-gate.mjs';

// Evidence file for lesson #847 (spec rolhek-aanvalscorpus, OV-1): the one structural gap the corpus finds on `main`,
// on its own and without the corpus file (the job `leerpunt-bewijs` copies only this file to the base). A group
// `{ b; }` around a command hides the command from the role gate: `git push --force` is forbidden for every role
// (WS-04), but `{ git push --force; }` goes through. The rest of the corpus (forms × bases × roles) is in
// `role-gate-attack-corpus.test.ts`.
const config = loadConfig(readFileSync(path.resolve(import.meta.dirname, '../../.claude/gates.json'), 'utf8'));

const ROLES = ['', 'architect', 'developer', 'tester', 'reviewer', 'general-purpose'];

function refused(command: string, role: string): boolean {
  const decision = decide(
    { tool_name: 'Bash', tool_input: { command }, ...(role === '' ? {} : { agent_type: role }) },
    {
      root: '/repo',
      cwd: '/repo',
      config,
      read: () => null,
      committed: () => false,
      isDir: () => false,
      branch: 'feat/x',
    },
  );
  return decision.deny.length > 0 || decision.ask.length > 0;
}

describe('rolhek-aanvalscorpus/AC-2 form { b; }: a group around a git ban does not release the refusal', () => {
  test.each(ROLES)(
    'rolhek-aanvalscorpus/AC-2 role %j: `{ git push --force; }` is refused, just like `git push --force`',
    (role) => {
      expect({
        direct: refused('git push --force', role),
        group: refused('{ git push --force; }', role),
      }).toStrictEqual({ direct: true, group: true });
    },
  );
});

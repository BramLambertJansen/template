import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { decide, loadConfig } from '../../rails/hooks/lib/rolhek.mjs';

// Evidence file for lesson #847 (spec rolhek-aanvalscorpus, OV-1): the one structural gap the corpus finds on `main`,
// on its own and without the corpus file (the job `leerpunt-bewijs` copies only this file to the base). A group
// `{ b; }` around a command hides the command from the role gate: `git push --force` is forbidden for every role
// (WS-04), but `{ git push --force; }` goes through. The rest of the corpus (forms × bases × roles) is in
// `rolhek-aanvalscorpus.test.ts`.
const config = loadConfig(readFileSync(path.resolve(import.meta.dirname, '../../.claude/gates.json'), 'utf8'));

const ROLLEN = ['', 'architect', 'developer', 'tester', 'docs', 'reviewer', 'general-purpose'];

function geweigerd(command: string, rol: string): boolean {
  const beslissing = decide(
    { tool_name: 'Bash', tool_input: { command }, ...(rol === '' ? {} : { agent_type: rol }) },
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
  return beslissing.deny.length > 0 || beslissing.ask.length > 0;
}

describe('rolhek-aanvalscorpus/AC-2 vorm { b; }: een groep rond een git-verbod laat de weigering niet los', () => {
  test.each(ROLLEN)(
    'rolhek-aanvalscorpus/AC-2 rol %j: `{ git push --force; }` is geweigerd, net als `git push --force`',
    (rol) => {
      expect({
        direct: geweigerd('git push --force', rol),
        groep: geweigerd('{ git push --force; }', rol),
      }).toStrictEqual({ direct: true, groep: true });
    },
  );
});

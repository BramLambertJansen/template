// Spec retro AC-13: the search and the retro run outside the sandbox without a role-gate change. `decide` with the real
// patterns of `.claude/settings.json` and the gates of this repository.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, test } from 'vitest';
import { decide, loadConfig } from '../../rails/hooks/lib/rolhek.mjs';
import { echteNetwerkvormen } from './netwerkvormen-kit.ts';

const config = loadConfig(readFileSync(path.resolve(import.meta.dirname, '../../.claude/gates.json'), 'utf8'));
const PATTERNS = ['node scripts/kit/signal-search.mjs *', 'node scripts/kit/retro.mjs *'];

function gate(command: string, agent?: string): { deny: string; ask: string } {
  const ctx = {
    root: '/repo',
    cwd: '/repo',
    config,
    read: () => null,
    committed: () => false,
    isDir: () => false,
    branch: 'feat/x',
    netwerkvormen: echteNetwerkvormen(),
  };
  const payload = { tool_name: 'Bash', tool_input: { command }, ...(agent === undefined ? {} : { agent_type: agent }) };
  const decision = decide(payload, ctx);
  return { deny: decision.deny.join('\n'), ask: decision.ask.join('\n') };
}

const searchFor = (name: string) => `node scripts/kit/signal-search.mjs ${name}`;
const RETRO = 'node scripts/kit/retro.mjs --branch feat/x';

// Every case below is about the two excluded commands: without the patterns it proves nothing.
beforeEach(() => {
  expect(echteNetwerkvormen()).toEqual(expect.arrayContaining(PATTERNS));
});

describe('signal-search and retro at the role gate', () => {
  test.each([
    searchFor('R-SEC-09'),
    searchFor('kit-script'),
    searchFor('"git push origin"'),
    searchFor('pr+merge'),
    searchFor('pr+review'),
    searchFor('issue+leerpunt'),
    searchFor('"scripts/kit/retro.mjs empty table"'),
    RETRO,
  ])('retro/AC-13: the main session gets no refusal and no question for %s', (command) => {
    expect(gate(command)).toStrictEqual({ deny: '', ask: '' });
  });

  test.each(['"gh pr merge"', '"gh pr+merge"', '"gh pr review"', '"pnpm pr:merge"', 'pr:log'])(
    'retro/AC-13: the name %s stays refused',
    (name) => {
      expect(gate(searchFor(name)).deny).not.toBe('');
    },
  );

  test.each(
    [searchFor('R-SEC-09'), RETRO].flatMap((command) => [
      `${command} | head -3`,
      `${command} && echo x`,
      `METING_GH=x ${command}`,
    ]),
  )('retro/AC-13: %s is refused as a network form', (command) => {
    expect(gate(command).deny).toContain('Network form');
  });

  test('retro/AC-13: another node script in a pipe is not touched', () => {
    expect(gate('node scripts/kit/feiten.mjs gates | head -3')).toStrictEqual({ deny: '', ask: '' });
  });

  test('retro/AC-13: the developer may search', () => {
    expect(gate(searchFor('R-SEC-09'), 'developer')).toStrictEqual({ deny: '', ask: '' });
  });

  test.each([searchFor('R-SEC-09'), RETRO])('retro/AC-13: the reviewer is refused %s', (command) => {
    expect(gate(command, 'reviewer').deny).not.toBe('');
  });
});

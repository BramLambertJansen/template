// Lesson #899: `pnpm meting --trend` runs in the cloud inside the sandbox and does not reach the token proxy;
// `pnpm meting *` belongs in excludedCommands.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { decide, loadConfig } from '../../rails/hooks/lib/rolhek.mjs';
import { echteNetwerkvormen } from './netwerkvormen-kit.ts';

const config = loadConfig(readFileSync(path.resolve(import.meta.dirname, '../../.claude/gates.json'), 'utf8'));

function beslis(command: string): { deny: string; ask: string } {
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
  const decision = decide({ tool_name: 'Bash', tool_input: { command } }, ctx);
  return { deny: decision.deny.join('\n'), ask: decision.ask.join('\n') };
}

describe('meting-netwerkvorm lesson #899', () => {
  test('meting-netwerkvorm: excludedCommands contains pnpm meting *', () => {
    expect(echteNetwerkvormen()).toContain('pnpm meting *');
  });

  test.each(['pnpm meting --trend', 'pnpm meting --pr-tabel --branch feat/x', 'pnpm meting', 'pnpm meting --json'])(
    'meting-netwerkvorm: a single command gives no network-form deny (%s)',
    (command) => {
      const uitslag = beslis(command);
      expect(`${uitslag.deny}\n${uitslag.ask}`).not.toContain('Network form');
    },
  );

  test.each(['pnpm meting --trend | tail -3', 'pnpm meting --trend && echo x'])(
    'meting-netwerkvorm: a compound command gives a network-form deny with pnpm meting … (%s)',
    (command) => {
      const { deny } = beslis(command);
      expect(deny).toContain('Network form');
      expect(deny).toContain('pnpm meting …');
    },
  );
});

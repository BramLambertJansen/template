// Lesson #899: `pnpm metrics --trend` runs in the cloud inside the sandbox and does not reach the token proxy;
// `pnpm metrics *` belongs in excludedCommands.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { decide, loadConfig } from '../../rails/hooks/lib/role-gate.mjs';
import { realNetworkForms } from './network-forms-kit.ts';

const config = loadConfig(readFileSync(path.resolve(import.meta.dirname, '../../.claude/gates.json'), 'utf8'));

function verdictOf(command: string): { deny: string; ask: string } {
  const ctx = {
    root: '/repo',
    cwd: '/repo',
    config,
    read: () => null,
    committed: () => false,
    isDir: () => false,
    branch: 'feat/x',
    networkForms: realNetworkForms(),
  };
  const decision = decide({ tool_name: 'Bash', tool_input: { command } }, ctx);
  return { deny: decision.deny.join('\n'), ask: decision.ask.join('\n') };
}

describe('meting-netwerkvorm lesson #899', () => {
  test('meting-netwerkvorm: excludedCommands contains pnpm metrics *', () => {
    expect(realNetworkForms()).toContain('pnpm metrics *');
  });

  test.each(['pnpm metrics --trend', 'pnpm metrics --pr-tabel --branch feat/x', 'pnpm metrics', 'pnpm metrics --json'])(
    'meting-netwerkvorm: a single command gives no network-form deny (%s)',
    (command) => {
      const result = verdictOf(command);
      expect(`${result.deny}\n${result.ask}`).not.toContain('Network form');
    },
  );

  test.each(['pnpm metrics --trend | tail -3', 'pnpm metrics --trend && echo x'])(
    'meting-netwerkvorm: a compound command gives a network-form deny with pnpm metrics … (%s)',
    (command) => {
      const { deny } = verdictOf(command);
      expect(deny).toContain('Network form');
      expect(deny).toContain('pnpm metrics …');
    },
  );
});

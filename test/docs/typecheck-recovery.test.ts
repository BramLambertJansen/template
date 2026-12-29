import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

const pkg: unknown = JSON.parse(readFileSync('package.json', 'utf8'));
const scripts: Record<string, unknown> =
  typeof pkg === 'object' && pkg !== null && 'scripts' in pkg && typeof pkg.scripts === 'object' && pkg.scripts !== null
    ? { ...pkg.scripts }
    : {};

test('the recovery command without pnpm keeps the arguments of the typecheck script', () => {
  const typecheck = scripts['typecheck'];
  if (typeof typecheck !== 'string' || !/^tsc(?=\s|$)/.test(typecheck)) {
    throw new Error('Expected a direct tsc command in package.json scripts.typecheck');
  }
  const repairCommand = typecheck.replace(/^tsc/, 'node node_modules/typescript/bin/tsc');
  const runbook = readFileSync('docs/operations/agent-walkthrough.md', 'utf8');
  const blocks = runbook.matchAll(/^ {0,3}```(?:bash|sh)[ \t]*\r?\n([\s\S]*?)^ {0,3}```[ \t]*\r?$/gm);
  const lines = Array.from(blocks).flatMap(([, block = '']) => block.split(/\r?\n/).map((line) => line.trim()));

  expect(lines).toContain(repairCommand);
});

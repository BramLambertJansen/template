import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { expect, test } from 'vitest';

// Spec ui-weergave-basis AC-16: `facts.mjs components` names Avatar, Image and StatTile as public with their source
// and finite variants. The e2e tests the Componentenindex; this one tests the facts output itself.
const ROOT = path.join(import.meta.dirname, '../..');

function componentLine(stdout: string, name: string): string {
  const lines = stdout.split('\n').filter((line) => line.startsWith(`- ${name} · `));
  expect(lines, `exactly one line for ${name}`).toHaveLength(1);
  return lines[0] ?? '';
}

test('ui-weergave-basis/AC-16: facts components shows Avatar, Image and StatTile with variants', () => {
  const result = spawnSync(process.execPath, ['scripts/kit/facts.mjs', 'components'], {
    cwd: ROOT,
    encoding: 'utf8',
  });
  expect(result.status, result.stderr).toBe(0);
  expect(componentLine(result.stdout, 'Avatar')).toBe('- Avatar · public · src/core/web/ui/avatar.tsx · size=lg|md|sm');
  expect(componentLine(result.stdout, 'Image')).toBe(
    '- Image · public · src/core/web/ui/image.tsx · ratio=portrait|square|video',
  );
  expect(componentLine(result.stdout, 'StatTile')).toBe(
    '- StatTile · public · src/core/web/ui/stat-tile.tsx · look=heavy|plain',
  );
});

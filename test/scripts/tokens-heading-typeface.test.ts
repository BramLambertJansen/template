import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { expect, test } from 'vitest';

// Spec app-thema, part D: the heading typeface has no class (a base rule of index.css reads it), and the token list of
// `scripts/tokens.mjs` (as `facts.mjs tokens` shows it) names it all the same.
const root = path.join(import.meta.dirname, '../..');

test('app-thema: scripts/tokens.mjs --json lists --font-family-heading under typography, without a class', () => {
  const result = spawnSync(process.execPath, ['scripts/tokens.mjs', '--json'], { cwd: root, encoding: 'utf8' });
  expect(JSON.parse(result.stdout)).toHaveProperty(
    'tokens.typography',
    expect.arrayContaining([
      expect.objectContaining({ token: '--font-family-heading', classes: [], light: 'initial' }),
    ]),
  );
});

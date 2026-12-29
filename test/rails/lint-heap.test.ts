import { readFile } from 'node:fs/promises';
import { describe, expect, test } from 'vitest';
import { z } from 'zod';

// ESLint with typed rules peaks above the default heap of Node (measured 19 November 2026: 2379 MB against a limit
// of 2144 MB in a cloud session). So lint and lint:prune give ESLint itself a larger heap, as a flag
// of node and not via NODE_OPTIONS: that way it applies only to ESLint, the user's NODE_OPTIONS stays in place and
// it also works in a shell without inline env assignment.
const ESLINT = 'node --max-old-space-size=4096 node_modules/eslint/bin/eslint.js .';

async function scripts() {
  const packageName = z
    .object({ scripts: z.record(z.string(), z.string()) })
    .parse(JSON.parse(await readFile('package.json', 'utf8')));
  return packageName.scripts;
}

describe('heap of ESLint in package.json', () => {
  test('lint runs ESLint with a heap of 4096 MB', async () => {
    expect((await scripts())['lint']).toBe(`${ESLINT} --max-warnings 0`);
  });

  test('lint:prune runs ESLint with the same heap', async () => {
    expect((await scripts())['lint:prune']).toBe(`${ESLINT} --prune-suppressions`);
  });
});

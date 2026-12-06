import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { meContract } from '../../src/shared/contracts/me.ts';

test('het rollenrecept noemt de vereiste permissie voor inloggen via de webapp', () => {
  const guide = readFileSync('docs/gouden-pad.md', 'utf8');
  // CHANGED (english-conversion-docs/AC-22): the golden path is English; the heading and the bold step label follow it.
  const recipe = guide.split('## Adding or removing a role')[1]?.split('\n## ')[0]; // CHANGED (english-conversion-docs/AC-22)
  const permissions = recipe?.split('**Permissions**')[1]?.split('\n4.')[0]; // CHANGED (english-conversion-docs/AC-22)
  expect(permissions).toContain(meContract.permission);
  expect(permissions).toMatch(/web ?app/i); // CHANGED (english-conversion-docs/AC-22): "web app" in English
});

// Spec kit-update, "The shared files": a script that both sides added counts as changed by both only when the commands
// differ (kit-plan-shared.test.ts holds that side).
import { expect, test } from 'vitest';
import * as fx from './check-kit-fixture.ts';
import * as kp from './kit-plan-fixture.ts';
import { base, shared } from './kit-plan-fixture.ts';

const added = fx.plain({ ...kp.PACKAGE, scripts: { ...kp.PACKAGE.scripts, report: 'node report.mjs' } });

test('kit-update/AC-32: a script that both added with the same command is no block, and nothing changes', () => {
  const next = { ...base(), 'package.json': shared(added.replace('"4.6.7"', '"4.7.0"')) };
  const app = { 'package.json': added };

  expect(kp.merged('package.json', { old: base(), next, app })).toStrictEqual({
    text: added.replace('"4.6.7"', '"4.7.0"'),
    notes: [],
    blocks: [],
  });
});

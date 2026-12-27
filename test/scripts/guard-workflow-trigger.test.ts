import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from 'vitest';
import { expectAbsent } from '../support/absence.ts';

// The events of guard.yml (compacte-kennisbasis-rails/AC-14). Without `synchronize` the required check `check-core`
// would keep the result of an older commit of the PR; a label event would let a label start it.
const WORKFLOW = readFileSync(path.join(import.meta.dirname, '../../.github/workflows/guard.yml'), 'utf8');

test('compacte-kennisbasis-rails/AC-14: guard.yml runs when a PR is opened, reopened, updated or marked ready, and on no other event', () => {
  // The whole block below `on:`, up to the next key at the start of a line: a second event would stand in it.
  const block = /^on:\n((?: .*\n|\n)*)(?=\S)/m.exec(WORKFLOW)?.[1]?.trimEnd().split('\n');
  expect(block).toStrictEqual([
    '  pull_request_target:',
    '    types: [opened, reopened, synchronize, ready_for_review]',
  ]);
});

test('compacte-kennisbasis-rails/AC-14: no condition skips the job check-core, and no label plays a part', () => {
  // A skipped job counts as passed for a required check, so a condition on the job would switch the guard off.
  expectAbsent(WORKFLOW, /^ {4}["']?if["']?:/m, {
    recognizes: ['    if: github.actor', '    "if": false', "    'if': false"],
    allows: ['        if: always()', '    name: check-core'],
  });
  expectAbsent(WORKFLOW, /label/i, { recognizes: ['labeled', 'pull_request.labels', 'gate-Label'] });
});

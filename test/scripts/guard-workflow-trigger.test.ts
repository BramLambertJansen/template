import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from 'vitest';

// The events of guard.yml (compacte-kennisbasis-rails/AC-14). Without `synchronize` the required check `check-core`
// would keep the result of an older commit of the PR; a label event would let a label start it.
const WORKFLOW = readFileSync(path.join(import.meta.dirname, '../../.github/workflows/guard.yml'), 'utf8');

test('compacte-kennisbasis-rails/AC-14: guard.yml runs when a PR is opened, reopened, updated or marked ready, and on no other event', () => {
  const types = /^ {2}pull_request_target:\n {4}types: \[([^\]]*)\]$/m.exec(WORKFLOW)?.[1] ?? '';
  expect(types.split(', ').toSorted()).toStrictEqual(['opened', 'ready_for_review', 'reopened', 'synchronize']);
});

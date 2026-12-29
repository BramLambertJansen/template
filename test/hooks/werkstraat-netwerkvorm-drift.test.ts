import { describe, expect, test } from 'vitest';
import { sessionStart } from '../../rails/hooks/lib/werkstraat.mjs';

// Evidence test of lesson #962 (spec rolhek-leerpunten/AC-7): `sessionStart` reports that the local `.claude/settings.json`
// (CLAUDE_PROJECT_DIR) differs from the anchor in `sandbox.excludedCommands`. This file imports only modules that exist on
// the base, so that there it fails on `toContain` and not on loading.
const ANCHOR = ['git commit *', 'git push origin HEAD'];
const MESSAGE = 'The local .claude/settings.json differs from main in sandbox.excludedCommands';

interface NetworkDeps {
  readonly anchor: readonly string[];
  readonly local: readonly string[] | undefined;
}

/** Fake deps as in test/hooks/werkstraat.test.ts; `netwerkvormen` is new and left out when it is `undefined`. */
function output(networkForms?: NetworkDeps): string {
  const base = {
    run: () => ({ code: 0, output: 'feat/x' }),
    changed: () => ['src/a.ts'],
    read: () => null,
  };
  // A variable of a wider type, so the new dep gives no excess-property error.
  const deps = networkForms === undefined ? base : { ...base, networkForms };
  return sessionStart(deps).stdout ?? '';
}

describe('rolhek-leerpunten/AC-7 sessionStart reports drift between the local settings and the anchor', () => {
  test('rolhek-leerpunten/AC-7 ticket row: the local list lacks git commit *, then the pattern is in the message', () => {
    const text = output({ anchor: ANCHOR, local: ['git push origin HEAD'] });

    expect(text).toContain(MESSAGE);
    expect(text).toContain('(missing: git commit *)');
    expect(text).toContain(
      'commit and push in the form the role gate requires then run in the sandbox. Owner: update the main checkout to main (spec rolhek-leerpunten/AC-7).',
    );
  });

  test('rolhek-leerpunten/AC-7 several missing patterns: in anchor order, separated by a comma and space', () => {
    const text = output({ anchor: ANCHOR, local: [] });

    expect(text).toContain('(missing: git commit *, git push origin HEAD)');
  });

  test('rolhek-leerpunten/AC-7 the message is a line of its own in the output', () => {
    const lines = output({ anchor: ANCHOR, local: ['git push origin HEAD'] }).split('\n');

    expect(lines.some((line) => line.startsWith(MESSAGE))).toBe(true);
  });

  test('rolhek-leerpunten/AC-7 regression: a complete local list gives no message', () => {
    expect(output({ anchor: ANCHOR, local: [...ANCHOR, 'gh api *'] })).not.toContain('differs from main');
  });

  test('rolhek-leerpunten/AC-7 regression: lokaal undefined (no CLAUDE_PROJECT_DIR) gives no message', () => {
    expect(output({ anchor: ANCHOR, local: undefined })).not.toContain('differs from main');
  });

  test('rolhek-leerpunten/AC-7 regression: without netwerkvormen in the deps no message', () => {
    const text = output();

    expect(text).toContain('Branch: feat/x');
    expect(text).not.toContain('differs from main');
  });
});

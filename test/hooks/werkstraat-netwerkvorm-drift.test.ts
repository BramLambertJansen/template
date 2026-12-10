import { describe, expect, test } from 'vitest';
import { sessionStart } from '../../rails/hooks/lib/werkstraat.mjs';

// Evidence test of lesson #962 (spec rolhek-leerpunten/AC-7): `sessionStart` reports that the local `.claude/settings.json`
// (CLAUDE_PROJECT_DIR) differs from the anchor in `sandbox.excludedCommands`. This file imports only modules that exist on
// the base, so that there it fails on `toContain` and not on loading.
const ANKER = ['git commit *', 'git push origin HEAD'];
const MELDING = 'The local .claude/settings.json differs from main in sandbox.excludedCommands';

interface NetwerkDeps {
  readonly anker: readonly string[];
  readonly lokaal: readonly string[] | undefined;
}

/** Fake deps as in test/hooks/werkstraat.test.ts; `netwerkvormen` is new and left out when it is `undefined`. */
function uitvoer(netwerkvormen?: NetwerkDeps): string {
  const basis = {
    run: () => ({ code: 0, output: 'feat/x' }),
    changed: () => ['src/a.ts'],
    read: () => null,
  };
  // A variable of a wider type, so the new dep gives no excess-property error.
  const deps = netwerkvormen === undefined ? basis : { ...basis, netwerkvormen };
  return sessionStart(deps).stdout ?? '';
}

describe('rolhek-leerpunten/AC-7 sessionStart reports drift between the local settings and the anchor', () => {
  test('rolhek-leerpunten/AC-7 ticket row: the local list lacks git commit *, then the pattern is in the message', () => {
    const tekst = uitvoer({ anker: ANKER, lokaal: ['git push origin HEAD'] });

    expect(tekst).toContain(MELDING);
    expect(tekst).toContain('(missing: git commit *)');
    expect(tekst).toContain(
      'commit and push in the form the role gate requires then run in the sandbox. Owner: update the main checkout to main (spec rolhek-leerpunten/AC-7).',
    );
  });

  test('rolhek-leerpunten/AC-7 several missing patterns: in anchor order, separated by a comma and space', () => {
    const tekst = uitvoer({ anker: ANKER, lokaal: [] });

    expect(tekst).toContain('(missing: git commit *, git push origin HEAD)');
  });

  test('rolhek-leerpunten/AC-7 the message is a line of its own in the output', () => {
    const regels = uitvoer({ anker: ANKER, lokaal: ['git push origin HEAD'] }).split('\n');

    expect(regels.some((regel) => regel.startsWith(MELDING))).toBe(true);
  });

  test('rolhek-leerpunten/AC-7 regression: a complete local list gives no message', () => {
    expect(uitvoer({ anker: ANKER, lokaal: [...ANKER, 'gh api *'] })).not.toContain('differs from main');
  });

  test('rolhek-leerpunten/AC-7 regression: lokaal undefined (no CLAUDE_PROJECT_DIR) gives no message', () => {
    expect(uitvoer({ anker: ANKER, lokaal: undefined })).not.toContain('differs from main');
  });

  test('rolhek-leerpunten/AC-7 regression: without netwerkvormen in the deps no message', () => {
    const tekst = uitvoer();

    expect(tekst).toContain('Branch: feat/x');
    expect(tekst).not.toContain('differs from main');
  });
});

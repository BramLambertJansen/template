import { describe, expect, test } from 'vitest';
import { builtReference } from '../../rails/hooks/lib/document-state.mjs';

// `builtReference` reads only the old forms `gebouwd # #<PR>` and `gebouwd # #<PR>; gevalideerd: <sha>` (ADR 0104: apps
// and history). MOVED (roadmap-removed, ADR 0134): these rows came from the test of check:roadmap, with the same inputs.
const SHA = 'a'.repeat(40);

const spec = (statusLine: string): string => `---\n${statusLine}\n---\n\n# Spec A\n\nA spec without a reference.\n`;

describe('builtReference reads the old build evidence', () => {
  test.each([
    [`status: gebouwd # #130; gevalideerd: ${SHA}`, { pr: 130, sha: SHA }],
    ['status: gebouwd # #130', { pr: 130 }],
    ['status: gebouwd # test/rails/x.test.ts', null],
    ['status: gebouwd # db/tests/x.sql', null],
    ['status: gebouwd # `pnpm test:unit`', null],
    ['status: gebouwd # gebouwd in PR #51', null],
    ['status: gebouwd', null],
    [`status: gebouwd # #130; gevalideerd: ${'a'.repeat(39)}`, null],
  ])('%s', (line, expected) => {
    expect(builtReference(spec(line))).toStrictEqual(expected);
  });
});
